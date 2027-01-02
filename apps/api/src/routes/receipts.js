import { Router } from "express";
import writeXlsxFile from "write-excel-file/node";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import {
  CUSTOM_HEAD_KEY,
  SETTABLE_HEADS,
  builtinHeadLabel,
  customHeadsFor,
  isHeadOff,
  HEAD_LABEL,
  isCustomHead,
  MODULES,
  ReceiptRuleError,
  getFinancialYear,
  moduleDues,
  planReceipt,
  sessionMonths,
  istDateString,
  todayIst,
} from "@erp/shared";
import { requirePermission } from "../middleware/requirePermission.js";
import { recordAudit } from "../services/audit.js";
import { chargesForStudent, postAdvanceMonths } from "../services/feePlan.js";
import { advancesFor } from "../services/advances.js";
import {
  finishPayments,
  paymentFields,
  resolvePayments,
  splitsOf,
} from "../services/receiptSplits.js";
import { olderOpenDues, oldYearOpenError } from "../services/openDues.js";
import { AppError, notFound } from "../utils/errors.js";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");
const paise = z.number().int().min(0).max(100_000_000);
const kindField = z.enum(MODULES);
const issueBody = z.object({
  studentId: objectId,
  kind: kindField,
  input: z.object({
    oldPaise: paise.optional(),
    newPaise: paise.optional(),
    admissionPaise: paise.optional(),
    formPaise: paise.optional(),
    tcPaise: paise.optional(),
    otherPaise: paise.optional(),
    otherNote: z.string().trim().max(80).optional(),
    // The school's own monthly heads: { x_labfee: paise }. The server checks every key.
    extra: z.record(z.string().regex(CUSTOM_HEAD_KEY), paise).optional(),
  }),
  // How it is paid: one `mode` (+ reference / bank), or `payments[]` to split between modes.
  ...paymentFields,
});
const idemKey = z
  .string({ error: "Idempotency-Key header is required" })
  .regex(
    /^[\w-]{8,100}$/,
    "Idempotency-Key must be 8-100 letters, digits, - or _",
  );

const statusOf = (c) => (c?.status === "cancelled" ? "cancelled" : "valid");

const dateField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-06-30");
const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  from: dateField.optional(),
  to: dateField.optional(),
  kind: kindField.optional(),
  mode: z.enum(["cash", "upi"]).optional(),
  q: z.string().trim().max(60).optional(),
  status: z.enum(["valid", "cancelled"]).optional(),
});
const cancelBody = z.object({
  reason: z.string().trim().min(3, "Please give a reason").max(200),
});
const noteBody = z.object({
  note: z.string().trim().min(3, "Please write the correction").max(500),
});
const shapeNote = (n) => ({
  id: String(n._id),
  note: n.note,
  createdByName: n.createdByName ?? null,
  createdAt: n.createdAt,
});
const EXPORT_LIMIT = 20_000;
const XLSX =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const shapeReceipt = (r, extra = {}) => ({
  id: String(r._id),
  number: r.number,
  kind: r.kind,
  fy: r.fy,
  studentId: r.studentId ? String(r.studentId) : null,
  student: r.student,
  lines: r.lines.map((l) => ({
    head: l.head,
    label: l.note ? l.note : (HEAD_LABEL[l.head] ?? l.head),
    // true: a standard head the school had renamed when this receipt was issued.
    ...(l.note && SETTABLE_HEADS.includes(l.head) ? { renamed: true } : {}),
    period: l.period ?? null,
    amountPaise: l.amountPaise,
  })),
  totalPaise: r.totalPaise,
  monthLabel: r.monthLabel,
  dueAfterPaise: r.dueAfterPaise,
  dueAfterOldPaise: r.dueAfterOldPaise ?? 0,
  dueAfterNewPaise: r.dueAfterNewPaise ?? r.dueAfterPaise,
  advanceAdjustedPaise: r.advanceAdjustedPaise ?? 0,
  mode: r.mode,
  reference: r.reference ?? null,
  bankName: r.bankName ?? null,
  // Always a list (older single-mode receipts are shown as one payment).
  payments: splitsOf(r).map((p) => ({
    mode: p.mode,
    amountPaise: p.amountPaise,
    reference: p.reference ?? null,
    bankName: p.bankName ?? null,
  })),
  cashierName: r.cashierName ?? null,
  issuedAt: r.issuedAt,
  status: r.status ?? statusOf(r.cancellation),
  // Who cancelled the receipt, when and why (the Admin watches these).
  cancellation:
    r.cancellation?.status === "cancelled"
      ? {
          status: "cancelled",
          reason: r.cancellation.reason,
          decidedByName: r.cancellation.decidedByName ?? null,
          decidedAt: r.cancellation.decidedAt ?? null,
        }
      : null,
  ...extra,
});

