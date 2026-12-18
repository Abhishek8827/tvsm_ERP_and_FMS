import { addDaysToDateString, istDateString } from "./financialYear.js";
import { assertPaise } from "./money.js";

/**
 * Fee rules confirmed by the school (see DECISIONS.md). These are the DEFAULTS (what TVSM uses);
 * every school can change them in Fee Settings (billingMonths, dueDay, graceDays):
 *  - Monthly instalments for 10 months, June to March, due on the 10th.
 *  - Tuition and transport are monthly. Admission and form fee are charged once (not monthly).
 *  - There is NO late fee anywhere in the system (removed by the school). Old receipts that carry a
 *    late-fee line stay readable as history, but nothing new is ever charged.
 * All money is integer paise.
 */
export const BILLING_MONTHS = [6, 7, 8, 9, 10, 11, 12, 1, 2, 3];
export const MONTHLY_HEADS = ["tuition", "transport"];
export const ONE_TIME_HEADS = ["admission", "form"];

export const DEFAULT_FEE_CONFIG = {
  billingMonths: BILLING_MONTHS,
  dueDay: 10,
  graceDays: 10,
};

/** Month numbers (1-12) in session order (April first), no repeats. Empty or missing gives the default. */
export function sessionMonths(months) {
  const list = [...new Set(months ?? [])].filter(
    (m) => Number.isInteger(m) && m >= 1 && m <= 12,
  );
  if (!list.length) return [...BILLING_MONTHS];
  const rank = (m) => (m >= 4 ? m - 4 : m + 8);
  return list.sort((a, b) => rank(a) - rank(b));
}

/** "2026-27" -> 2026 */
export function sessionStartYear(fy) {
  const m = /^(\d{4})-(\d{2})$/.exec(fy);
  if (!m) throw new Error(`Invalid session: ${fy}`);
  return Number(m[1]);
}

/** The instalments of a session (default: the 10 months June to March): [{ period: '2026-06', dueDate: '2026-06-15' }, ...] */
export function instalmentSchedule(
  fy,
  dueDay = DEFAULT_FEE_CONFIG.dueDay,
  months = BILLING_MONTHS,
) {
  const start = sessionStartYear(fy);
  return sessionMonths(months).map((month) => {
    // The session runs April to March, so January to March belong to the next calendar year.
    const year = month >= 4 ? start : start + 1;
    const mm = String(month).padStart(2, "0");
    return {
      period: `${year}-${mm}`,
      dueDate: `${year}-${mm}-${String(dueDay).padStart(2, "0")}`,
    };
  });
}

/**
 * Charges to post for a student when the session's fee plan is created.
 * `classFee` = { tuition, admission, form } and `transportMonthly` are paise.
 * Optional heads are only charged to students who chose them (transport needs a village).
 * `customFees` = [{ key, monthlyPaise, fromPeriod? }]: the school's own monthly heads, billed in every month.
 */
export function buildCharges({
  fy,
  classFee,
  transportMonthly = 0,
  customFees = [],
  chargeAdmission = false,
  config,
}) {
  const cfg = { ...DEFAULT_FEE_CONFIG, ...config };
  const schedule = instalmentSchedule(fy, cfg.dueDay, cfg.billingMonths);
  const charges = [];
  for (const { period, dueDate } of schedule) {
    if (classFee?.tuition > 0)
      charges.push({
        head: "tuition",
        period,
        dueDate,
        amount: classFee.tuition,
      });
    if (transportMonthly > 0)
      charges.push({
        head: "transport",
        period,
        dueDate,
        amount: transportMonthly,
      });
    for (const c of customFees)
      // fromPeriod: a head added mid-year bills only from its first month, never back-dated.
      if (
        c.monthlyPaise > 0 &&
        (!c.fromPeriod || period >= c.fromPeriod) &&
        (!c.months?.length || c.months.includes(period))
      )
        charges.push({
          head: c.key,
          period,
          dueDate,
          amount: c.monthlyPaise,
        });
  }
  const first = schedule[0];
  if (chargeAdmission) {
    // WHY the first due date: a one-time fee belongs to the start of the session.
    if (classFee?.admission > 0) {
      charges.push({
        head: "admission",
        period: "once",
        dueDate: first.dueDate,
        amount: classFee.admission,
      });
    }
    if (classFee?.form > 0) {
      charges.push({
        head: "form",
        period: "once",
        dueDate: first.dueDate,
        amount: classFee.form,
      });
    }
  }
  for (const c of charges) assertPaise(c.amount, `${c.head} ${c.period}`);
  return charges;
}

/** Which receipt (school or transport) a fee head belongs to. */
export function moduleOfHead(head, config) {
  if (head === "transport" || head === "transport_old") return "transport";
  const mine = (config?.customHeads ?? []).find((h) => h.key === head);
  return mine?.kind === "transport" ? "transport" : "school";
}
// Advance of a fee type also pays that module's Old Fees (the oldest dues) first.
const ADVANCE_FOR_OLD = { old_fees: "tuition", transport_old: "transport" };

/**
 * Works out what a student owes as of a given day (IST "YYYY-MM-DD").
 *
 * charges: [{ id, head, period, dueDate, amount, revision? }]   (revision: the change already inside
 *           `amount` after the Admin revised the fee mid-year; negative = the fee was reduced)
 * credits: [{ appliesTo, kind: 'payment'|'concession'|'reversal', amount }]   (amount may be negative for reversals)
 *
 * Definitions (so every screen says the same thing):
 *  - billed       everything charged
 *  - outstanding  billed - concession - paid  (the total still owed, including future months)
 *  - dueNow       unpaid part of charges whose due date has arrived
 *  - overdue      unpaid part of charges whose due date + grace days has passed
 */
