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
  getFinancialYear,
  instalmentSchedule,
  makeHeadKey,
  nextFy,
  prevFy,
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
        // First month billed (YYYY-MM). New head and switching a head on again: the Admin chooses.
        fromPeriod: z
          .string()
          .regex(/^\d{4}-\d{2}$/)
          .optional(),
        // Only these months are billed (empty or missing = every month from fromPeriod).
        months: z
          .array(z.string().regex(/^\d{4}-\d{2}$/))
          .max(12)
          .optional(),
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
  // Late fee per unpaid month, school and bus apart. Left out = keep what the year has. On a locked
  // chart a new amount starts from the month the change starts from; earlier months keep theirs.
  lateFeeSchoolPaise: paise.optional(),
  lateFeeTransportPaise: paise.optional(),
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

const reasonText = z
  .string()
  .trim()
  .min(5, "Write the reason (at least 5 letters)")
  .max(300);
// The month a fee change starts from (YYYY-MM). Earlier months stay as billed and paid.
const fromMonth = z.string().regex(/^\d{4}-\d{2}$/);
const changeBody = z.object({ chart: body, fromPeriod: fromMonth });
const changeApplyBody = z.object({
  chart: body,
  fromPeriod: fromMonth,
  reason: reasonText,
  batchId: z.string().min(8).max(100),
  expect: z.object({
    months: z.number().int().min(0),
    upPaise: z.number().int().min(0),
    downPaise: z.number().int().min(0),
  }),
});

const shape = (f) => ({
  fy: f.fy,
  draft: !!f.draft,
  finalizedAt: f.finalizedAt ?? null,
  finalizedByName: f.finalizedByName ?? null,
  classFees: f.classFees,
  formFeePaise: f.formFeePaise,
  villages: f.villages,
  dueDay: f.dueDay,
  graceDays: f.graceDays,
  billingMonths: sessionMonths(f.billingMonths),
  lateFeeSchoolPaise: latestLateRate(f).schoolPaise ?? 0,
  lateFeeTransportPaise: latestLateRate(f).transportPaise ?? 0,
  lateFeeRates: (f.lateFeeRates ?? []).map((r) => ({
    fromPeriod: r.fromPeriod,
    schoolPaise: r.schoolPaise,
    transportPaise: r.transportPaise,
  })),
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
    months: h.months ?? [],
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
async function checkCustomHeads({
  deps,
  tenantId,
  fy,
  incoming,
  before,
  periods,
}) {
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
  const inYear = new Set(periods);
  const today = todayIst().slice(0, 7);
  // Default start: this month, but never before the year starts or after it ends.
  const defaultFrom = periods.find((p) => p >= today) ?? periods.at(-1);
  const checkFrom = (h, from) => {
    if (!inYear.has(from))
      fail(`"${h.label}": choose a start month inside ${fy}.`);
    return from;
  };
  const monthsOf = (h) => {
    const list = [...new Set(h.months ?? [])].sort();
    for (const m of list)
      if (!inYear.has(m))
        fail(`"${h.label}": ${m} is not a fee month of ${fy}.`);
    return list.length === periods.length ? [] : list; // all months = no limit
  };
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
      // Switching a head on again needs a start month; nothing else may move it.
      const switchedOn = was.active === false && h.active !== false;
      if (switchedOn && !h.fromPeriod)
        fail(`"${h.label}": choose the month it starts from.`);
      out.push({
        ...h,
        fromPeriod: switchedOn ? checkFrom(h, h.fromPeriod) : was.fromPeriod,
        months: monthsOf(h),
      });
    } else {
      const key = makeHeadKey(h.label, [
        ...old.map((x) => x.key),
        ...out.map((x) => x.key),
      ]);
      if (!key) fail(`"${h.label}" needs letters or numbers in its name.`);
      // A new head bills from the month the Admin chose (default: this month).
      out.push({
        ...h,
        key,
        fromPeriod: checkFrom(h, h.fromPeriod ?? defaultFrom),
        months: monthsOf(h),
      });
    }
  }
  for (const was of old)
    if (!seen.has(was.key))
      fail(
        `"${was.label}" cannot be deleted. Switch it off instead; old receipts keep its name.`,
      );
  return out;
}