async function loadStudentAndLedger(deps, tenantId, studentId) {
  const student = await deps.studentStore.findById(tenantId, studentId);
  if (!student) throw notFound("Student");
  const fy = getFinancialYear(new Date());
  const [charges, receipts, chart, advances] = await Promise.all([
    deps.chargeStore.listForStudent(tenantId, student._id, fy),
    deps.receiptStore.listForStudent(tenantId, student._id, fy),
    deps.feeStore.get(tenantId, fy),
    advancesFor(deps, tenantId, student._id, fy),
  ]);
  return {
    student,
    fy,
    chart,
    receipts,
    advances,
    charges: charges.map((c) => ({
      id: String(c._id),
      head: c.head,
      period: c.period,
      dueDate: c.dueDate,
      amount: c.amountPaise,
      revision: c.revisionPaise ?? 0,
    })),
  };
}

/**
 * The day (IST, YYYY-MM-DD) money was last received towards each month, for the months of one module:
 * { "2026-06": "2026-06-12", ... }. Cancelled receipts are already left out of `receipts`.
 */
export function paidOnByPeriod({ instalments, receipts }) {
  // only this module's charges: school and transport share the same month names
  const periodOf = new Map(
    instalments.flatMap((i) => i.items.map((it) => [it.id, i.period])),
  );
  const out = {};
  for (const r of receipts) {
    const day = r.issuedAt ? istDateString(new Date(r.issuedAt)) : null;
    if (!day) continue;
    for (const l of r.lines ?? []) {
      const period = l.chargeId ? periodOf.get(String(l.chargeId)) : null;
      if (period && l.amountPaise > 0 && (!out[period] || day > out[period]))
        out[period] = day;
    }
  }
  return out;
}

/**
 * The months of this session that are not posted yet, for the current-fee head (tuition or
 * transport). Read-only: nothing is posted here. Same prices as postAdvanceMonths uses, so what
 * the cashier sees is what gets posted when it is paid. Empty when nothing can be priced.
 */
function upcomingMonths({ student, chart, fy, kind, charges }) {
  if (!chart) return [];
  const head = kind === "school" ? "tuition" : "transport";
  let all;
  try {
    all = chargesForStudent({ student, chart, fy, kinds: [kind], asOf: null });
  } catch (err) {
    if (err instanceof AppError) return [];
    throw err;
  }
  const have = new Set(
    charges.filter((c) => c.head === head).map((c) => c.period),
  );
  return all
    .filter((c) => c.head === head && !have.has(c.period))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .map((c) => ({
      period: c.period,
      dueDate: c.dueDate,
      amountPaise: c.amount,
    }));
}

/**
 * Fee collection. Cashier collects; Admin and Principal can only look.
 *  - GET  /students/:id/dues?kind=school|transport   what is pending (server-calculated)
 *  - POST /receipts                                  collect and issue a receipt (needs Idempotency-Key)
 *  - GET  /receipts/:id                              one receipt
 *  - POST /receipts/:id/reprint                      a later print: marked DUPLICATE, audited
 * Receipts are never edited. The server re-checks every rule; the browser is only a convenience.
 */
