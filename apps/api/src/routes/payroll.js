import { createHash } from "node:crypto";
import express, { Router } from "express";
import { z } from "zod";
import {
  EMPLOYEE_GROUPS,
  EMPLOYEE_GROUP_LABEL,
  calculateMonth,
  dateInMonth,
  defaultTimings,
  grossForMonth,
  isPayrollMonth,
  normalizeEmpCode,
  timingProblems,
} from "@erp/shared";
import { requireRole } from "../middleware/requireRole.js";
import { recordAudit } from "../services/audit.js";
import { countStatuses, parseEtimePdf } from "../services/etimePdf.js";
import { AppError } from "../utils/errors.js";

const monthSchema = z.string().refine(isPayrollMonth, "Use a month like 2026-10");
const monthQuery = z.object({ month: monthSchema });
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
    .array(z.object({ date: z.string(), [extra]: z.string().trim().max(80).default("") }))
    .max(40)
    .default([]);
const settingsBody = z.object({
  timings: z.object(Object.fromEntries(EMPLOYEE_GROUPS.map((g) => [g, timingSchema]))),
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
      if (!dateInMonth(d.date, month)) e[`${key}.${i}.date`] = `${label} ${d.date || "(no date)"} is not in ${month}`;
      else if (seen.has(d.date)) e[`${key}.${i}.date`] = `${label} ${d.date} is listed twice`;
      seen.add(d.date);
    });
  }
  b.holidays.forEach((h, i) => {
    if (!h.name) e[`holidays.${i}.name`] = "Give the holiday a name";
  });
  return e;
}

const shapeSettings = (month, doc, source) => {
  const t = defaultTimings();
  const timings = Object.fromEntries(EMPLOYEE_GROUPS.map((g) => [g, { ...t[g], ...(doc?.timings?.[g] ?? {}) }]));
  const clean = (list, extra) => (list ?? []).map((d) => ({ date: d.date, [extra]: d[extra] ?? "" })).sort((a, b) => a.date.localeCompare(b.date)); // prettier-ignore
  return {
    month,
    // saved = typed for this month; previous = timings carried over from an earlier month; default = owner's start values
    source,
    timings,
    holidays: source === "saved" ? clean(doc.holidays, "name") : [],
    relaxationDays: source === "saved" ? clean(doc.relaxationDays, "note") : [],
    missedPunchRelaxationDays: source === "saved" ? clean(doc.missedPunchRelaxationDays, "note") : [],
    updatedAt: source === "saved" ? doc.updatedAt : null,
    updatedByName: source === "saved" ? (doc.updatedByName ?? null) : null,
  };
};

/**
 * Staff & Payroll, part 1: monthly settings and the e-Time Office attendance upload.
 * Admin writes; the Principal only reads; the Cashier has no access.
 */
