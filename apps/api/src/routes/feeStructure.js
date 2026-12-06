import { Router } from "express";
import { z } from "zod";
import {
  CLASS_KEYS,
  DEFAULT_FEE_CONFIG,
  LATE_FEE_MODES,
  sessionMonths,
  todayIst,
} from "@erp/shared";
import { requireRole } from "../middleware/requireRole.js";
import { recordAudit } from "../services/audit.js";
import { AppError, notFound } from "../utils/errors.js";
import { loadRevisionPlan } from "../services/feeRevisions.js";

const paise = z.number().int().min(0).max(100_000_000);
const body = z.object({
  classFees: z
    .array(
      z.object({
        classKey: z.enum(CLASS_KEYS),
        monthlyTuitionPaise: paise,
        admissionPaise: paise,
      }),
    )
    .min(1),
  formFeePaise: paise,
  villages: z.array(
    z.object({ name: z.string().trim().min(1).max(50), monthlyPaise: paise }),
  ),
  dueDay: z.number().int().min(1).max(28).default(10),
  graceDays: z.number().int().min(0).max(60).default(10),
  lateFeePaise: paise.default(10000),
  lateFeeMode: z.enum(LATE_FEE_MODES).default("per_month"),
  // Most one overdue month can cost; leave empty for no cap.
  lateFeeCapPaise: paise.nullable().default(null),
  // The months this school bills (1-12). Left out = keep what the year already has.
  billingMonths: z
    .array(z.number().int().min(1).max(12))
    .min(1)
    .max(12)
    .optional(),
});
export const DUE_DAY_CONFIRM = "CHANGE DUE DATE";
const dueDayBody = z.object({
  dueDay: z.number().int().min(1).max(28),
  reason: z
    .string()
    .trim()
    .min(5, "Write the reason (at least 5 letters)")
    .max(300),
  confirm: z.literal(DUE_DAY_CONFIRM, {
    message: `Type ${DUE_DAY_CONFIRM} to confirm`,
  }),
});
const fyParam = z.string().regex(/^\d{4}-\d{2}$/, "Use a year like 2026-27");

const shape = (f) => ({
  fy: f.fy,
  classFees: f.classFees,
  formFeePaise: f.formFeePaise,
  villages: f.villages,
  dueDay: f.dueDay,
  graceDays: f.graceDays,
  lateFeePaise: f.lateFeePaise,
  lateFeeMode: f.lateFeeMode ?? DEFAULT_FEE_CONFIG.lateFeeMode,
  lateFeeCapPaise: f.lateFeeCapPaise ?? null,
  billingMonths: sessionMonths(f.billingMonths),
});

