import { createHash } from "node:crypto";
import express, { Router } from "express";
import writeXlsxFile from "write-excel-file/node";
import { z } from "zod";
import {
  EMPLOYEE_GROUPS,
  EMPLOYEE_GROUP_LABEL,
  formatINR,
  calculateMonth,
  clAvailable,
  isPayrollSession,
  sessionOfMonth,
  sessionStartMonth,
  dateInMonth,
  defaultTimings,
  grossForMonth,
  previousMonth,
  isPayrollMonth,
  normalizeEmpCode,
  timingProblems,
} from "@erp/shared";
import { requirePermission } from "../middleware/requirePermission.js";
import { recordAudit } from "../services/audit.js";
import { countStatuses, parseEtimePdf } from "../services/etimePdf.js";
import { AppError } from "../utils/errors.js";

const monthSchema = z
  .string()
  .refine(isPayrollMonth, "Use a month like 2026-10");
const entryBody = z.object({
  month: monthSchema,
  employeeId: z.string().min(1),
  type: z.enum(["leave", "missed_punch_ok", "advance", "extra"]),
  date: z.string().optional(),
  amountPaise: z.number().int().min(1).max(1_000_000_000).optional(),
  note: z.string().trim().max(120).default(""),
  paperLate: z.boolean().default(false),
});
const clBody = z.object({ days: z.number().int().min(0).max(60) });
const sessionQuery = z.object({
  session: z.string().refine(isPayrollSession, "Use a session like 2026-27"),
});
const isSunday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay() === 0;
const monthQuery = z.object({ month: monthSchema });
const monthBody = z.object({ month: monthSchema });
const reopenBody = z.object({
  month: monthSchema,
  reason: z.string().trim().min(3, "Please write the reason").max(200),
});
const XLSX =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const uploadQuery = z.object({
  month: monthSchema,
  commit: z.enum(["true", "false"]).default("false"),
  fileName: z.string().trim().max(120).optional(),
});

const timingSchema = z.object({
  reportTime: z.string(),
  lcGraceMinutes: z.number(),
  halfDayLateMinutes: z.number(),
  leaveTime: z.string(),
});
const dayList = (extra) =>
  z
    .array(
      z.object({
        date: z.string(),
        [extra]: z.string().trim().max(80).default(""),
      }),
    )
    .max(40)
    .default([]);
const settingsBody = z.object({
  timings: z.object(
    Object.fromEntries(EMPLOYEE_GROUPS.map((g) => [g, timingSchema])),
  ),
  holidays: dayList("name"),
  relaxationDays: dayList("note"),
  missedPunchRelaxationDays: dayList("note"),
});

/** Checks the settings as a whole; returns { "path": "message" } (empty = fine). */
export function settingsProblems(month, b) {
  const e = {};
  for (const g of EMPLOYEE_GROUPS)
    for (const [k, msg] of Object.entries(timingProblems(b.timings[g])))
      e[`timings.${g}.${k}`] = `${EMPLOYEE_GROUP_LABEL[g]}: ${msg}`;
  const lists = [
    ["holidays", "name", "Holiday"],
    ["relaxationDays", "note", "Relaxation day"],
    ["missedPunchRelaxationDays", "note", "Missed-punch relaxation day"],
  ];
  for (const [key, , label] of lists) {
    const seen = new Set();
    b[key].forEach((d, i) => {
      if (!dateInMonth(d.date, month))
        e[`${key}.${i}.date`] =
          `${label} ${d.date || "(no date)"} is not in ${month}`;
      else if (seen.has(d.date))
        e[`${key}.${i}.date`] = `${label} ${d.date} is listed twice`;
      seen.add(d.date);
    });
  }
  b.holidays.forEach((h, i) => {
    if (!h.name) e[`holidays.${i}.name`] = "Give the holiday a name";
  });
  return e;
}

