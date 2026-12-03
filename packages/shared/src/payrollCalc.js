import {
  clockToMinutes,
  daysInMonth,
  isClockTime,
  lcDeductionDays,
} from "./payroll.js";

// Staff & Payroll, part 2: one employee's month, worked out from the e-Time IN/OUT times.
// Pure and exact: deductions are counted in HALF-DAY units (integers), money in integer paise.
// Server and screen use this same code. Rules: claude/Payroll_Rules_2026-11-12.md and the owner's
// answers of 2026-11-14 (see the notes on each rule below).

const pad = (n) => String(n).padStart(2, "0");
export const dayDate = (month, day) => `${month}-${pad(day)}`;
const isSunday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay() === 0;

/** What each day turned out to be. */
export const DAY_KIND = {
  OFF: "off", // Sunday / holiday / weekly off: paid
  FULL: "full", // worked a full day
  LC: "lc", // came late (counted as an LC)
  HALF: "half", // half day (very late, early out or a missing punch)
  ABSENT: "absent", // no punches
  LEAVE: "leave", // e-Time shows leave (approved-leave entry comes in a later phase)
};

/**
 * @param {object} p
 * @param {string} p.month "2026-10"
 * @param {{reportTime,lcGraceMinutes,halfDayLateMinutes,leaveTime}} p.timing the group's timing
 * @param {string[]} p.holidays dates that are holidays
 * @param {string[]} p.relaxationDays dates on which lateness (LC) is not counted
 * @param {string[]} p.missedPunchRelaxationDays dates on which a missing IN or OUT is forgiven
 * @param {{day,in,out,status}[]} p.days the employee's days from the e-Time PDF
 */
export function classifyDays({
  month,
  timing,
  holidays = [],
  relaxationDays = [],
  missedPunchRelaxationDays = [],
  approvedLeaveDates = [],
  days,
}) {
  const approved = new Set(approvedLeaveDates);
  const hol = new Set(holidays);
  const relax = new Set(relaxationDays);
  const missedOk = new Set(missedPunchRelaxationDays);
  const report = clockToMinutes(timing.reportTime);
  const leave = clockToMinutes(timing.leaveTime);
  const byDay = new Map(days.map((d) => [d.day, d]));
  const out = [];
  let lcCount = 0;
  for (let n = 1; n <= daysInMonth(month); n += 1) {
    const date = dayDate(month, n);
    const src = byDay.get(n) ?? { day: n, in: null, out: null, status: "" };
    const row = { day: n, date, in: src.in ?? null, out: src.out ?? null, eTime: src.status || "", kind: DAY_KIND.FULL, halfUnits: 0, lcNumber: null, note: "" }; // prettier-ignore
    const hasIn = isClockTime(src.in);
    const hasOut = isClockTime(src.out);
    if (isSunday(date) || hol.has(date) || ["WO", "HL"].includes(src.status)) {
      row.kind = DAY_KIND.OFF;
      row.note = hol.has(date) ? "Holiday" : isSunday(date) ? "Sunday" : src.status === "HL" ? "Holiday (e-Time)" : "Weekly off"; // prettier-ignore
    } else if (approved.has(date)) {
      row.kind = DAY_KIND.LEAVE;
      row.approved = true;
      row.halfUnits = 2; // paid from CL by calculateMonth where the balance allows
      row.note = "Approved leave";
    } else if (!hasIn && !hasOut) {
      if (src.status === "LV") {
        row.kind = DAY_KIND.LEAVE;
        row.halfUnits = 2;
        row.note =
          "Leave in e-Time: unpaid until the Admin records it as approved leave";
      } else {
        row.kind = DAY_KIND.ABSENT;
        row.halfUnits = 2;
        row.note = "No punch";
      }
    } else if (!hasIn || !hasOut) {
      if (missedOk.has(date)) {
        row.note = "One punch missing: forgiven (missed-punch relaxation day)";
      } else {
        row.kind = DAY_KIND.HALF;
        row.halfUnits = 1;
        row.note = `${hasIn ? "OUT" : "IN"} punch missing: Half Day`;
      }
    } else {
      const late = clockToMinutes(src.in) - report;
      const early = clockToMinutes(src.out) < leave;
      const notes = [];
      let half = false;
      if (late > timing.halfDayLateMinutes) {
        half = true;
        notes.push(
          `IN ${src.in} is more than ${timing.halfDayLateMinutes} min late: Half Day`,
        );
      } else if (late > timing.lcGraceMinutes) {
        if (relax.has(date))
          notes.push("Late, but LC not counted (relaxation day)");
        else {
          lcCount += 1;
          row.kind = DAY_KIND.LC;
          row.lcNumber = lcCount;
          notes.push(`Late coming (LC ${lcCount})`);
        }
      }
      if (early) {
        half = true;
        notes.push(`OUT ${src.out} is before ${timing.leaveTime}: Half Day`);
      }
      if (half) {
        row.kind = DAY_KIND.HALF; // for time, a day is never cut by more than half
        row.halfUnits = 1;
      }
      row.note = notes.join(". ");
    }
    out.push(row);
  }
  return out;
}

