import {
  computeDues,
  creditsFromReceipts,
  lateSettledFromReceipts,
} from "@erp/shared";
import { chargesForStudent } from "./feePlan.js";
import { AppError } from "../utils/errors.js";

const MONTHLY = ["tuition", "transport"];
const isMonthly = (c) =>
  MONTHLY.includes(c.head) && /^\d{4}-\d{2}$/.test(c.period);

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
 * Works out, for the given students, which POSTED monthly charges differ from the fee chart as it
 * is now. Months not posted yet are ignored (they will be posted at the chart's fee). Students the
 * chart cannot price are listed in `skipped` with the reason, never guessed.
 * Pure given the loaded data, so preview and apply always agree.
 */
export function planRevision({ students, charges, chart, fy }) {
  const byStudent = new Map();
  for (const c of charges) {
    const k = String(c.studentId);
    if (!byStudent.has(k)) byStudent.set(k, []);
    byStudent.get(k).push(c);
  }
  const items = [];
  const skipped = [];
  for (const s of students) {
    const mine = (byStudent.get(String(s._id)) ?? []).filter(isMonthly);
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
    for (const c of mine) {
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

/**
 * Late fee effect of the change, per student: the late fee the school would show BEFORE and AFTER,
 * using the same fee engine as Collect Fee. A rise in a month that was already paid can start a
 * late fee at once, because the extra is due on the month's original date.
 */
export function lateFeeEffect({
  items,
  charges,
  receiptsBy,
  rebatesBy,
  chart,
  asOf,
}) {
  const ids = [...new Set(items.map((i) => String(i.studentId)))];
  let beforeTotal = 0;
  let afterTotal = 0;
  let studentsAffected = 0;
  const change = new Map(items.map((i) => [String(i.chargeId), i.deltaPaise]));
  for (const id of ids) {
    const mine = charges.filter((c) => String(c.studentId) === id);
    const lines = [
      ...(receiptsBy.get(id) ?? []),
      ...((rebatesBy.get(id) ?? []).length
        ? [
            {
              lines: [],
              concessionLines: (rebatesBy.get(id) ?? []).flatMap(
                (r) => r.lines,
              ),
              lateFee: {
                periods: (rebatesBy.get(id) ?? []).flatMap(
                  (r) => r.periods ?? [],
                ),
              },
            },
          ]
        : []),
    ];
    const run = (withChange) =>
      computeDues({
        charges: mine.map((c) => {
          const d = withChange ? (change.get(String(c._id)) ?? 0) : 0;
          return {
            id: String(c._id),
            head: c.head,
            period: c.period,
            dueDate: c.dueDate,
            amount: c.amountPaise + d,
            revision: (c.revisionPaise ?? 0) + d,
          };
        }),
        credits: creditsFromReceipts(lines),
        asOf,
        config: chart ?? undefined,
        lateFeesSettled: lateSettledFromReceipts(lines),
      }).totals.lateFee;
    const b = run(false);
    const a = run(true);
    beforeTotal += b;
    afterTotal += a;
    if (a !== b) studentsAffected += 1;
  }
  return { beforePaise: beforeTotal, afterPaise: afterTotal, studentsAffected };
}

const group = (rows) => {
  const m = new Map();
  for (const r of rows) {
    const k = String(r.studentId);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  }
  return m;
};

/** Loads everything and works out the change; used by both Preview and Apply so they cannot differ. */
export async function loadRevisionPlan({ deps, tenantId, fy, asOf }) {
  const chart = await deps.feeStore.get(tenantId, fy);
  if (!chart)
    throw new AppError(
      "NO_FEE_STRUCTURE",
      409,
      `No fee chart exists for ${fy} yet.`,
    );
  const [students, charges] = await Promise.all([
    deps.studentStore.activeForPlan(tenantId, {}),
    deps.chargeStore.monthlyForYear(tenantId, fy),
  ]);
  const { items, skipped } = planRevision({ students, charges, chart, fy });
  const summary = summarise(items);
  const ids = [...new Set(items.map((i) => i.studentId))];
  let lateFee = { beforePaise: 0, afterPaise: 0, studentsAffected: 0 };
  if (ids.length) {
    const [receipts, rebates] = await Promise.all([
      deps.receiptStore.linesForStudents(tenantId, ids, fy),
      deps.rebateStore.activeForStudents(tenantId, ids, fy),
    ]);
    lateFee = lateFeeEffect({
      items,
      charges,
      receiptsBy: group(receipts),
      rebatesBy: group(rebates),
      chart,
      asOf,
    });
  }
  return { items, skipped, summary, lateFee };
}