/** Fee chart: all roles can read (Cashier needs amounts); only Admin can change it. */
export function feeStructureRouter(deps, authenticate) {
  const router = Router();

  router.get(
    "/fee-structure/:fy",
    authenticate,
    requireRole("admin", "principal", "cashier"),
    async (req, res, next) => {
      try {
        const fy = fyParam.parse(req.params.fy);
        const found = await deps.feeStore.get(req.user.tenantId, fy);
        if (!found) throw notFound("Fee structure for this year");
        res.json(shape(found));
      } catch (err) {
        next(err);
      }
    },
  );

  router.put(
    "/fee-structure/:fy",
    authenticate,
    requireRole("admin"),
    async (req, res, next) => {
      try {
        const fy = fyParam.parse(req.params.fy);
        const data = body.parse(req.body);
        const before = await deps.feeStore.get(req.user.tenantId, fy);
        // The due day has its own guarded setting; saving the chart never changes it.
        if (before) data.dueDay = before.dueDay;
        // Billing months decide which instalments exist. Once a month is posted they cannot change,
        // or posted fees and the schedule would disagree (a mid-year fee change is a separate step).
        const months = data.billingMonths
          ? sessionMonths(data.billingMonths)
          : undefined;
        const currentMonths = sessionMonths(before?.billingMonths);
        if (months && before && months.join() !== currentMonths.join()) {
          if (await deps.chargeStore.hasMonthlyCharges(req.user.tenantId, fy))
            throw new AppError(
              "MONTHS_LOCKED",
              409,
              "Fees for this year are already posted, so the billing months cannot change now.",
            );
        }
        if (months) data.billingMonths = months;
        else delete data.billingMonths;
        const saved = await deps.feeStore.save(req.user.tenantId, fy, data);
        await recordAudit(deps, req, {
          action: before ? "update" : "create",
          entity: "fee_structure",
          entityId: fy,
          oldValue: before ? shape(before) : undefined,
          newValue: shape(saved),
        });
        res.json(shape(saved));
      } catch (err) {
        next(err);
      }
    },
  );

  router.put(
    "/fee-structure/:fy/due-day",
    authenticate,
    requireRole("admin"),
    async (req, res, next) => {
      try {
        const fy = fyParam.parse(req.params.fy);
        const input = dueDayBody.parse(req.body);
        const before = await deps.feeStore.get(req.user.tenantId, fy);
        if (!before) throw notFound("Fee structure for this year");
        const saved = await deps.feeStore.setDueDay(
          req.user.tenantId,
          fy,
          input.dueDay,
        );
        const moved = await deps.chargeStore.moveMonthlyDueDay(
          req.user.tenantId,
          fy,
          input.dueDay,
          todayIst(),
        );
        await recordAudit(deps, req, {
          action: "update",
          entity: "fee_structure",
          entityId: fy,
          reason: input.reason,
          oldValue: { dueDay: before.dueDay },
          newValue: { dueDay: saved.dueDay, chargesMoved: moved },
        });
        res.json({ ...shape(saved), chargesMoved: moved });
      } catch (err) {
        next(err);
      }
    },
  );

  // ---- Mid-year fee change: bring posted months in line with the fee chart as it is now. ----
  const revisionBody = z.object({
    reason: z
      .string()
      .trim()
      .min(5, "Write the reason (at least 5 letters)")
      .max(300),
    // Apply is allowed only for exactly the change the Admin saw in the preview.
    expect: z.object({
      months: z.number().int().min(0),
      upPaise: z.number().int().min(0),
      downPaise: z.number().int().min(0),
    }),
    batchId: z.string().min(8).max(64), // one id per click: a repeated request is harmless
  });

  router.post(
    "/fee-structure/:fy/revision/preview",
    authenticate,
    requireRole("admin"),
    async (req, res, next) => {
      try {
        const fy = fyParam.parse(req.params.fy);
        const plan = await loadRevisionPlan({
          deps,
          tenantId: req.user.tenantId,
          fy,
          asOf: todayIst(),
        });
        res.json({
          fy,
          summary: plan.summary,
          lateFee: plan.lateFee,
          skipped: plan.skipped.slice(0, 50),
          skippedCount: plan.skipped.length,
          // the first rows only; the totals above cover everything
          rows: plan.items.slice(0, 200).map(previewRow),
          rowsShown: Math.min(plan.items.length, 200),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/fee-structure/:fy/revision/apply",
    authenticate,
    requireRole("admin"),
    async (req, res, next) => {
      try {
        const fy = fyParam.parse(req.params.fy);
        const input = revisionBody.parse(req.body);
        const tenantId = req.user.tenantId;
        const plan = await loadRevisionPlan({
          deps,
          tenantId,
          fy,
          asOf: todayIst(),
        });
        const s = plan.summary;
        if (
          s.months !== input.expect.months ||
          s.upPaise !== input.expect.upPaise ||
          s.downPaise !== input.expect.downPaise
        )
          throw new AppError(
            "REVISION_CHANGED",
            409,
            "The fees changed since you looked at the preview. Preview again before applying.",
          );
        if (s.months === 0)
          throw new AppError(
            "NOTHING_TO_CHANGE",
            409,
            "Posted fees already match the fee chart.",
          );
        const saved = await deps.chargeStore.saveRevisions(
          tenantId,
          plan.items.map((i) => ({
            studentId: i.studentId,
            fy,
            head: i.head,
            period: i.period,
            chargeId: i.chargeId,
            dueDate: i.dueDate,
            previousPaise: i.previousPaise,
            newPaise: i.newPaise,
            deltaPaise: i.deltaPaise,
            seq: i.seq,
            batchId: input.batchId,
            reason: input.reason,
            student: i.student,
            createdBy: String(req.user.id),
            createdByName: req.user.name,
          })),
        );
        await recordAudit(deps, req, {
          action: "update",
          entity: "fee_revision",
          entityId: input.batchId,
          reason: input.reason,
          newValue: { fy, ...s, lateFee: plan.lateFee, saved },
        });
        res.json({ fy, applied: saved, summary: s, lateFee: plan.lateFee });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}

const previewRow = (i) => ({
  admissionNo: i.student.admissionNo,
  name: i.student.name,
  classKey: i.classKey,
  head: i.head,
  period: i.period,
  dueDate: i.dueDate,
  previousPaise: i.previousPaise,
  newPaise: i.newPaise,
  deltaPaise: i.deltaPaise,
});