export function payrollRouter(deps, authenticate) {
  const router = Router();
  const read = [authenticate, requireRole("admin", "principal")];
  const write = [authenticate, requireRole("admin")];
  const parsePdf = deps.parseEtimePdf ?? parseEtimePdf;

  router.get("/payroll/settings", ...read, async (req, res, next) => {
    try {
      const { month } = monthQuery.parse(req.query);
      const tenantId = req.user.tenantId;
      const saved = await deps.payrollStore.getSettings(tenantId, month);
      if (saved) return res.json(shapeSettings(month, saved, "saved"));
      const earlier = await deps.payrollStore.latestSettingsBefore(tenantId, month);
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
        throw new AppError("VALIDATION_ERROR", 400, "Some settings are invalid.", bad);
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
        oldValue: before ? { timings: before.timings, holidays: before.holidays?.length ?? 0 } : null,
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
      const doc = await deps.payrollStore.getAttendance(req.user.tenantId, month);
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

  // The month's pay worked out fresh from the saved attendance, the month's settings and the salary
  // lines. Nothing is saved: change the settings or upload again and the numbers change.
  router.get("/payroll/review", ...read, async (req, res, next) => {
    try {
      const { month } = monthQuery.parse(req.query);
      const tenantId = req.user.tenantId;
      const att = await deps.payrollStore.getAttendance(tenantId, month);
      if (!att) return res.json({ month, hasAttendance: false });
      const saved = await deps.payrollStore.getSettings(tenantId, month);
      const earlier = saved ? null : await deps.payrollStore.latestSettingsBefore(tenantId, month);
      const settings = shapeSettings(month, saved ?? earlier, saved ? "saved" : earlier ? "previous" : "default");
      const holidays = (saved?.holidays ?? []).map((h) => h.date);
      const relax = (saved?.relaxationDays ?? []).map((h) => h.date);
      const missed = (saved?.missedPunchRelaxationDays ?? []).map((h) => h.date);
      const ids = att.employees.map((e) => String(e.employeeId));
      const [people, lines] = await Promise.all([
        deps.employeeStore.forPayroll(tenantId, ids),
        deps.employeeStore.salaryLinesFor(tenantId, ids),
      ]);
      const person = new Map(people.map((p) => [String(p._id), p]));
      const rows = att.employees.map((e) => {
        const p = person.get(String(e.employeeId));
        const warnings = [];
        if (!p)
          return { employeeId: String(e.employeeId), empCode: e.empCode, name: e.name, group: e.group, problem: "This employee record no longer exists.", warnings, days: [], summary: null }; // prettier-ignore
        const mine = lines.filter((l) => String(l.employeeId) === String(p._id));
        const gross = grossForMonth(mine, month);
        const calc = calculateMonth({
          month,
          timing: settings.timings[p.group],
          holidays,
          relaxationDays: relax,
          missedPunchRelaxationDays: missed,
          days: e.days,
          grossPaise: gross,
          esicApplies: !!p.esicApplies,
        });
        warnings.push(...calc.warnings);
        if (gross === null) warnings.push("No salary line has started for this month, so no amount is worked out. Add it on the employee's page.");
        // The attendance file's own totals, to catch a misread or a different rule at e-Time.
        const h = e.header ?? {};
        const mine2 = countStatuses(e.days);
        if (h.present != null && h.present !== mine2.present)
          warnings.push(`e-Time header says Present ${h.present} but the days add up to ${mine2.present}.`);
        if (h.absent != null && h.absent !== mine2.absent)
          warnings.push(`e-Time header says Absent ${h.absent} but the days add up to ${mine2.absent}.`);
        const ym = (d) => (d ? new Date(d).toISOString().slice(0, 7) : null);
        if (ym(p.joiningDate) === month) warnings.push("Joined this month: check that the days before joining are not paid.");
        if (p.status === "left" && ym(p.leftAt) === month) warnings.push("Left this month: check the days after leaving.");
        else if (p.status === "left" && ym(p.leftAt) < month) warnings.push("Marked as Left before this month.");
        return {
          employeeId: String(p._id),
          empCode: p.empCode,
          name: p.name,
          group: p.group,
          esicApplies: !!p.esicApplies,
          problem: null,
          warnings,
          summary: calc.summary,
          days: calc.days,
        };
      });
      const sum = (f) => rows.reduce((s, r) => s + (r.summary?.[f] ?? 0), 0);
      res.json({
        month,
        hasAttendance: true,
        finalized: !!att.finalizedAt,
        settingsSource: settings.source,
        fileName: att.fileName ?? null,
        rows,
        totals: { employees: rows.length, grossPaise: sum("grossPaise"), earnedPaise: sum("earnedPaise"), esiPaise: sum("esiPaise"), netPaise: sum("netPaise"), withoutSalary: rows.filter((r) => r.summary && r.summary.netPaise === null).length }, // prettier-ignore
      });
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
          throw new AppError("NO_FILE", 400, "Please choose the e-Time Office PDF.");
        let parsed;
        try {
          parsed = await parsePdf(req.body);
        } catch (err) {
          throw new AppError("BAD_PDF", 400, err.message || "This file could not be read as a PDF.");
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
          if (m?.status === "left") warnings.push("This employee is marked as Left.");
          if (m) seenIds.add(String(m._id));
          const punched = e.days.filter((d) => d.in || d.out).length;
          return {
            empCode: e.empCode,
            name: e.name,
            match: m ? { employeeId: String(m._id), name: m.name, group: m.group, status: m.status } : null,
            matchProblem: hits.length === 0 ? "NOT_FOUND" : hits.length > 1 ? "AMBIGUOUS" : null,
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
          .map((p) => ({ employeeId: String(p._id), empCode: p.empCode, name: p.name }));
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
          throw new AppError("PAYROLL_LOCKED", 409, "This month's payroll is already finalised, so its attendance cannot be replaced.");
        if (existing && existing.fileHash === fileHash)
          return res.status(200).json({ ...result, saved: true, unchanged: true });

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
          oldValue: existing ? { fileHash: existing.fileHash, employees: existing.employees.length } : null,
          newValue: { fileHash, fileName: fileName ?? null, employees: rows.length },
        });
        res.status(existing ? 200 : 201).json({ ...result, saved: true, unchanged: false, replaced: !!existing });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