/**
 * Checks a chart sent by the Admin against the year as it is now. `midYear` = a locked chart is
 * being changed, so posted fees are recalculated and the stream amounts may move with them.
 */
/** The late fee amounts now in force: the last entry of the chart's rate list. */
const latestLateRate = (f) =>
  [...(f?.lateFeeRates ?? [])]
    .sort((a, b) => a.fromPeriod.localeCompare(b.fromPeriod))
    .at(-1) ?? { schoolPaise: 0, transportPaise: 0 };

async function prepare({
  deps,
  tenantId,
  fy,
  input,
  before,
  midYear = false,
  fromPeriod,
}) {
  const data = { ...input };
  // The due day has its own guarded setting; saving the chart never changes it.
  if (before) data.dueDay = before.dueDay;
  data.villages = data.villages.map((v) => ({
    ...v,
    name: v.name.toUpperCase(),
  }));
  // Billing months decide which instalments exist. Once a month is posted they cannot change,
  // or posted fees and the schedule would disagree.
  const months = data.billingMonths
    ? sessionMonths(data.billingMonths)
    : undefined;
  const currentMonths = sessionMonths(before?.billingMonths);
  if (months && before && months.join() !== currentMonths.join()) {
    if (await deps.chargeStore.hasMonthlyCharges(tenantId, fy))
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
      tenantId,
      fy,
      incoming: data.customHeads,
      before,
      periods: instalmentSchedule(
        fy,
        before?.dueDay,
        months ?? before?.billingMonths,
      ).map((i) => i.period),
    });
  else delete data.customHeads;
  // Late fee: a draft keeps one rate for the whole year; a locked chart adds a new rate that
  // starts from the chosen month (months before it keep the old amount).
  const lateSchool = data.lateFeeSchoolPaise;
  const lateBus = data.lateFeeTransportPaise;
  delete data.lateFeeSchoolPaise;
  delete data.lateFeeTransportPaise;
  if (lateSchool !== undefined || lateBus !== undefined) {
    const now = latestLateRate(before);
    const rate = {
      schoolPaise: lateSchool ?? now.schoolPaise,
      transportPaise: lateBus ?? now.transportPaise,
    };
    const periods = instalmentSchedule(
      fy,
      before?.dueDay,
      months ?? before?.billingMonths,
    ).map((i) => i.period);
    if (!midYear || !before?.lateFeeRates?.length) {
      data.lateFeeRates = [{ fromPeriod: periods[0], ...rate }];
    } else if (
      rate.schoolPaise !== now.schoolPaise ||
      rate.transportPaise !== now.transportPaise
    ) {
      const from = periods.includes(fromPeriod) ? fromPeriod : periods[0];
      data.lateFeeRates = [
        ...before.lateFeeRates.filter((r) => r.fromPeriod !== from),
        { fromPeriod: from, ...rate },
      ];
    }
  }
  if (data.streamFees)
    data.streamFees = await checkStreamFees({
      deps,
      tenantId,
      fy,
      incoming: data.streamFees,
      before: midYear ? undefined : before,
      heads: data.customHeads ?? before?.customHeads ?? [],
    });
  else delete data.streamFees;
  if (data.headSettings)
    data.headSettings = checkHeadSettings(data.headSettings, data);
  else delete data.headSettings;
  return data;
}