export function receiptsRouter(deps, authenticate) {
  const router = Router();
  const look = [authenticate, requirePermission("receipt.view")];
  const duesGuard = [authenticate, requirePermission("dues.view")];

  router.get("/students/:id/dues", ...duesGuard, async (req, res, next) => {
    try {
      const kind = kindField.parse(req.query.kind);
      const tenantId = req.user.tenantId;
      const { student, fy, chart, receipts, charges, advances } =
        await loadStudentAndLedger(deps, tenantId, req.params.id);
      const asOf = todayIst();
      const olderDues = await olderOpenDues({
        deps,
        tenantId,
        student,
        currentFy: fy,
        asOf,
      });
      const nextReceiptNumber = await deps.receiptStore.nextNumber(
        tenantId,
        kind,
        fy,
      );
      const dues = moduleDues({
        kind,
        charges,
        receipts,
        asOf,
        config: chart ?? undefined,
        advances,
      });
      const remaining = {};
      for (const i of dues.instalments)
        for (const it of i.items)
          remaining[it.head] = (remaining[it.head] ?? 0) + it.due;
      // Months not posted yet, priced from the fee chart: shown (read-only) so the cashier can see
      // and collect the whole session. Paying into them posts them first (postAdvanceMonths).
      const upcoming = upcomingMonths({ student, chart, fy, kind, charges });
      res.json({
        kind,
        fy,
        asOf,
        student: {
          id: String(student._id),
          admissionNo: student.admissionNo,
          name: student.name,
          fatherName: student.fatherName ?? null,
          classKey: student.classKey,
          section: student.section ?? null,
          village: student.village ?? null,
          usesTransport: !!student.usesTransport,
          status: student.status,
        },
        olderDues, // unpaid in an older year that is not closed yet: nothing can be collected
        nextReceiptNumber, // preview only; the final number is given when the receipt is made
        planPosted: charges.length > 0, // false: nothing posted yet, so nothing can be collected
        remaining, // still unpaid per head, for the posted months
        // The school's own heads on this receipt (names for the Collect screen).
        // The four built-in heads' names and on/off (the Admin may rename or switch them off).
        headLabels: Object.fromEntries(
          SETTABLE_HEADS.map((k) => [k, builtinHeadLabel(k, chart)]),
        ),
        headsOff: SETTABLE_HEADS.filter((k) => isHeadOff(chart, k)),
        customHeads: customHeadsFor(chart, kind).map((h) => ({
          key: h.key,
          label: h.label,
          active: h.active !== false,
        })),
        upcoming, // not posted yet: [{ period, dueDate, amountPaise }] of the current-fee head
        billingMonths: sessionMonths(chart?.billingMonths), // the school's fee months, in session order
        dueNowPaise: dues.totals.dueNow,
        // Advance carried from the closed year and used on these fees ("Advance adjusted"), and
        // what is still unused. Not money received.
        advanceAdjustedPaise: dues.totals.adjusted,
        advanceUnusedPaise: dues.unusedAdvance.reduce(
          (n, a) => n + a.amount,
          0,
        ),
        instalments: dues.instalments,
        paidOn: paidOnByPeriod({ instalments: dues.instalments, receipts }), // last payment day per month
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/receipts",
    rateLimit({
      windowMs: 60_000,
      limit: 60,
      standardHeaders: "draft-7",
      legacyHeaders: false,
    }),
    authenticate,
    requirePermission("receipt.collect"),
    async (req, res, next) => {
      try {
        const key = idemKey.parse(req.get("Idempotency-Key"));
        const body = issueBody.parse(req.body);
        const tenantId = req.user.tenantId;
        const payDraft = await resolvePayments({
          body,
          tenantId,
          findBank: (t, id) => deps.moneyStore.findActiveBank(t, id),
        });
        let loaded = await loadStudentAndLedger(deps, tenantId, body.studentId);
        const { student, fy, chart } = loaded;
        if (student.status !== "active")
          throw new AppError(
            "STUDENT_INACTIVE",
            409,
            "Fees cannot be collected for an inactive student.",
          );

        // B9: nothing is collected into the new year while an older year with dues is still open.
        const older = await olderOpenDues({
          deps,
          tenantId,
          student,
          currentFy: fy,
          asOf: todayIst(),
        });

        // Future months are not posted yet. If more than the posted fee is being paid (advance),
        // post the months it needs first, then read the charges again.
        if (!older.length && (body.input.newPaise ?? 0) > 0) {
          const added = await postAdvanceMonths({
            deps,
            tenantId,
            student,
            fy,
            kind: body.kind,
            wantPaise: body.input.newPaise,
          });
          if (added > 0)
            loaded = await loadStudentAndLedger(deps, tenantId, body.studentId);
        }

        const asOf = todayIst();
        const { receipt, replay } = await deps.receiptStore.issue({
          tenantId,
          studentId: student._id,
          fy,
          kind: body.kind,
          idempotencyKey: key,
          // Runs inside the transaction on freshly re-read receipts (see makeReceiptStore.issue).
          build: async (prior) => {
            // Here, not before issue(): a retry of an already made receipt must still replay.
            if (older.length) throw oldYearOpenError(older);
            let plan;
            try {
              plan = planReceipt({
                kind: body.kind,
                charges: loaded.charges,
                receipts: prior,
                asOf,
                config: chart ?? undefined,
                advances: loaded.advances,
                input: body.input,
              });
            } catch (e) {
              if (e instanceof ReceiptRuleError)
                throw new AppError(
                  e.code,
                  422,
                  e.message,
                  e.field ? { [e.field]: e.message } : undefined,
                );
              throw e;
            }
            return {
              lines: plan.lines,
              totalPaise: plan.totalPaise,
              monthLabel: plan.monthLabel,
              dueAfterPaise: plan.dueAfterPaise,
              dueAfterOldPaise: plan.dueAfterOldPaise,
              dueAfterNewPaise: plan.dueAfterNewPaise,
              advanceAdjustedPaise: plan.advanceAdjustedPaise,
              ...finishPayments(payDraft, plan.totalPaise),
              cashierId: String(req.user.id),
              cashierName: req.user.name,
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
          audit: async (saved, session) => {
            await recordAudit(
              deps,
              req,
              {
                action: "create",
                entity: "receipt",
                entityId: String(saved._id),
                newValue: {
                  number: saved.number,
                  kind: saved.kind,
                  totalPaise: saved.totalPaise,
                  mode: saved.mode,
                  payments: saved.payments?.map((p) => ({
                    mode: p.mode,
                    amountPaise: p.amountPaise,
                  })),
                  studentId: String(saved.studentId),
                },
              },
              { critical: true, session },
            );
          },
        });
        res.status(replay ? 200 : 201).json(shapeReceipt(receipt, { replay }));
      } catch (err) {
        next(err);
      }
    },
  );

  // List + totals for the Receipts / Fees & Receipts screens and the Cashier dashboard.
  router.get("/receipts", ...look, async (req, res, next) => {
    try {
      const f = listQuery.parse(req.query);
      const out = await deps.receiptStore.list({
        tenantId: req.user.tenantId,
        ...f,
      });
      const totals = { paise: 0, count: 0, byKind: {}, byMode: {} };
      for (const g of out.groups) {
        totals.paise += g.paise;
        totals.count += g.count;
        totals.byKind[g.kind] = (totals.byKind[g.kind] ?? 0) + g.paise;
        totals.byMode[g.mode] = (totals.byMode[g.mode] ?? 0) + g.paise;
      }
      res.json({
        rows: out.rows.map((r) => shapeReceipt(r)),
        total: out.total,
        page: f.page,
        pageSize: f.pageSize,
        totals, // only receipts that still count (cancelled ones are left out)
      });
    } catch (err) {
      next(err);
    }
  });

  // Admin only. Must stay above /receipts/:id.
  router.get(
    "/receipts/export",
    authenticate,
    requirePermission("receipt.export"),
    async (req, res, next) => {
      try {
        const f = listQuery
          .omit({ page: true, pageSize: true })
          .parse(req.query);
        const rows = await deps.receiptStore.listAll({
          tenantId: req.user.tenantId,
          ...f,
          limit: EXPORT_LIMIT + 1,
        });
        if (rows.length > EXPORT_LIMIT)
          throw new AppError(
            "TOO_MANY_ROWS",
            413,
            `More than ${EXPORT_LIMIT} receipts match. Narrow the dates and export again.`,
          );
        const head = [
          "Receipt No",
          "Date (IST)",
          "Type",
          "Sch. No",
          "Student",
          "Class",
          "Month",
          "Old Fees",
          "Tuition/Transport",
          "Admission",
          "Form",
          "Own fee heads",
          "T.C.",
          "Other",
          "Total (₹)",
          "Mode",
          "Reference",
          "Cashier",
          "Status",
        ];
        const rupees = (paise) => paise / 100;
        const sum = (r, heads) =>
          rupees(
            r.lines
              .filter((l) => heads.includes(l.head))
              .reduce((a, l) => a + l.amountPaise, 0),
          );
        const body = rows.map((r) => [
          r.number,
          istDateString(r.issuedAt),
          r.kind === "school" ? "School" : "Transport",
          r.student?.admissionNo ?? "",
          r.student?.name ?? "",
          r.student?.classKey ?? "",
          r.monthLabel ?? "",
          sum(r, ["old_fees", "transport_old"]),
          sum(r, ["tuition", "transport"]),
          sum(r, ["admission"]),
          sum(r, ["form"]),
          rupees(
            r.lines
              .filter((l) => isCustomHead(l.head))
              .reduce((a, l) => a + l.amountPaise, 0),
          ),
          sum(r, ["tc"]),
          sum(r, ["other", "late"]), // "late" = old receipts only
          rupees(r.totalPaise),
          splitsOf(r)
            .map((p) =>
              r.mode === "split"
                ? `${p.mode.toUpperCase()} ${p.amountPaise / 100}`
                : p.mode.toUpperCase(),
            )
            .join(" + "),
          splitsOf(r)
            .map((p) => p.reference ?? "")
            .filter(Boolean)
            .join(", "),
          r.cashierName ?? "",
          r.status === "cancelled" ? "Cancelled" : "Valid",
        ]);
        const buffer = await writeXlsxFile([
          head.map((value) => ({ value, fontWeight: "bold" })),
          ...body,
        ]).toBuffer();
        await recordAudit(deps, req, {
          action: "export",
          entity: "receipts",
          newValue: { rows: rows.length, filters: f },
        });
        res
          .set("Content-Type", XLSX)
          .set(
            "Content-Disposition",
            `attachment; filename="receipts-${istDateString(new Date())}.xlsx"`,
          )
          .send(buffer);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get("/receipts/:id", ...look, async (req, res, next) => {
    try {
      const r = await deps.receiptStore.findById(
        req.user.tenantId,
        objectId.parse(req.params.id),
      );
      if (!r) throw notFound("Receipt");
      res.json(shapeReceipt(r));
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/receipts/:id/reprint",
    authenticate,
    requirePermission("receipt.reprint"),
    async (req, res, next) => {
      try {
        const r = await deps.receiptStore.findById(
          req.user.tenantId,
          objectId.parse(req.params.id),
        );
        if (!r) throw notFound("Receipt");
        await recordAudit(
          deps,
          req,
          {
            action: "reprint",
            entity: "receipt",
            entityId: String(r._id),
            newValue: { number: r.number },
          },
          { critical: true },
        );
        res.json(shapeReceipt(r, { duplicate: true }));
      } catch (err) {
        next(err);
      }
    },
  );

  // Correction notes: read by everyone who can open the receipt, written only by the Admin, on any
  // day. The receipt is never edited; the audit log records that a note was added, not its text.
  router.get(
    "/receipts/:id/correction-notes",
    ...look,
    async (req, res, next) => {
      try {
        const tenantId = req.user.tenantId;
        const r = await deps.receiptStore.findById(
          tenantId,
          objectId.parse(req.params.id),
        );
        if (!r) throw notFound("Receipt");
        const rows = await deps.receiptStore.listNotes(tenantId, r._id);
        res.json({ rows: rows.map(shapeNote) });
      } catch (err) {
        next(err);
      }
    },
  );
  router.post(
    "/receipts/:id/correction-notes",
    authenticate,
    requirePermission("receipt.note"),
    async (req, res, next) => {
      try {
        const { note } = noteBody.parse(req.body);
        const tenantId = req.user.tenantId;
        const r = await deps.receiptStore.findById(
          tenantId,
          objectId.parse(req.params.id),
        );
        if (!r) throw notFound("Receipt");
        const saved = await deps.receiptStore.addNote({
          tenantId,
          receipt: r,
          note,
          user: req.user,
          audit: (n, session) =>
            recordAudit(
              deps,
              req,
              {
                action: "create",
                entity: "receipt_note",
                entityId: String(n._id),
                newValue: { receiptNumber: r.number },
              },
              { critical: true, session },
            ),
        });
        res.status(201).json(shapeNote(saved));
      } catch (err) {
        next(err);
      }
    },
  );

  // Admin, Cashier or Accountant cancels directly, with no approval, but only on the day the receipt
  // was issued (IST); the store refuses later days for every role. The receipt itself is never
  // edited; its payments simply stop counting, so the fees become payable again.
  router.post(
    "/receipts/:id/cancel",
    authenticate,
    requirePermission("receipt.cancel"),
    async (req, res, next) => {
      try {
        const { reason } = cancelBody.parse(req.body);
        const tenantId = req.user.tenantId;
        const r = await deps.receiptStore.findById(
          tenantId,
          objectId.parse(req.params.id),
        );
        if (!r) throw notFound("Receipt");
        const done = await deps.receiptStore.cancelDirect({
          tenantId,
          receipt: r,
          reason,
          user: req.user,
          audit: (saved, session) =>
            recordAudit(
              deps,
              req,
              {
                action: "cancel",
                entity: "receipt",
                entityId: String(r._id),
                oldValue: { number: r.number, totalPaise: r.totalPaise },
                newValue: { status: "cancelled" },
                reason,
              },
              { critical: true, session },
            ),
        });
        if (!done)
          throw new AppError(
            "ALREADY_CANCELLED",
            409,
            "This receipt is already cancelled.",
          );
        res.json({ id: String(r._id), status: "cancelled" });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