const shapeEntry = (x) => ({
  id: String(x._id),
  employeeId: String(x.employeeId),
  type: x.type,
  date: x.date ?? null,
  amountPaise: x.amountPaise ?? null,
  note: x.note ?? "",
  paperLate: !!x.paperLate,
  createdByName: x.createdByName ?? null,
});
const shapeSettings = (month, doc, source) => {
  const t = defaultTimings();
  const timings = Object.fromEntries(
    EMPLOYEE_GROUPS.map((g) => [g, { ...t[g], ...(doc?.timings?.[g] ?? {}) }]),
  );
  const clean = (list, extra) => (list ?? []).map((d) => ({ date: d.date, [extra]: d[extra] ?? "" })).sort((a, b) => a.date.localeCompare(b.date)); // prettier-ignore
  return {
    month,
    // saved = typed for this month; previous = timings carried over from an earlier month; default = owner's start values
    source,
    timings,
    holidays: source === "saved" ? clean(doc.holidays, "name") : [],
    relaxationDays: source === "saved" ? clean(doc.relaxationDays, "note") : [],
    missedPunchRelaxationDays:
      source === "saved" ? clean(doc.missedPunchRelaxationDays, "note") : [],
    updatedAt: source === "saved" ? doc.updatedAt : null,
    updatedByName: source === "saved" ? (doc.updatedByName ?? null) : null,
  };
};

/**
 * Staff & Payroll, part 1: monthly settings and the e-Time Office attendance upload.
 * Admin and Accountant write (the Accountant cannot reopen a finalised month); the Principal only reads; the Cashier and Teacher have no access.
 */