export function computeDues({
  charges,
  credits = [],
  asOf,
  config,
  advances = [],
}) {
  const cfg = { ...DEFAULT_FEE_CONFIG, ...config };
  // Advance carried in from the closed year: money the family paid in advance and did not use.
  // Pools are by fee type (tuition, transport) or "any_school" / "any_transport" (money from a
  // one-time fee that was reduced). It pays the oldest unpaid fees first, Old Fees before the rest,
  // and never crosses from school to bus. Shown as "Advance adjusted", never as "Paid".
  const pools = new Map();
  for (const a of advances)
    if (a.amount > 0) pools.set(a.head, (pools.get(a.head) ?? 0) + a.amount);
  const creditByCharge = new Map();
  for (const credit of credits) {
    const row = creditByCharge.get(credit.appliesTo) ?? {
      paid: 0,
      concession: 0,
    };
    if (credit.kind === "concession") row.concession += credit.amount;
    else row.paid += credit.amount; // payments and (negative) reversals
    creditByCharge.set(credit.appliesTo, row);
  }

  // When a month's fee is REDUCED after it was paid, the extra money paid becomes an advance that is
  // taken off the student's next dues of the same head (Fee Settings: mid-year fee change).
  const advance = new Map();
  const byPeriod = new Map();
  const totals = {
    billed: 0,
    concession: 0,
    adjusted: 0,
    paid: 0,
    outstanding: 0,
    dueNow: 0,
    overdue: 0,
  };

  for (const charge of [...charges].sort((a, b) =>
    a.dueDate.localeCompare(b.dueDate),
  )) {
    const own = creditByCharge.get(charge.id) ?? { paid: 0, concession: 0 };
    const applied = { ...own };
    const room = Math.max(0, charge.amount - applied.concession);
    let carried = advance.get(charge.head) ?? 0;
    if (carried > 0 && applied.paid < room) {
      const take = Math.min(carried, room - applied.paid);
      applied.paid += take; // earlier overpayment now pays this month
      carried -= take;
    }
    if (charge.revision < 0 && applied.paid > room) {
      // paid more than the reduced fee: only the part caused by the reduction moves forward
      const move = Math.min(applied.paid - room, -charge.revision);
      applied.paid -= move;
      carried += move;
    }
    advance.set(charge.head, carried);
    // advance carried in from the closed year (Old Fees first, because they are the oldest)
    let adjusted = 0;
    const module = moduleOfHead(charge.head, config);
    for (const key of [
      charge.head,
      ADVANCE_FOR_OLD[charge.head],
      `any_${module}`,
    ]) {
      const have = key ? (pools.get(key) ?? 0) : 0;
      const room2 = Math.max(
        0,
        charge.amount - applied.concession - applied.paid - adjusted,
      );
      const take = Math.min(have, room2);
      if (take > 0) {
        adjusted += take;
        pools.set(key, have - take);
      }
    }
    applied.concession += adjusted;
    const due = Math.max(0, charge.amount - applied.concession - applied.paid);
    const isDue = charge.dueDate <= asOf;
    const isOverdue = asOf > addDaysToDateString(charge.dueDate, cfg.graceDays);

    totals.billed += charge.amount;
    totals.concession += applied.concession;
    totals.adjusted += adjusted;
    totals.paid += applied.paid;
    totals.outstanding += due;
    if (isDue) totals.dueNow += due;
    if (isOverdue) totals.overdue += due;

    const key = `${charge.dueDate}|${charge.period}`;
    const bucket = byPeriod.get(key) ?? {
      period: charge.period,
      dueDate: charge.dueDate,
      items: [],
      billed: 0,
      due: 0,
      isDue,
      isOverdue,
    };
    bucket.items.push({
      id: charge.id,
      head: charge.head,
      amount: charge.amount,
      paid: applied.paid,
      concession: applied.concession,
      adjusted,
      due,
    });
    bucket.billed += charge.amount;
    bucket.due += due;
    byPeriod.set(key, bucket);
  }

  const instalments = [...byPeriod.values()];

  // Extra money left on a one-time fee (admission, form) that was reduced: it goes to the student's
  // other unpaid fees of the same module at once, oldest first. What is still left is unused.
  for (const [head, left] of advance) {
    if (left <= 0 || MONTHLY_HEADS.includes(head)) continue;
    const key = `any_${moduleOfHead(head, config)}`;
    pools.set(key, (pools.get(key) ?? 0) + left);
    advance.set(head, 0);
  }
  for (const key of ["any_school", "any_transport"]) {
    let left = pools.get(key) ?? 0;
    for (const inst of instalments) {
      for (const it of inst.items) {
        if (left <= 0) break;
        if (it.due <= 0 || moduleOfHead(it.head, config) !== key.slice(4))
          continue;
        const take = Math.min(left, it.due);
        it.due -= take;
        it.concession += take;
        it.adjusted += take;
        inst.due -= take;
        totals.concession += take;
        totals.adjusted += take;
        totals.outstanding -= take;
        if (inst.isDue) totals.dueNow -= take;
        if (inst.isOverdue) totals.overdue -= take;
        left -= take;
      }
    }
    pools.set(key, left);
  }
  // Unused at the end: carried to the next year by the year close.
  const unusedAdvance = [];
  const leftover = new Map(pools);
  for (const head of MONTHLY_HEADS)
    leftover.set(head, (leftover.get(head) ?? 0) + (advance.get(head) ?? 0));
  for (const [head, amount] of leftover)
    if (amount > 0) unusedAdvance.push({ head, amount });
  return { asOf, instalments, totals, unusedAdvance };
}

export function todayIst(now = new Date()) {
  return istDateString(now);
}