/**
 * Sandwich rule: a run of off days (Sundays/holidays) whose working day just before AND just after
 * are both full-day absences without approved leave is deducted too. The first/last day of the month have no known
 * neighbour, so a run touching the month's edge is never deducted.
 */
export function sandwichDays(rows) {
  const hit = [];
  const gone = (r) =>
    r &&
    (r.kind === DAY_KIND.ABSENT || (r.kind === DAY_KIND.LEAVE && !r.approved));
  for (let i = 0; i < rows.length; i += 1) {
    if (
      rows[i].kind !== DAY_KIND.OFF ||
      (i > 0 && rows[i - 1].kind === DAY_KIND.OFF)
    )
      continue;
    let j = i;
    while (j + 1 < rows.length && rows[j + 1].kind === DAY_KIND.OFF) j += 1;
    if (gone(rows[i - 1]) && gone(rows[j + 1]))
      for (let k = i; k <= j; k += 1) hit.push(k);
    i = j;
  }
  return hit;
}

/** Whole rupees from paise*fraction, rounded to the nearest rupee (halves go up). Exact integers. */
const roundedRupees = (grossPaise, numerator, denominator) =>
  Math.floor(
    (2 * grossPaise * numerator + 100 * denominator) / (200 * denominator),
  );

/** ESIC: 0.75% of the earned gross, rounded UP to the next rupee. */
export const esiRupees = (earnedRupees) =>
  Math.floor((earnedRupees * 75 + 9999) / 10000);

/**
 * One employee's month. `grossPaise` null = no salary line has started yet (no money is worked out).
 * @returns {{days, summary, warnings}}
 */
export function calculateMonth({
  month,
  grossPaise,
  esicApplies,
  clAvailable = 0,
  paperLateCount = 0,
  advancesPaise = 0,
  extrasPaise = 0,
  ...rest
}) {
  const days = classifyDays({ month, ...rest });
  const warnings = [];
  const sand = sandwichDays(days);
  for (const k of sand) {
    days[k].halfUnits = 2;
    days[k].sandwich = true;
    days[k].note =
      `${days[k].note}: deducted (absent before and after, sandwich rule)`;
  }
  // Approved leave uses casual leave first, in date order; the rest is unpaid.
  let clLeft = clAvailable;
  for (const r of days)
    if (r.kind === DAY_KIND.LEAVE && r.approved) {
      if (clLeft >= 1) {
        clLeft -= 1;
        r.halfUnits = 0;
        r.note = "Approved leave: paid from casual leave (CL)";
        r.paidByCl = true;
      } else r.note = "Approved leave: no CL left, so unpaid";
    }
  let lcUnits = 0;
  for (const r of days)
    if (r.lcNumber) {
      r.lcUnits = Math.round(lcDeductionDays(r.lcNumber) * 2);
      lcUnits += r.lcUnits;
    }
  const lcCount = days.filter((r) => r.lcNumber).length;
  const dayUnits = days.reduce((s, r) => s + r.halfUnits, 0);
  const paperLateUnits = paperLateCount * 2; // signed paper late: 1 extra day each
  const D = daysInMonth(month);
  const deductionUnits = Math.min(2 * D, dayUnits + lcUnits + paperLateUnits);
  const count = (k) => days.filter((r) => r.kind === k).length;
  const clUsed = days.filter((r) => r.paidByCl).length;
  const clRemaining = clAvailable - clUsed;
  const encashDays = month.endsWith("-03") ? clRemaining : 0; // unused CL is paid with March
  const summary = {
    daysInMonth: D,
    offDays: count(DAY_KIND.OFF),
    fullDays: count(DAY_KIND.FULL) + count(DAY_KIND.LC),
    halfDays: count(DAY_KIND.HALF),
    absentDays: count(DAY_KIND.ABSENT),
    leaveDays: days.filter((r) => r.kind === DAY_KIND.LEAVE && !r.approved)
      .length,
    approvedLeaveDays: days.filter((r) => r.approved).length,
    clAvailable,
    clUsed,
    clRemaining,
    paperLateDays: paperLateCount,
    sandwichDays: sand.length,
    lcCount,
    lcDeductionDays: lcUnits / 2,
    deductionDays: deductionUnits / 2,
    grossPaise: grossPaise ?? null,
    earnedPaise: null,
    esiPaise: null,
    clEncashDays: encashDays,
    clEncashPaise: null,
    advancesPaise,
    extrasPaise,
    netPaise: null,
  };
  if (grossPaise !== null && grossPaise !== undefined) {
    const earned = roundedRupees(grossPaise, 2 * D - deductionUnits, 2 * D);
    const esi = esicApplies ? esiRupees(earned) : 0;
    // Unused CL in March: paid at March gross / 31 per day.
    const encash =
      encashDays > 0 ? roundedRupees(grossPaise, encashDays, 31) : 0;
    summary.earnedPaise = earned * 100;
    summary.esiPaise = esi * 100;
    summary.clEncashPaise = encash * 100;
    summary.netPaise =
      (earned - esi + encash) * 100 - advancesPaise + extrasPaise;
    if (summary.netPaise < 0)
      warnings.push(
        "The advances are more than the pay, so the net is below zero.",
      );
  }
  return { days, summary, warnings };
}
