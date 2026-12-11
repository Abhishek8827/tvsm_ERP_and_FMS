import { Router } from "express";
import { z } from "zod";
import {
  CLASS_KEYS,
  CUSTOM_HEAD_KEY,
  CUSTOM_HEAD_RECEIPTS,
  MAX_CUSTOM_HEADS,
  SETTABLE_HEADS,
  STREAMS,
  STREAM_CLASSES,
  builtinHeadLabel,
  makeHeadKey,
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
  // The school's own monthly heads. Left out = keep what the year already has.
  customHeads: z
    .array(
      z.object({
        key: z.string().regex(CUSTOM_HEAD_KEY).optional(), // missing = a new head
        label: z.string().trim().min(2).max(30),
        receipt: z.enum(CUSTOM_HEAD_RECEIPTS),
        active: z.boolean().default(true),
        classAmounts: z
          .array(
            z.object({ classKey: z.enum(CLASS_KEYS), monthlyPaise: paise }),
          )
          .max(CLASS_KEYS.length),
      }),
    )
    .max(MAX_CUSTOM_HEADS)
    .optional(),
  // Stream-wise amounts for 11th / 12th. Left out = keep what the year has; [] = none.
  streamFees: z
    .array(
      z.object({
        classKey: z.enum(STREAM_CLASSES),
        stream: z.enum(STREAMS),
        head: z.string().regex(/^(tuition|admission|x_[a-z0-9_]{1,40})$/),
        paise,
      }),
    )
    .max(400)
    .optional(),
  // Rename / switch off the four built-in heads. Left out = keep what the year already has.
  headSettings: z
    .object(
      Object.fromEntries(
        SETTABLE_HEADS.map((k) => [
          k,
          z
            .object({
              label: z.string().trim().min(2).max(30).optional(),
              active: z.boolean().optional(),
            })
            .strict()
            .optional(),
        ]),
      ),
    )
    .strict()
    .optional(),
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
  billingMonths: sessionMonths(f.billingMonths),
  streamFees: (f.streamFees ?? []).map((x) => ({
    classKey: x.classKey,
    stream: x.stream,
    head: x.head,
    paise: x.paise,
  })),
  headSettings: Object.fromEntries(
    SETTABLE_HEADS.map((k) => [
      k,
      {
        label: builtinHeadLabel(k, f),
        active: f.headSettings?.[k]?.active !== false,
      },
    ]),
  ),
  customHeads: (f.customHeads ?? []).map((h) => ({
    key: h.key,
    label: h.label,
    receipt: h.receipt,
    active: h.active !== false,
    fromPeriod: h.fromPeriod ?? null,
    classAmounts: (h.classAmounts ?? []).map((c) => ({
      classKey: c.classKey,
      monthlyPaise: c.monthlyPaise,
    })),
  })),
});

/**
 * Stream-wise amounts: each (class, stream, head) once, the head must exist, and, because posted fees
 * never change, they cannot change after the year's monthly fees are posted ("no mid-year change").
 */
async function checkStreamFees({
  deps,
  tenantId,
  fy,
  incoming,
  before,
  heads,
}) {
  const known = new Set([
    "tuition",
    "admission",
    ...heads.map((h) => h.key).filter(Boolean),
  ]);
  const seen = new Set();
  for (const f of incoming) {
    const id = `${f.classKey}|${f.stream}|${f.head}`;
    if (seen.has(id))
      throw new AppError("VALIDATION_ERROR", 400, "A stream amount is listed twice.", { streamFees: "A stream amount is listed twice." }); // prettier-ignore
    seen.add(id);
    if (!known.has(f.head))
      throw new AppError("VALIDATION_ERROR", 400, "A stream amount is for a fee head that does not exist.", { streamFees: "Unknown fee head" }); // prettier-ignore
  }
  const norm = (list) =>
    (list ?? [])
      .map((f) => `${f.classKey}|${f.stream}|${f.head}|${f.paise}`)
      .sort()
      .join(",");
  if (
    before &&
    norm(incoming) !== norm(before.streamFees) &&
    (await deps.chargeStore.hasMonthlyCharges(tenantId, fy))
  )
    throw new AppError(
      "STREAM_FEES_LOCKED",
      409,
      "Fees for this year are already posted, so the stream-wise fees cannot change now.",
    );
  return incoming;
}

// Names the other receipt lines already use (a renamed built-in head may not take them).
const TAKEN_LABELS = [
  "old fees",
  "old transport fees",
  "t.c.",
  "tc",
  "other",
  "late fee",
  "late fees",
];

