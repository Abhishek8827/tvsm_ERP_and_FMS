import { EMPLOYEE_GROUPS } from "./employees.js";

// Staff & Payroll: month format, group timings and the LC (late coming) rule.

/** Payroll month, e.g. "2026-10". */
export const isPayrollMonth = (v) =>
  /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v ?? ""));
export const daysInMonth = (month) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};
export const previousMonth = (month) => {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};
export const dateInMonth = (date, month) =>
  /^\d{4}-\d{2}-\d{2}$/.test(date) && date.startsWith(`${month}-`);

export const isClockTime = (v) =>
  /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v ?? ""));
export const clockToMinutes = (v) => {
  const [h, m] = String(v).split(":").map(Number);
  return h * 60 + m;
};

/**
 * One group's timing for a month (owner's policy, changes by month and by group):
 *  - reportTime: the time staff must report by.
 *  - lcGraceMinutes: punching in after reportTime + this many minutes is a late coming (LC).
 *  - halfDayLateMinutes: punching in later than reportTime + this many minutes is a Half Day.
 *  - leaveTime: leaving before this time is a Half Day.
 * Until the owner changes them: 07:50, 10 min grace, 50 min, 14:15 for every group.
 */
export const DEFAULT_GROUP_TIMING = Object.freeze({
  reportTime: "07:50",
  lcGraceMinutes: 10,
  halfDayLateMinutes: 50,
  leaveTime: "14:15",
});
export const defaultTimings = () =>
  Object.fromEntries(
    EMPLOYEE_GROUPS.map((g) => [g, { ...DEFAULT_GROUP_TIMING }]),
  );

/** Problems with one group's timing, as { field: message }. Empty = fine. */
export function timingProblems(t) {
  const e = {};
  if (!isClockTime(t?.reportTime)) e.reportTime = "Use a time like 07:50";
  if (!isClockTime(t?.leaveTime)) e.leaveTime = "Use a time like 14:15";
  for (const k of ["lcGraceMinutes", "halfDayLateMinutes"])
    if (!Number.isInteger(t?.[k]) || t[k] < 0 || t[k] > 240)
      e[k] = "Whole minutes, 0 to 240";
  if (
    !e.reportTime &&
    !e.leaveTime &&
    clockToMinutes(t.leaveTime) <= clockToMinutes(t.reportTime)
  )
    e.leaveTime = "Leaving time must be after reporting time";
  if (
    !e.lcGraceMinutes &&
    !e.halfDayLateMinutes &&
    t.halfDayLateMinutes < t.lcGraceMinutes
  )
    e.halfDayLateMinutes = "Half-day limit cannot be less than the LC grace";
  return e;
}

/**
 * Deduction (in days) for the n-th late coming of a month. The 1st is free; from the 2nd on,
 * every 3 events step up by half a day: D(n) = ceil((n - 1) / 3) x 0.5. Same formula past 30.
 * (Sundays are not counted as LC days; the caller skips them.)
 */
export const lcDeductionDays = (n) =>
  n <= 1 ? 0 : Math.ceil((n - 1) / 3) * 0.5;
export const LC_TABLE = [
  { from: 1, to: 1, days: 0 },
  { from: 2, to: 4, days: 0.5 },
  { from: 5, to: 7, days: 1 },
  { from: 8, to: 10, days: 1.5 },
  { from: 11, to: 13, days: 2 },
  { from: 14, to: 16, days: 2.5 },
  { from: 17, to: 19, days: 3 },
  { from: 20, to: 22, days: 3.5 },
  { from: 23, to: 25, days: 4 },
  { from: 26, to: 28, days: 4.5 },
  { from: 29, to: 30, days: 5 },
];

/** e-Time codes come as "0001" in the PDF: compare without leading zeros. */
export const normalizeEmpCode = (v) =>
  String(v ?? "")
    .trim()
    .replace(/^0+(?=\d)/, "");
