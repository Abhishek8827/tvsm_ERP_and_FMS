import express, { Router } from "express";
import { readSheet } from "read-excel-file/universal";
import { z } from "zod";
import {
  ReceiptRuleError,
  getFinancialYear,
  planImportedReceipt,
  sessionStartYear,
  todayIst,
} from "@erp/shared";
import { requirePermission } from "../middleware/requirePermission.js";
import { recordAudit } from "../services/audit.js";
import {
  groupReceipts,
  importKey,
  importNumber,
  issuedAtOf,
  parseReceiptSheet,
  sheetFits,
} from "../services/receiptImport.js";
import { postAdvanceMonths } from "../services/feePlan.js";
import { AppError } from "../utils/errors.js";

const MAX_ROWS = 5000;
const query = z.object({
  kind: z.enum(["school", "transport"]),
  commit: z.enum(["true", "false"]).default("false"),
});

/** Reads the workbook and returns the sheet that fits this kind (the file may hold both). */
async function pickSheet(buffer, kind) {
  let first = null;
  for (let n = 1; n <= 8; n += 1) {
    let sheet;
    try {
      sheet = await readSheet(new Blob([buffer]), n);
    } catch (err) {
      if (n === 1)
        throw new AppError(
          "BAD_FILE",
          400,
          "This file could not be read. Use an .xlsx file.",
        );
      if (
        err?.name === "SheetNotFoundError" ||
        /sheet/i.test(String(err?.message))
      )
        break;
      throw err;
    }
    first ??= sheet;
    if (sheetFits(sheet, kind)) return sheet;
  }
  throw new AppError(
    "NO_SHEET",
    400,
    `No ${kind} receipt sheet was found. It needs the columns RECEIPT NO, DATE, TOTAL RECEIVED and ${kind === "transport" ? "VILLAGE / NEW FEES" : "SCHOOL FEES / FORM FEES"}.`,
  );
}

/**
 * Admin-only import of OLD receipts (written before this system) into the current session.
 *  - POST /receipt-import?kind=school|transport&commit=false   checks the file, saves nothing
 *  - POST /receipt-import?kind=school|transport&commit=true    saves the good receipts
 * Each receipt keeps its old number ("IMP-S-1948"), takes its money from the student's oldest
 * unpaid months, and is saved once only: the same file twice changes nothing. ONLINE money goes
 * to the IDFC bank account. A receipt with no MODE (money already counted in an earlier closing)
 * only credits the student and never touches cash or bank.
 */
