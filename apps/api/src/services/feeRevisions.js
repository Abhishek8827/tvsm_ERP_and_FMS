import { isCustomHead } from "@erp/shared";
import { chargesForStudent } from "./feePlan.js";
import { AppError } from "../utils/errors.js";

// A charge whose amount comes from the fee chart: monthly heads, and admission / form (once).
const isPriced = (c) =>
  c.head === "admission" || c.head === "form"
    ? c.period === "once"
    : (c.head === "tuition" ||
        c.head === "transport" ||
        isCustomHead(c.head)) &&
      /^\d{4}-\d{2}$/.test(c.period);

/**
 * The charges as the fee engine must see them after mid-year fee changes: a monthly charge carries
 * the sum of its revisions (the posted amount stays in `postedPaise`; `revisionPaise` is the net
 * change). Charges without a revision are returned untouched.
 */
export function applyFeeRevisions(charges, revisions) {
  if (!revisions.length) return charges;
  const sum = new Map();
  const count = new Map();
  for (const r of revisions) {
    const k = String(r.chargeId);
    sum.set(k, (sum.get(k) ?? 0) + r.deltaPaise);
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  return charges.map((c) => {
    const k = String(c._id);
    if (!count.has(k)) return c;
    const d = sum.get(k);
    return {
      ...c,
      amountPaise: c.amountPaise + d,
      postedPaise: c.amountPaise,
      revisionPaise: d,
      revisionCount: count.get(k), // revisions so far (a fee changed up and back down nets to 0)
    };
  });
}

/**
 * Works out, for the given students, which POSTED charges of the whole year differ from the fee
 * chart. A fee that became 0 or was switched off is left as charged (use a rebate). Months not posted yet are ignored (they will be posted at the chart's fee). Students the
 * chart cannot price are listed in `skipped` with the reason, never guessed.
 * Pure given the loaded data, so preview and apply always agree.
 */
export function planRevision({ students, charges, chart, fy, fromPeriod }) {
  const byStudent = new Map();
  for (const c of charges) {
    const k = String(c.studentId);
    if (!byStudent.has(k)) byStudent.set(k, []);
    byStudent.get(k).push(c);
  }
  const items = [];
  const skipped = [];
  for (const s of students) {
    const mine = (byStudent.get(String(s._id)) ?? []).filter(isPriced);
    if (!mine.length) continue;
    let expected;
    try {
      expected = chargesForStudent({ student: s, chart, fy, asOf: null });
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      skipped.push({
        admissionNo: s.admissionNo,
        name: s.name,
        reason: err.message,
      });
      continue;
    }
    const want = new Map(
      expected.map((e) => [`${e.head}|${e.period}`, e.amount]),
    );
    // Months before `fromPeriod` stay as billed and paid. A one-time fee (admission, form) belongs to
    // the start of the year, so it changes only when the change starts from the first month.
    const firstMonth = expected
      .map((e) => e.period)
      .filter((p) => p !== "once")
      .sort()[0];
    const inScope = (c) =>
      !fromPeriod ||
      (c.period === "once"
        ? firstMonth === undefined || fromPeriod <= firstMonth
        : c.period >= fromPeriod);
    for (const c of mine.filter(inScope)) {
      const target = want.get(`${c.head}|${c.period}`);
      // a posted month the chart no longer prices (e.g. months were changed) is left alone
      if (target === undefined || target === c.amountPaise) continue;
      items.push({
        studentId: s._id,
        student: { name: s.name, admissionNo: s.admissionNo },
        classKey: s.classKey,
        chargeId: c._id,
        head: c.head,
        period: c.period,
        dueDate: c.dueDate,
        previousPaise: c.amountPaise,
        newPaise: target,
        deltaPaise: target - c.amountPaise,
        seq: (c.revisionCount ?? 0) + 1,
      });
    }
  }
  return { items, skipped };
}

/** Totals shown in the preview and re-checked at Apply (so a changed picture is never applied blind). */
export function summarise(items) {
  const up = items.filter((i) => i.deltaPaise > 0);
  const down = items.filter((i) => i.deltaPaise < 0);
  return {
    students: new Set(items.map((i) => String(i.studentId))).size,
    months: items.length,
    upPaise: up.reduce((n, i) => n + i.deltaPaise, 0),
    downPaise: down.reduce((n, i) => n - i.deltaPaise, 0),
  };
}

/** Loads everything and works out the change; used by both Preview and Apply so they cannot differ. */
export async function loadRevisionPlan({
  deps,
  tenantId,
  fy,
  proposed,
  fromPeriod,
}) {
  // `proposed` = a changed chart that is not saved yet (preview before Apply).
  const chart = proposed ?? (await deps.feeStore.get(tenantId, fy));
  if (!chart)
    throw new AppError(
      "NO_FEE_STRUCTURE",
      409,
      `No fee chart exists for ${fy} yet.`,
    );
  const [students, charges] = await Promise.all([
    deps.studentStore.activeForPlan(tenantId, {}),
    deps.chargeStore.feeChargesForYear(tenantId, fy),
  ]);
  const { items, skipped } = planRevision({
    students,
    charges,
    chart,
    fy,
    fromPeriod,
  });
  const summary = summarise(items);
  return { items, skipped, summary };
}