export function payrollRouter(deps, authenticate) {
  const router = Router();
  const read = [authenticate, requirePermission("payroll.read")];
  const write = [authenticate, requirePermission("payroll.write")];
  const parsePdf = deps.parseEtimePdf ?? parseEtimePdf;

  router.get("/payroll/settings", ...read, async (req, res, next) => {
    try {
      const { month } = monthQuery.parse(req.query);
      const tenantId = req.user.tenantId;
      const saved = await deps.payrollStore.getSettings(tenantId, month);
      if (saved) return res.json(shapeSettings(month, saved, "saved"));
      const earlier = await deps.payrollStore.latestSettingsBefore(
        tenantId,
        month,
      );
      res.json(shapeSettings(month, earlier, earlier ? "previous" : "default"));
    } catch (err) {
      next(err);
    }
  });

  router.put("/payroll/settings/:month", ...write, async (req, res, next) => {
    try {
      const month = monthSchema.parse(req.params.month);
      const body = settingsBody.parse(req.body);
      const bad = settingsProblems(month, body);
      if (Object.keys(bad).length)
        throw new AppError(
          "VALIDATION_ERROR",
          400,
          "Some settings are invalid.",
          bad,
        );
      const tenantId = req.user.tenantId;
      const before = await deps.payrollStore.getSettings(tenantId, month);
      const saved = await deps.payrollStore.saveSettings(tenantId, month, {
        ...body,
        updatedBy: String(req.user.id),
        updatedByName: req.user.name,
      });
      await recordAudit(deps, req, {
        action: before ? "update" : "create",
        entity: "payroll_settings",
        entityId: month,
        oldValue: before
          ? { timings: before.timings, holidays: before.holidays?.length ?? 0 }
          : null,
        newValue: { timings: body.timings, holidays: body.holidays.length, relaxationDays: body.relaxationDays.length, missedPunchRelaxationDays: body.missedPunchRelaxationDays.length }, // prettier-ignore
      });
      res.json(shapeSettings(month, saved, "saved"));
    } catch (err) {
      next(err);
    }
  });

  router.get("/payroll/attendance", ...read, async (req, res, next) => {
    try {
      const { month } = monthQuery.parse(req.query);
      const doc = await deps.payrollStore.getAttendance(
        req.user.tenantId,
        month,
      );
      if (!doc) return res.json({ month, saved: false });
      res.json({
        month,
        saved: true,
        fileName: doc.fileName ?? null,
        uploadedAt: doc.updatedAt ?? doc.createdAt ?? null,
        uploadedByName: doc.uploadedByName ?? null,
        finalized: !!doc.finalizedAt,
        employees: doc.employees.map((e) => ({
          employeeId: String(e.employeeId),
          empCode: e.empCode,
          name: e.name,
          group: e.group,
          header: e.header,
          days: e.days,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // ---- approved leave, advances, extras (the Admin types them; the Principal only looks) ----
  async function lockedMonth(tenantId, month) {
    const att = await deps.payrollStore.getAttendance(tenantId, month);
    if (att?.finalizedAt)
      throw new AppError(
        "PAYROLL_LOCKED",
        409,
        "This month's payroll is already finalised, so entries cannot be changed.",
      );
  }

  router.get("/payroll/entries", ...read, async (req, res, next) => {
    try {
      const { month } = monthQuery.parse(req.query);
      const tenantId = req.user.tenantId;
      const [entries, people, att] = await Promise.all([
        deps.payrollStore.listEntries(tenantId, month),
        deps.employeeStore.allForMatching(tenantId),
        deps.payrollStore.getAttendance(tenantId, month),
      ]);
      const name = new Map(people.map((p) => [String(p._id), p]));
      res.json({
        month,
        locked: !!att?.finalizedAt,
        employees: people
          .filter((p) => p.status === "active")
          .map((p) => ({
            id: String(p._id),
            empCode: p.empCode,
            name: p.name,
          })),
        entries: entries.map((x) => ({
          ...shapeEntry(x),
          employeeName: name.get(String(x.employeeId))?.name ?? "(removed)",
          empCode: name.get(String(x.employeeId))?.empCode ?? "",
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/payroll/entries", ...write, async (req, res, next) => {
    try {
      const b = entryBody.parse(req.body);
      const tenantId = req.user.tenantId;
      const bad = {};
      if (b.type === "leave" || b.type === "missed_punch_ok") {
        if (!b.date || !dateInMonth(b.date, b.month))
          bad.date = `Choose a date in ${b.month}`;
        else if (b.type === "leave" && isSunday(b.date))
          bad.date = "Sunday is already a paid day off";
      } else {
        if (!b.amountPaise) bad.amountPaise = "Enter an amount";
        if (b.note.length < 3) bad.note = "Please write a short note";
      }
      if (b.type === "leave" && b.date && !bad.date) {
        const st = await deps.payrollStore.getSettings(tenantId, b.month);
        if ((st?.holidays ?? []).some((h) => h.date === b.date))
          bad.date = "This day is a holiday, which is already paid";
      }
      if (Object.keys(bad).length)
        throw new AppError(
          "VALIDATION_ERROR",
          400,
          "Please check the entry.",
          bad,
        );
      const emp = await deps.employeeStore.findById(tenantId, b.employeeId);
      if (!emp) throw new AppError("NOT_FOUND", 404, "Employee not found.");
      await lockedMonth(tenantId, b.month);
      if (b.type === "advance") {
        // An advance is only ever taken back from money really paid out as an advance (by voucher).
        const [paid, recovered, mine] = await Promise.all([
          deps.moneyStore.advancePaid({
            tenantId,
            employeeIds: [b.employeeId],
          }),
          deps.payrollStore.advanceRecovered(tenantId, [b.employeeId], b.month),
          deps.payrollStore.listEntries(tenantId, b.month),
        ]);
        const already = mine
          .filter(
            (x) =>
              x.type === "advance" &&
              String(x.employeeId) === String(b.employeeId),
          )
          .reduce((a, x) => a + x.amountPaise, 0);
        const room = Math.max(
          0,
          (paid.get(String(b.employeeId)) ?? 0) -
            (recovered.get(String(b.employeeId)) ?? 0) -
            already,
        );
        if (b.amountPaise > room)
          throw new AppError("OVER_ADVANCE", 400, "Please check the entry.", { amountPaise: room ? `Only ${formatINR(room)} of advance is left to take back.` : "No advance is left to take back for this employee." }); // prettier-ignore
      }
      let saved;
      try {
        saved = await deps.payrollStore.addEntry(tenantId, {
          month: b.month,
          employeeId: b.employeeId,
          type: b.type,
          ...(b.date ? { date: b.date } : {}),
          ...(b.amountPaise ? { amountPaise: b.amountPaise } : {}),
          note: b.note,
          paperLate: b.type === "leave" && b.paperLate,
          createdBy: String(req.user.id),
          createdByName: req.user.name,
        });
      } catch (err) {
        if (err?.code === 11000)
          throw new AppError(
            "DUPLICATE",
            409,
            "This day is already entered for this employee.",
            { date: "Already entered" },
          );
        throw err;
      }
      await recordAudit(deps, req, {
        action: "create",
        entity: "payroll_entry",
        entityId: String(saved._id),
        oldValue: null,
        newValue: { month: b.month, employee: emp.name, type: b.type, date: b.date ?? null, amountPaise: b.amountPaise ?? null, paperLate: !!saved.paperLate }, // prettier-ignore
      });
      res.status(201).json(shapeEntry(saved));
    } catch (err) {
      next(err);
    }
  });

  router.delete("/payroll/entries/:id", ...write, async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const x = await deps.payrollStore.findEntry(tenantId, req.params.id);
      if (!x) throw new AppError("NOT_FOUND", 404, "Entry not found.");
      await lockedMonth(tenantId, x.month);
      await deps.payrollStore.deleteEntry(tenantId, req.params.id);
      await recordAudit(deps, req, {
        action: "delete",
        entity: "payroll_entry",
        entityId: String(x._id),
        oldValue: {
          month: x.month,
          type: x.type,
          date: x.date ?? null,
          amountPaise: x.amountPaise ?? null,
          note: x.note,
        },
        newValue: null,
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get("/payroll/cl-opening", ...read, async (req, res, next) => {
    try {
      const { session } = sessionQuery.parse(req.query);
      const rows = await deps.payrollStore.listClOpenings(
        req.user.tenantId,
        session,
      );
      res.json({
        session,
        openings: rows.map((o) => ({
          employeeId: String(o.employeeId),
          openingDays: o.openingDays,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.put(
    "/payroll/cl-opening/:employeeId",
    ...write,
    async (req, res, next) => {
      try {
        const { session } = sessionQuery.parse(req.query);
        const { days } = clBody.parse(req.body);
        const tenantId = req.user.tenantId;
        const emp = await deps.employeeStore.findById(
          tenantId,
          req.params.employeeId,
        );
        if (!emp) throw new AppError("NOT_FOUND", 404, "Employee not found.");
        const before = (
          await deps.payrollStore.listClOpenings(tenantId, session)
        ).find((o) => String(o.employeeId) === String(emp._id));
        const saved = await deps.payrollStore.setClOpening(
          tenantId,
          String(emp._id),
          session,
          {
            openingDays: days,
            updatedByName: req.user.name,
          },
        );
        await recordAudit(deps, req, {
          action: before ? "update" : "create",
          entity: "cl_opening",
          entityId: `${emp._id}:${session}`,
          oldValue: before ? { openingDays: before.openingDays } : null,
          newValue: { employee: emp.name, session, openingDays: days },
        });
        res.json({
          session,
          employeeId: String(emp._id),
          openingDays: saved.openingDays,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // The month's pay worked out fresh from the saved attendance, the month's settings and the salary
  // lines. Nothing is saved: change the settings or upload again and the numbers change.
  /** The month's pay worked out from the saved attendance, settings, salary lines and entries. */
  async function computeReview(tenantId, month, att) {
    const saved = await deps.payrollStore.getSettings(tenantId, month);
    const earlier = saved
      ? null
      : await deps.payrollStore.latestSettingsBefore(tenantId, month);
    const settings = shapeSettings(
      month,
      saved ?? earlier,
      saved ? "saved" : earlier ? "previous" : "default",
    );
    const holidays = (saved?.holidays ?? []).map((h) => h.date);
    const relax = (saved?.relaxationDays ?? []).map((h) => h.date);
    const missed = (saved?.missedPunchRelaxationDays ?? []).map((h) => h.date);
    const ids = att.employees.map((e) => String(e.employeeId));
    const session = sessionOfMonth(month);
    const [people, lines, entries, earlierLeave, openings] = await Promise.all([
      deps.employeeStore.forPayroll(tenantId, ids),
      deps.employeeStore.salaryLinesFor(tenantId, ids),
      deps.payrollStore.listEntries(tenantId, month),
      month > sessionStartMonth(session)
        ? deps.payrollStore.listLeaveBetween(
            tenantId,
            sessionStartMonth(session),
            previousMonth(month),
          )
        : [],
      deps.payrollStore.listClOpenings(tenantId, session),
    ]);
    const [advPaid, advRecovered, salaryVouchered] = await Promise.all([
      deps.moneyStore.advancePaid({ tenantId, employeeIds: ids }),
      deps.payrollStore.advanceRecovered(tenantId, ids, month),
      deps.moneyStore.salaryVouchered({ tenantId, employeeIds: ids, month }),
    ]);
    const person = new Map(people.map((p) => [String(p._id), p]));
    const rows = att.employees.map((e) => {
      const p = person.get(String(e.employeeId));
      const warnings = [];
      if (!p)
        return { employeeId: String(e.employeeId), empCode: e.empCode, name: e.name, group: e.group, problem: "This employee record no longer exists.", designation: null, bankLast4: null, warnings, days: [], summary: null }; // prettier-ignore
      const mine = lines.filter((l) => String(l.employeeId) === String(p._id));
      const gross = grossForMonth(mine, month);
      const myEntries = entries.filter(
        (x) => String(x.employeeId) === String(p._id),
      );
      const ofType = (t) => myEntries.filter((x) => x.type === t);
      const leaveBy = {};
      for (const l of earlierLeave)
        if (String(l.employeeId) === String(p._id))
          leaveBy[l.month] = (leaveBy[l.month] ?? 0) + 1;
      const opening =
        openings.find((o) => String(o.employeeId) === String(p._id))
          ?.openingDays ?? 0;
      const joined = p.joiningDate
        ? new Date(p.joiningDate).toISOString().slice(0, 7)
        : null;
      const cl = clAvailable({
        month,
        joinMonth: joined,
        opening,
        leaveByMonth: leaveBy,
      });
      const calc = calculateMonth({
        month,
        timing: settings.timings[p.group],
        holidays,
        relaxationDays: relax,
        missedPunchRelaxationDays: [
          ...missed,
          ...ofType("missed_punch_ok").map((x) => x.date),
        ],
        approvedLeaveDates: ofType("leave").map((x) => x.date),
        clAvailable: cl,
        paperLateCount: ofType("leave").filter((x) => x.paperLate).length,
        advancesPaise: ofType("advance").reduce((a, x) => a + x.amountPaise, 0),
        extrasPaise: ofType("extra").reduce((a, x) => a + x.amountPaise, 0),
        days: e.days,
        grossPaise: gross,
        esicApplies: !!p.esicApplies,
      });
      warnings.push(...calc.warnings);
      // Advance paid by voucher and not yet taken back (before this month's deduction).
      const advanceOutstandingPaise = Math.max(
        0,
        (advPaid.get(String(p._id)) ?? 0) -
          (advRecovered.get(String(p._id)) ?? 0),
      );
      const deductedPaise = ofType("advance").reduce(
        (a, x) => a + x.amountPaise,
        0,
      );
      if (advanceOutstandingPaise > deductedPaise && !att.finalizedAt)
        warnings.push(
          `Advance still to take back: ${formatINR(advanceOutstandingPaise)}. This month's deduction is ${formatINR(deductedPaise)}; the rest stays for a later month.`,
        );
      const offLeave = ofType("leave").filter(
        (x) => calc.days.find((d) => d.date === x.date)?.kind === "off",
      );
      if (offLeave.length)
        warnings.push(
          `Leave entered on a Sunday/holiday (${offLeave.map((x) => x.date.slice(8)).join(", ")}) has no effect.`,
        );
      if (gross === null)
        warnings.push(
          "No salary line has started for this month, so no amount is worked out. Add it on the employee's page.",
        );
      // The attendance file's own totals, to catch a misread or a different rule at e-Time.
      const h = e.header ?? {};
      const mine2 = countStatuses(e.days);
      if (h.present != null && h.present !== mine2.present)
        warnings.push(
          `e-Time header says Present ${h.present} but the days add up to ${mine2.present}.`,
        );
      if (h.absent != null && h.absent !== mine2.absent)
        warnings.push(
          `e-Time header says Absent ${h.absent} but the days add up to ${mine2.absent}.`,
        );
      const ym = (d) => (d ? new Date(d).toISOString().slice(0, 7) : null);
      if (ym(p.joiningDate) === month)
        warnings.push(
          "Joined this month: check that the days before joining are not paid.",
        );
      if (p.status === "left" && ym(p.leftAt) === month)
        warnings.push("Left this month: check the days after leaving.");
      else if (p.status === "left" && ym(p.leftAt) < month)
        warnings.push("Marked as Left before this month.");
      return {
        employeeId: String(p._id),
        empCode: p.empCode,
        name: p.name,
        group: p.group,
        esicApplies: !!p.esicApplies,
        designation: p.designation ?? "",
        bankLast4: p.bankAccount ? String(p.bankAccount).slice(-4) : null, // Admin only (stripped for the Principal)
        problem: null,
        warnings,
        summary: calc.summary,
        advanceOutstandingPaise,
        salaryVoucheredPaise: salaryVouchered.get(String(p._id)) ?? 0,
        days: calc.days,
        entries: myEntries.map(shapeEntry),
      };
    });
    const sum = (f) => rows.reduce((s, r) => s + (r.summary?.[f] ?? 0), 0);
    return {
      month,
      hasAttendance: true,
      finalized: !!att.finalizedAt,
      settingsSource: settings.source,
      fileName: att.fileName ?? null,
      // What stops the month from being finalised.
      blockers: rows.flatMap((r) =>
        r.problem
          ? [`${r.empCode} ${r.name}: ${r.problem}`]
          : r.summary.netPaise === null
            ? [`${r.empCode} ${r.name}: no salary line for this month`]
            : // Owner 2027-01-01: after a reopen, a salary voucher already made must not be above the new net pay.
              r.salaryVoucheredPaise > r.summary.netPaise
              ? [
                  `${r.empCode} ${r.name}: A paid voucher is above the new net pay. Fix the voucher first.`,
                ]
              : [],
      ),
      rows,
      totals: { employees: rows.length, grossPaise: sum("grossPaise"), earnedPaise: sum("earnedPaise"), esiPaise: sum("esiPaise"), advancesPaise: sum("advancesPaise"), extrasPaise: sum("extrasPaise"), clEncashPaise: sum("clEncashPaise"), netPaise: sum("netPaise"), withoutSalary: rows.filter((r) => r.summary && r.summary.netPaise === null).length }, // prettier-ignore
    };
  }

  // Finalise: freeze the month's pay and lock its attendance and entries. Pressing it twice is harmless.
  router.post("/payroll/finalize", ...write, async (req, res, next) => {
    try {
      const { month } = monthBody.parse(req.body);
      const tenantId = req.user.tenantId;
      const existing = await deps.payrollStore.findFinalRun(tenantId, month);
      if (existing) {
        // Heal a half-finished finalise (the snapshot was saved but the lock was not): press again and it completes.
        const locked = await deps.payrollStore.getAttendance(tenantId, month);
        if (locked && !locked.finalizedAt)
          await deps.payrollStore.setFinalized(
            tenantId,
            month,
            existing.finalizedAt,
          );
        return res.json({
          month,
          finalized: true,
          alreadyFinalized: true,
          finalizedAt: existing.finalizedAt,
        });
      }
      const att = await deps.payrollStore.getAttendance(tenantId, month);
      if (!att)
        throw new AppError(
          "NO_ATTENDANCE",
          409,
          "Upload and save the attendance for this month first.",
        );
      const review = await computeReview(tenantId, month, att);
      if (review.blockers.length)
        throw new AppError("CANNOT_FINALIZE", 409, "Fix these before finalising: " + review.blockers.join("; "), { blockers: review.blockers }); // prettier-ignore
      const now = new Date();
      let run;
      try {
        run = await deps.payrollStore.createRun(tenantId, {
          month,
          status: "final",
          finalizedAt: now,
          finalizedBy: String(req.user.id),
          finalizedByName: req.user.name,
          settingsSource: review.settingsSource,
          fileName: review.fileName,
          rows: review.rows,
          totals: review.totals,
        });
      } catch (err) {
        if (err?.code === 11000) {
          const again = await deps.payrollStore.findFinalRun(tenantId, month);
          return res.json({
            month,
            finalized: true,
            alreadyFinalized: true,
            finalizedAt: again?.finalizedAt,
          });
        }
        throw err;
      }
      await deps.payrollStore.setFinalized(tenantId, month, now);
      await recordAudit(deps, req, {
        action: "finalize",
        entity: "payroll_run",
        entityId: month,
        oldValue: null,
        newValue: {
          month,
          employees: review.totals.employees,
          netPaise: review.totals.netPaise,
        },
      });
      res.status(201).json({
        month,
        finalized: true,
        alreadyFinalized: false,
        finalizedAt: run.finalizedAt,
      });
    } catch (err) {
      next(err);
    }
  });

  // Reopen: unlock the month so it can be corrected. The old snapshot stays as history; a reason is required.
  router.post(
    "/payroll/reopen",
    authenticate,
    requirePermission("payroll.reopen"),
    async (req, res, next) => {
      try {
        const { month, reason } = reopenBody.parse(req.body);
        const tenantId = req.user.tenantId;
        const run = await deps.payrollStore.findFinalRun(tenantId, month);
        if (!run) {
          // Heal a half-finished reopen (the snapshot was released but the lock stayed): press again and it unlocks.
          const stuck = await deps.payrollStore.getAttendance(tenantId, month);
          if (stuck?.finalizedAt) {
            await deps.payrollStore.setFinalized(tenantId, month, null);
            return res.json({ month, finalized: false });
          }
          throw new AppError(
            "NOT_FINALIZED",
            409,
            "This month is not finalised.",
          );
        }
        await deps.payrollStore.markReopened(tenantId, month, {
          reopenedAt: new Date(),
          reopenedByName: req.user.name,
          reopenReason: reason,
        });
        await deps.payrollStore.setFinalized(tenantId, month, null);
        await recordAudit(deps, req, {
          action: "reopen",
          entity: "payroll_run",
          entityId: month,
          oldValue: {
            finalizedAt: run.finalizedAt,
            netPaise: run.totals?.netPaise ?? null,
          },
          newValue: { reason },
        });
        res.json({ month, finalized: false });
      } catch (err) {
        next(err);
      }
    },
  );

  // The payroll sheet (one list, every employee). Only for a finalised month. No bank details.
  router.get("/payroll/export", ...read, async (req, res, next) => {
    try {
      const { month } = monthQuery.parse(req.query);
      const run = await deps.payrollStore.findFinalRun(
        req.user.tenantId,
        month,
      );
      if (!run)
        throw new AppError(
          "NOT_FINALIZED",
          409,
          "Finalise the month before downloading the payroll sheet.",
        );
      const head = ["Code", "Name", "Group", "Gross", "Present days", "Half days", "Absent days", "LC", "Cut (days)", "Earned", "ESIC", "Advances", "Extras", "CL payout", "Net"]; // prettier-ignore
      const money = (p) => ({
        value: (p ?? 0) / 100,
        type: Number,
        format: "#,##0.00",
      });
      const body = run.rows.map((r) => {
        const x = r.summary;
        return [
          { value: String(r.empCode) },
          { value: r.name },
          { value: EMPLOYEE_GROUP_LABEL[r.group] ?? r.group },
          money(x.grossPaise),
          { value: x.fullDays, type: Number },
          { value: x.halfDays, type: Number },
          { value: x.absentDays + x.leaveDays, type: Number },
          { value: x.lcCount, type: Number },
          { value: x.deductionDays, type: Number },
          money(x.earnedPaise),
          money(x.esiPaise),
          money(x.advancesPaise),
          money(x.extrasPaise),
          money(x.clEncashPaise),
          money(x.netPaise),
        ];
      });
      const t = run.totals;
      const bold = (c) => ({ ...c, fontWeight: "bold" });
      const total = [
        bold({ value: "" }), bold({ value: `Total (${t.employees})` }), bold({ value: "" }),
        bold(money(t.grossPaise)), bold({ value: "" }), bold({ value: "" }), bold({ value: "" }), bold({ value: "" }), bold({ value: "" }), // prettier-ignore
        bold(money(t.earnedPaise)), bold(money(t.esiPaise)), bold(money(t.advancesPaise)),
        bold(money(t.extrasPaise)), bold(money(t.clEncashPaise)), bold(money(t.netPaise)),
      ]; // prettier-ignore
      const buffer = await writeXlsxFile([head.map((value) => ({ value, fontWeight: "bold" })), ...body, total]).toBuffer(); // prettier-ignore
      await recordAudit(deps, req, { action: "export", entity: "payroll_run", entityId: month, newValue: { rows: run.rows.length } }); // prettier-ignore
      res
        .set("Content-Type", XLSX)
        .set(
          "Content-Disposition",
          `attachment; filename="payroll-${month}.xlsx"`,
        )
        .send(buffer);
    } catch (err) {
      next(err);
    }
  });

  // A finalised month shows its frozen snapshot; any other month is worked out fresh. Bank digits are Admin-only.
  router.get("/payroll/review", ...read, async (req, res, next) => {
    try {
      const { month } = monthQuery.parse(req.query);
      const tenantId = req.user.tenantId;
      const run = await deps.payrollStore.findFinalRun(tenantId, month);
      let out;
      if (run) {
        out = {
          month,
          hasAttendance: true,
          finalized: true,
          finalizedAt: run.finalizedAt,
          finalizedByName: run.finalizedByName ?? null,
          settingsSource: run.settingsSource,
          fileName: run.fileName ?? null,
          rows: run.rows,
          totals: run.totals,
          blockers: [],
        };
      } else {
        const att = await deps.payrollStore.getAttendance(tenantId, month);
        if (!att) return res.json({ month, hasAttendance: false });
        out = await computeReview(tenantId, month, att);
        out.finalized = false;
      }
      if (req.user.role !== "admin")
        out = { ...out, rows: out.rows.map(({ bankLast4, ...r }) => r) }; // eslint-disable-line no-unused-vars
      res.json(out);
    } catch (err) {
      next(err);
    }
  });

  // commit=false: read the PDF and show what would be saved (saves nothing).
  // commit=true: save it (the same file twice changes nothing; a different file replaces it).
  router.post(
    "/payroll/attendance",
    ...write,
    express.raw({ type: "application/octet-stream", limit: "10mb" }),
    async (req, res, next) => {
      try {
        const { month, commit, fileName } = uploadQuery.parse(req.query);
        if (!Buffer.isBuffer(req.body) || req.body.length === 0)
          throw new AppError(
            "NO_FILE",
            400,
            "Please choose the e-Time Office PDF.",
          );
        let parsed;
        try {
          parsed = await parsePdf(req.body);
        } catch (err) {
          throw new AppError(
            "BAD_PDF",
            400,
            err.message || "This file could not be read as a PDF.",
          );
        }
        const tenantId = req.user.tenantId;
        const problems = [...parsed.problems];
        if (parsed.month && parsed.month !== month)
          problems.push(`This file is for ${parsed.month} but you chose ${month}. Choose the same month, or upload the right file.`); // prettier-ignore

        // Match e-Time codes (0001 = 1) to employees. Two employees that normalise to the same code are ambiguous.
        const people = await deps.employeeStore.allForMatching(tenantId);
        const byCode = new Map();
        for (const p of people) {
          const k = normalizeEmpCode(p.empCode);
          byCode.set(k, [...(byCode.get(k) ?? []), p]);
        }
        const seenIds = new Set();
        const rows = parsed.employees.map((e) => {
          const hits = byCode.get(normalizeEmpCode(e.empCode)) ?? [];
          const warnings = [...e.warnings];
          const m = hits.length === 1 ? hits[0] : null;
          if (m?.status === "left")
            warnings.push("This employee is marked as Left.");
          if (m) seenIds.add(String(m._id));
          const punched = e.days.filter((d) => d.in || d.out).length;
          return {
            empCode: e.empCode,
            name: e.name,
            match: m
              ? {
                  employeeId: String(m._id),
                  name: m.name,
                  group: m.group,
                  status: m.status,
                }
              : null,
            matchProblem:
              hits.length === 0
                ? "NOT_FOUND"
                : hits.length > 1
                  ? "AMBIGUOUS"
                  : null,
            header: e.header,
            punchedDays: punched,
            warnings,
            days: e.days,
          };
        });
        const unmatched = rows.filter((r) => r.matchProblem);
        for (const r of unmatched)
          problems.push(
            r.matchProblem === "NOT_FOUND"
              ? `${r.empCode} ${r.name}: no employee has this e-Time code. Add the employee (or correct the code) first.`
              : `${r.empCode} ${r.name}: more than one employee has this e-Time code.`,
          );
        const notInFile = people
          .filter((p) => p.status === "active" && !seenIds.has(String(p._id)))
          .map((p) => ({
            employeeId: String(p._id),
            empCode: p.empCode,
            name: p.name,
          }));
        const canCommit = problems.length === 0 && rows.length > 0;
        const existing = await deps.payrollStore.getAttendance(tenantId, month);
        const fileHash = createHash("sha256").update(req.body).digest("hex");
        const result = {
          month,
          fileMonth: parsed.month,
          canCommit,
          problems,
          rows,
          notInFile,
          alreadySaved: !!existing,
          sameFile: existing?.fileHash === fileHash,
          locked: !!existing?.finalizedAt,
        };
        if (commit === "false") return res.json({ ...result, saved: false });

        if (!canCommit)
          throw new AppError("CANNOT_SAVE", 409, "This file has problems, so nothing was saved. Fix them and upload again.", { problems }); // prettier-ignore
        if (existing?.finalizedAt)
          throw new AppError(
            "PAYROLL_LOCKED",
            409,
            "This month's payroll is already finalised, so its attendance cannot be replaced.",
          );
        if (existing && existing.fileHash === fileHash)
          return res
            .status(200)
            .json({ ...result, saved: true, unchanged: true });

        await deps.payrollStore.saveAttendance(tenantId, month, {
          fileName: fileName ?? null,
          fileHash,
          employees: rows.map((r) => ({
            employeeId: r.match.employeeId,
            empCode: r.empCode,
            name: r.match.name,
            group: r.match.group,
            header: r.header,
            days: r.days,
          })),
          uploadedBy: String(req.user.id),
          uploadedByName: req.user.name,
        });
        await recordAudit(deps, req, {
          action: existing ? "update" : "create",
          entity: "payroll_attendance",
          entityId: month,
          oldValue: existing
            ? {
                fileHash: existing.fileHash,
                employees: existing.employees.length,
              }
            : null,
          newValue: {
            fileHash,
            fileName: fileName ?? null,
            employees: rows.length,
          },
        });
        res.status(existing ? 200 : 201).json({
          ...result,
          saved: true,
          unchanged: false,
          replaced: !!existing,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