export function receiptImportRouter(deps, authenticate) {
  const router = Router();

  router.post(
    "/receipt-import",
    authenticate,
    requirePermission("receipt.import"),
    express.raw({ type: "application/octet-stream", limit: "5mb" }),
    async (req, res, next) => {
      try {
        const { kind, commit } = query.parse(req.query);
        if (!Buffer.isBuffer(req.body) || req.body.length === 0)
          throw new AppError(
            "NO_FILE",
            400,
            "Please choose an Excel (.xlsx) file.",
          );
        const sheet = await pickSheet(req.body, kind);
        if (sheet.length > MAX_ROWS + 1)
          throw new AppError(
            "TOO_MANY_ROWS",
            400,
            `Import up to ${MAX_ROWS} rows at a time.`,
          );
        const parsed = parseReceiptSheet(sheet, kind);
        if (parsed.fileError)
          throw new AppError("BAD_TEMPLATE", 400, parsed.fileError);

        const tenantId = req.user.tenantId;
        const fy = getFinancialYear(new Date());
        const fyStart = `${sessionStartYear(fy)}-04-01`;
        const today = todayIst();
        const grouped = groupReceipts(parsed.rows);
        const errors = [...parsed.errors, ...grouped.errors];
        const notices = [];

        // Banks: ONLINE (or UPI) money goes to the IDFC account; a MODE that is a bank's name or id
        // goes to that bank.
        const needsBank = grouped.receipts.some((g) =>
          g.payments.some((p) => p.mode === "online" || p.mode === "bank"),
        );
        const banks = needsBank
          ? await deps.moneyStore.listBanks(tenantId, { onlyActive: true })
          : [];
        let bank = null;
        if (
          grouped.receipts.some((g) =>
            g.payments.some((p) => p.mode === "online"),
          )
        ) {
          const idfc = banks.filter((b) => /idfc/i.test(b.name));
          if (idfc.length === 1) bank = idfc[0];
          else
            notices.push(
              idfc.length === 0
                ? "No active bank account named IDFC. Add it in Bank & Cash; ONLINE receipts are not imported until then."
                : "More than one active bank account has IDFC in its name, so ONLINE receipts cannot be matched.",
            );
        }
        /** A MODE text -> one active bank (exact id, or exact name ignoring case), or null. */
        const bankByText = (text) => {
          const t = String(text).trim().toLowerCase();
          const hit = banks.filter(
            (b) =>
              String(b._id) === text.trim() ||
              b.name.trim().toLowerCase() === t,
          );
          return hit.length === 1 ? hit[0] : null;
        };

        const done = await deps.receiptStore.importedKeys(
          tenantId,
          grouped.receipts.map((g) => importKey(kind, g.receiptNo)),
        );
        const ids = await deps.studentStore.idsByAdmissionNo(
          tenantId,
          grouped.receipts.map((g) => g.admissionNo).filter(Boolean),
        );
        const formIds = await deps.admissionStore.studentIdsByFormSeq(
          tenantId,
          fy,
          grouped.receipts.filter((g) => !g.admissionNo).map((g) => g.formSeq),
        );

        // Check every receipt; the good ones become `ready`.
        const ready = [];
        let skipped = 0;
        for (const g of grouped.receipts) {
          const fail = (message) =>
            errors.push({
              row: g.rows[0],
              message: `Receipt ${g.receiptNo}: ${message}`,
            });
          if (done.has(importKey(kind, g.receiptNo))) {
            skipped += 1;
            continue;
          }
          const blank = g.payments.filter((p) => p.mode === "blank");
          if (blank.length && g.payments.length > 1) {
            fail("MODE is empty in one row and filled in another");
            continue;
          }
          if (g.date > today) {
            fail(`date ${g.date} has not come yet`);
            continue;
          }
          if (blank.length) {
            if (g.date >= fyStart) {
              fail(
                "MODE is empty. Fill CASH or ONLINE (only receipts before 1 April are taken without a mode)",
              );
              continue;
            }
          } else if (g.date < fyStart) {
            fail(
              `date ${g.date} is before ${fyStart}, a closed session. Leave MODE empty if this money was already counted`,
            );
            continue;
          } else if (g.payments.some((p) => p.mode === "online") && !bank) {
            fail("ONLINE money needs the IDFC bank account");
            continue;
          }
          const unknownBank = g.payments.find(
            (p) => p.mode === "bank" && !bankByText(p.bankText),
          );
          if (unknownBank) {
            fail(
              `MODE "${unknownBank.bankText}" is not CASH, ONLINE or the name of an active bank account (see Bank & Cash)`,
            );
            continue;
          }
          let studentId = g.admissionNo ? ids.get(g.admissionNo) : null;
          if (g.admissionNo && !studentId) {
            fail(`SCH. NO. ${g.admissionNo} is not in the system`);
            continue;
          }
          if (!g.admissionNo) {
            if (!formIds.has(g.formSeq)) {
              fail(
                `admission form NEW${g.formSeq} of ${fy} is not in the system`,
              );
              continue;
            }
            studentId = formIds.get(g.formSeq);
            if (!studentId) {
              fail(
                `admission form NEW${g.formSeq} is not admitted yet (admission-form receipts are not imported)`,
              );
              continue;
            }
          }
          ready.push({ ...g, studentId: String(studentId) });
        }
        errors.sort((a, b) => a.row - b.row);

        let created = 0;
        const failedAtSave = [];
        if (commit === "true" && ready.length) {
          const chart = await deps.feeStore.get(tenantId, fy);
          const byStudent = new Map();
          for (const g of ready) {
            if (!byStudent.has(g.studentId)) byStudent.set(g.studentId, []);
            byStudent.get(g.studentId).push(g);
          }
          for (const [studentId, list] of byStudent) {
            list.sort(
              (a, b) =>
                a.date.localeCompare(b.date) || a.receiptNo - b.receiptNo,
            );
            const student = await deps.studentStore.findById(
              tenantId,
              studentId,
            );
            if (!student) {
              for (const g of list)
                failedAtSave.push({
                  row: g.rows[0],
                  message: `Receipt ${g.receiptNo}: student not found`,
                });
              continue;
            }
            // Months that are not posted yet are posted first, so a prepaid fee has somewhere to go.
            const wantPaise = list.reduce((n, g) => n + g.heads.newPaise, 0);
            if (wantPaise > 0)
              await postAdvanceMonths({
                deps,
                tenantId,
                student,
                fy,
                kind,
                wantPaise,
              });
            const charges = (
              await deps.chargeStore.listForStudent(tenantId, student._id, fy)
            ).map((c) => ({
              id: String(c._id),
              head: c.head,
              period: c.period,
              dueDate: c.dueDate,
              amount: c.amountPaise,
              revision: c.revisionPaise ?? 0,
            }));
            for (const g of list) {
              try {
                const { replay } = await deps.receiptStore.issueImported({
                  tenantId,
                  studentId: student._id,
                  fy,
                  kind,
                  idempotencyKey: importKey(kind, g.receiptNo),
                  importedNo: g.receiptNo,
                  number: importNumber(kind, g.receiptNo),
                  build: async (prior) => {
                    const plan = planImportedReceipt({
                      kind,
                      charges,
                      receipts: prior,
                      asOf: g.date,
                      config: chart ?? undefined,
                      input: {
                        oldPaise: g.heads.oldPaise,
                        newPaise: g.heads.newPaise,
                        admissionPaise: g.heads.admissionPaise,
                        formPaise: g.heads.formPaise,
                        otherPaise: g.heads.otherPaise,
                        otherNote: "T.C. / Other (imported)",
                      },
                    });
                    const prior_ = g.payments[0].mode === "blank";
                    const payments = prior_
                      ? undefined
                      : g.payments.map((p) =>
                          p.mode === "cash"
                            ? { mode: "cash", amountPaise: p.amountPaise }
                            : (() => {
                                const b =
                                  p.mode === "bank"
                                    ? bankByText(p.bankText)
                                    : bank;
                                return {
                                  mode: "upi",
                                  amountPaise: p.amountPaise,
                                  bankId: String(b._id),
                                  bankName: b.name,
                                  reference: "Imported",
                                };
                              })(),
                        );
                    const single = payments?.length === 1 ? payments[0] : null;
                    return {
                      ...plan,
                      mode: prior_ ? "prior" : single ? single.mode : "split",
                      ...(payments ? { payments } : {}),
                      ...(single?.mode === "upi"
                        ? { bankId: single.bankId, bankName: single.bankName }
                        : {}),
                      cashierId: String(req.user.id),
                      cashierName: `Imported by ${req.user.name}`,
                      issuedAt: issuedAtOf(g.date),
                      student: {
                        admissionNo: student.admissionNo,
                        name: student.name,
                        fatherName: student.fatherName,
                        classKey: student.classKey,
                        section: student.section,
                        address: student.address,
                        contactNo: student.contactNo,
                        village: student.village,
                      },
                    };
                  },
                });
                if (replay) skipped += 1;
                else created += 1;
              } catch (e) {
                if (e instanceof ReceiptRuleError || e instanceof AppError)
                  failedAtSave.push({
                    row: g.rows[0],
                    message: `Receipt ${g.receiptNo}: ${e.message}`,
                  });
                else throw e;
              }
            }
          }
          await recordAudit(deps, req, {
            action: "create",
            entity: "receipt_import",
            newValue: {
              kind,
              fy,
              created,
              skipped,
              rowErrors: errors.length + failedAtSave.length,
              cancelledNumbers: parsed.cancelled.map((c) => c.receiptNo),
            },
          });
        }
        const allErrors = [...errors, ...failedAtSave].sort(
          (a, b) => a.row - b.row,
        );
        res.json({
          committed: commit === "true",
          kind,
          fy,
          rowsInFile:
            parsed.rows.length + parsed.errors.length + parsed.cancelled.length,
          receiptsInFile: grouped.receipts.length,
          ready: ready.length,
          created,
          alreadyImported: skipped,
          totalPaise: ready.reduce((n, g) => n + g.totalPaise, 0),
          cancelled: parsed.cancelled.map((c) => c.receiptNo),
          notices,
          errorCount: allErrors.length,
          errors: allErrors.slice(0, 300),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