/**
 * Validates and tidies the built-in heads' settings: a name only when it differs from the standard
 * one, no two heads (or own heads) with the same name, no name another receipt line already uses.
 */
function checkHeadSettings(incoming, data) {
  const out = {};
  const seen = new Map();
  const bad = (message, key) => {
    throw new AppError("VALIDATION_ERROR", 400, message, { [key]: message });
  };
  for (const k of SETTABLE_HEADS) {
    const label = builtinHeadLabel(k, { headSettings: incoming });
    const low = label.toLowerCase();
    if (TAKEN_LABELS.includes(low))
      bad(`"${label}" is already used for another receipt line.`, k);
    if (seen.has(low)) bad(`"${label}" is used for two fee heads.`, k);
    seen.set(low, k);
    out[k] = {
      ...(incoming[k]?.label ? { label } : {}),
      ...(incoming[k]?.active === false ? { active: false } : {}),
    };
  }
  for (const h of data.customHeads ?? []) {
    if (seen.has(h.label.toLowerCase()))
      bad(
        `"${h.label}" is already the name of a built-in fee head.`,
        "customHeads",
      );
  }
  return out;
}

// Names the built-in heads already use on screen and on paper.
const RESERVED_LABELS = [
  "tuition",
  "tuition fees",
  "transport",
  "transport fees",
  "bus",
  "admission",
  "admission fees",
  "form",
  "form fees",
  "t.c.",
  "tc",
  "other",
  "old fees",
  "late fee",
  "late fees",
];

/**
 * Checks the school's own heads against what is saved. Keys never change; a head is switched off,
 * never removed; a head that already has charges stays on the same receipt. New heads get their key
 * here and start billing from the current month (never back-dated).
 */
async function checkCustomHeads({ deps, tenantId, fy, incoming, before }) {
  const fail = (message) => {
    throw new AppError("VALIDATION_ERROR", 400, message, {
      customHeads: message,
    });
  };
  const old = before?.customHeads ?? [];
  const oldByKey = new Map(old.map((h) => [h.key, h]));
  const seen = new Set();
  const names = new Set();
  const out = [];
  for (const h of incoming) {
    if (h.key && !oldByKey.has(h.key))
      fail("One of the fee heads is unknown. Reload the page and try again.");
    if (h.key && seen.has(h.key)) fail("The same fee head is listed twice.");
    const lower = h.label.toLowerCase().replace(/\s+/g, " ");
    if (RESERVED_LABELS.includes(lower))
      fail(`"${h.label}" is already a built-in fee. Use another name.`);
    if (names.has(lower)) fail(`There are two fee heads named "${h.label}".`);
    names.add(lower);
    const classes = h.classAmounts.map((c) => c.classKey);
    if (new Set(classes).size !== classes.length)
      fail(`"${h.label}" lists a class twice.`);
    if (h.key) {
      seen.add(h.key);
      const was = oldByKey.get(h.key);
      if (
        was.receipt !== h.receipt &&
        (await deps.chargeStore.headHasCharges(tenantId, fy, h.key))
      )
        fail(
          `"${was.label}" already has fees posted, so it cannot move to the other receipt.`,
        );
      out.push({ ...h, fromPeriod: was.fromPeriod });
    } else {
      const key = makeHeadKey(h.label, [
        ...old.map((x) => x.key),
        ...out.map((x) => x.key),
      ]);
      if (!key) fail(`"${h.label}" needs letters or numbers in its name.`);
      // A head added now bills from this month on, so parents are never charged for past months.
      out.push({ ...h, key, fromPeriod: todayIst().slice(0, 7) });
    }
  }
  for (const was of old)
    if (!seen.has(was.key))
      fail(
        `"${was.label}" cannot be deleted. Switch it off instead; old receipts keep its name.`,
      );
  return out;
}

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
        if (data.customHeads)
          data.customHeads = await checkCustomHeads({
            deps,
            tenantId: req.user.tenantId,
            fy,
            incoming: data.customHeads,
            before,
          });
        else delete data.customHeads;
        if (data.streamFees)
          data.streamFees = await checkStreamFees({
            deps,
            tenantId: req.user.tenantId,
            fy,
            incoming: data.streamFees,
            before,
            heads: data.customHeads ?? before?.customHeads ?? [],
          });
        else delete data.streamFees;
        if (data.headSettings)
          data.headSettings = checkHeadSettings(data.headSettings, data);
        else delete data.headSettings;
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
        });
        res.json({
          fy,
          summary: plan.summary,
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
          newValue: { fy, ...s, saved },
        });
        res.json({ fy, applied: saved, summary: s });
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