/** Fee chart: all roles can read (Cashier needs amounts); only Admin can change it. */
export function feeStructureRouter(deps, authenticate) {
  const router = Router();

  const saveChanges = async (req, fy, plan, input) => {
    if (!plan.items.length) return 0;
    const saved = await deps.chargeStore.saveRevisions(
      req.user.tenantId,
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
      newValue: { fy, fromPeriod: input.fromPeriod, ...plan.summary, saved },
    });
    return saved;
  };

  router.get(
    "/fee-structure/:fy",
    authenticate,
    requireRole("admin", "principal", "cashier"),
    async (req, res, next) => {
      try {
        const fy = fyParam.parse(req.params.fy);
        // The Cashier never sees a draft: those are not fees yet.
        const read =
          req.user.role === "cashier"
            ? deps.feeStore.get
            : deps.feeStore.getAny;
        const found = await read(req.user.tenantId, fy);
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
        const input = body.parse(req.body);
        const tenantId = req.user.tenantId;
        const before = await deps.feeStore.getAny(tenantId, fy);
        if (before && !before.draft)
          throw new AppError(
            "FEES_LOCKED",
            409,
            "These fees are final and locked. Use Change fees.",
          );
        const data = await prepare({ deps, tenantId, fy, input, before });
        data.draft = true; // nothing is billed until the Admin finalizes it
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
        const before = await deps.feeStore.getAny(req.user.tenantId, fy);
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
    fromPeriod: fromMonth,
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

  // Start a year's chart from last year's. It is a draft: edit it, then finalize.
  router.post(
    "/fee-structure/:fy/copy",
    authenticate,
    requireRole("admin"),
    async (req, res, next) => {
      try {
        const fy = fyParam.parse(req.params.fy);
        const tenantId = req.user.tenantId;
        const current = getFinancialYear(new Date());
        if (fy !== current && fy !== nextFy(current))
          throw new AppError(
            "YEAR_NOT_ALLOWED",
            400,
            "Only this year or next year can be prepared.",
          );
        if (await deps.feeStore.getAny(tenantId, fy))
          throw new AppError(
            "ALREADY_EXISTS",
            409,
            `A fee structure for ${fy} already exists. It was not changed.`,
          );
        const source = await deps.feeStore.get(tenantId, prevFy(fy));
        if (!source)
          throw new AppError(
            "NOTHING_TO_COPY",
            409,
            `There is no finalized fee structure for ${prevFy(fy)} to copy.`,
          );
        const old = shape(source);
        const data = Object.fromEntries(
          [
            "classFees",
            "formFeePaise",
            "villages",
            "dueDay",
            "graceDays",
            "billingMonths",
            "streamFees",
            "headSettings",
            "customHeads",
          ]
            .filter((k) => old[k] !== undefined)
            .map((k) => [k, old[k]]),
        );
        // A copied head starts at the beginning of the new year; its ticked months move one year on.
        const oneYear = (p) => `${Number(p.slice(0, 4)) + 1}${p.slice(4)}`;
        // The late fee amounts carry over; they start from the first month of the new year.
        const rate = latestLateRate(data);
        data.lateFeeRates = [
          {
            fromPeriod: instalmentSchedule(
              fy,
              data.dueDay,
              data.billingMonths,
            )[0].period,
            schoolPaise: rate.schoolPaise ?? 0,
            transportPaise: rate.transportPaise ?? 0,
          },
        ];
        if (data.customHeads)
          data.customHeads = data.customHeads.map((h) => ({
            ...h,
            fromPeriod: undefined,
            months: (h.months ?? []).map(oneYear),
          }));
        const saved = await deps.feeStore.save(tenantId, fy, {
          ...data,
          draft: true,
        });
        await recordAudit(deps, req, {
          action: "create",
          entity: "fee_structure",
          entityId: fy,
          newValue: shape(saved),
        });
        res.status(201).json(shape(saved));
      } catch (err) {
        next(err);
      }
    },
  );

  // Finalize = the fees of this year are decided: billing starts using them and they lock.
  router.post(
    "/fee-structure/:fy/finalize",
    authenticate,
    requireRole("admin"),
    async (req, res, next) => {
      try {
        const fy = fyParam.parse(req.params.fy);
        const tenantId = req.user.tenantId;
        const before = await deps.feeStore.getAny(tenantId, fy);
        if (!before) throw notFound("Fee structure for this year");
        if (!before.draft)
          throw new AppError(
            "FEES_LOCKED",
            409,
            "These fees are already final.",
          );
        const saved = await deps.feeStore.save(tenantId, fy, {
          draft: false,
          finalizedAt: new Date(),
          finalizedByName: req.user.name,
        });
        await recordAudit(deps, req, {
          action: "update",
          entity: "fee_structure",
          entityId: fy,
          oldValue: { draft: true },
          newValue: { draft: false },
        });
        res.json(shape(saved));
      } catch (err) {
        next(err);
      }
    },
  );

  // Changing LOCKED fees: preview who is affected, then apply with a reason. The change starts from
  // the month the Admin chooses; earlier months stay as billed and paid (owner's rule, 2026-12-15).
  const planChange = async (tenantId, fy, input, fromPeriod) => {
    const before = await deps.feeStore.get(tenantId, fy);
    if (!before)
      throw new AppError(
        "NOT_FINAL",
        409,
        "These fees are not final yet. Edit and save them directly.",
      );
    const data = await prepare({
      deps,
      tenantId,
      fy,
      input,
      before,
      midYear: true,
      fromPeriod,
    });
    const plan = await loadRevisionPlan({
      deps,
      tenantId,
      fy,
      proposed: { ...before, ...data, fy },
      fromPeriod,
    });
    return { before, data, plan };
  };

  router.post(
    "/fee-structure/:fy/change/preview",
    authenticate,
    requireRole("admin"),
    async (req, res, next) => {
      try {
        const fy = fyParam.parse(req.params.fy);
        const { chart, fromPeriod } = changeBody.parse(req.body);
        const { plan } = await planChange(
          req.user.tenantId,
          fy,
          chart,
          fromPeriod,
        );
        res.json(previewOf(fy, plan));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/fee-structure/:fy/change/apply",
    authenticate,
    requireRole("admin"),
    async (req, res, next) => {
      try {
        const fy = fyParam.parse(req.params.fy);
        const input = changeApplyBody.parse(req.body);
        const tenantId = req.user.tenantId;
        const { before, data, plan } = await planChange(
          tenantId,
          fy,
          input.chart,
          input.fromPeriod,
        );
        sameAsPreview(plan.summary, input.expect);
        const saved = await deps.feeStore.save(tenantId, fy, data);
        await recordAudit(deps, req, {
          action: "update",
          entity: "fee_structure",
          entityId: fy,
          reason: input.reason,
          oldValue: shape(before),
          newValue: shape(saved),
        });
        // If this step fails, the panel "Apply fee change to posted fees" still shows and fixes it.
        const applied = await saveChanges(req, fy, plan, input);
        res.json({
          ...shape(saved),
          applied,
          summary: plan.summary,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/fee-structure/:fy/revision/preview",
    authenticate,
    requireRole("admin"),
    async (req, res, next) => {
      try {
        const fy = fyParam.parse(req.params.fy);
        const { fromPeriod } = z
          .object({ fromPeriod: fromMonth })
          .parse(req.body);
        const plan = await loadRevisionPlan({
          deps,
          tenantId: req.user.tenantId,
          fy,
          fromPeriod,
        });
        res.json(previewOf(fy, plan));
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
          fromPeriod: input.fromPeriod,
        });
        sameAsPreview(plan.summary, input.expect);
        const s = plan.summary;
        if (s.months === 0)
          throw new AppError(
            "NOTHING_TO_CHANGE",
            409,
            "Posted fees already match the fee chart.",
          );
        const saved = await saveChanges(req, fy, plan, input);
        res.json({ fy, applied: saved, summary: s });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}

const previewOf = (fy, plan) => ({
  fy,
  summary: plan.summary,
  skipped: plan.skipped.slice(0, 50),
  skippedCount: plan.skipped.length,
  // the first rows only; the totals above cover everything
  rows: plan.items.slice(0, 200).map(previewRow),
  rowsShown: Math.min(plan.items.length, 200),
});

// Never apply a different picture from the one the Admin looked at.
function sameAsPreview(now, seen) {
  if (
    now.months !== seen.months ||
    now.upPaise !== seen.upPaise ||
    now.downPaise !== seen.downPaise
  )
    throw new AppError(
      "REVISION_CHANGED",
      409,
      "The fees changed since you looked at the preview. Preview again before applying.",
    );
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
