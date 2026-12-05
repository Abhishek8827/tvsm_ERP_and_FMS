import { describe, expect, it } from "vitest";
import { DEFAULT_GROUP_TIMING, daysInMonth } from "./payroll.js";
import {
  DAY_KIND,
  calculateMonth,
  classifyDays,
  esiRupees,
  sandwichDays,
} from "./payrollCalc.js";

const timing = { ...DEFAULT_GROUP_TIMING }; // 07:50, grace 10, half 50, leave 14:15
const M = "2026-10"; // 1 Oct 2026 is a Thursday; Sundays: 4, 11, 18, 25
const ok = (day, i = "07:45", o = "14:30") => ({
  day,
  in: i,
  out: o,
  status: "P",
});
/** Every day of the month present and on time, unless replaced. */
const month = (over = {}, m = M) => {
  const days = [];
  for (let d = 1; d <= daysInMonth(m); d += 1) days.push(over[d] ?? ok(d));
  return days;
};
const calc = (over = {}, extra = {}) =>
  calculateMonth({
    month: M,
    timing,
    days: month(over),
    grossPaise: 3000000,
    esicApplies: false,
    ...extra,
  });
const kindOf = (r, d) => r.days[d - 1].kind;

describe("one normal month", () => {
  it("full pay when nobody is late and nothing is missing", () => {
    const r = calc();
    expect(r.summary).toMatchObject({ deductionDays: 0, absentDays: 0, lcCount: 0, earnedPaise: 3000000, netPaise: 3000000 }); // prettier-ignore
    expect(r.summary.offDays).toBe(4); // the 4 Sundays
  });
  it("Sundays are paid even if there are no punches", () => {
    expect(
      calc({ 4: { day: 4, in: null, out: null, status: "WO" } }).summary
        .deductionDays,
    ).toBe(0);
  });
});

describe("late coming (LC)", () => {
  const late = (d, t = "08:05") => ({
    day: d,
    in: t,
    out: "14:30",
    status: "P",
  });
  it("IN up to 08:00 is on time; 08:01 is LC", () => {
    expect(kindOf(calc({ 1: late(1, "08:00") }), 1)).toBe(DAY_KIND.FULL);
    expect(kindOf(calc({ 1: late(1, "08:01") }), 1)).toBe(DAY_KIND.LC);
  });
  it("the 1st LC is free; the 2nd costs half a day", () => {
    expect(calc({ 1: late(1) }).summary.deductionDays).toBe(0);
    expect(calc({ 1: late(1), 2: late(2) }).summary.deductionDays).toBe(0.5);
  });
  it("follows the owner's table: LC 5 costs a full day on its own", () => {
    const over = {};
    for (const d of [1, 2, 3, 5, 6]) over[d] = late(d); // 5 LCs
    // LC2..4 = 0.5 each = 1.5, LC5 = 1 => 2.5
    expect(calc(over).summary.lcDeductionDays).toBe(2.5);
  });
  it("LC is not counted on a relaxation day", () => {
    const r = calc(
      { 1: late(1), 2: late(2) },
      { relaxationDays: ["2026-10-02"] },
    );
    expect(r.summary.lcCount).toBe(1);
    expect(r.summary.deductionDays).toBe(0);
  });
  it("later than 50 minutes is a Half Day and is not also an LC", () => {
    const r = calc({ 1: late(1, "08:41") });
    expect(kindOf(r, 1)).toBe(DAY_KIND.HALF);
    expect(r.summary).toMatchObject({ lcCount: 0, deductionDays: 0.5 });
    expect(kindOf(calc({ 1: late(1, "08:40") }), 1)).toBe(DAY_KIND.LC);
  });
  it("Sunday punches never count as LC", () => {
    const r = calc({ 4: late(4, "09:30") });
    expect(r.summary.lcCount).toBe(0);
    expect(kindOf(r, 4)).toBe(DAY_KIND.OFF);
  });
  it("a month cannot reach 31 LCs once Sundays are off, so the table's end (30) is never passed", () => {
    const over = {};
    for (let d = 1; d <= 31; d += 1) over[d] = late(d);
    expect(calc(over).summary.lcCount).toBe(27);
  });
});

describe("early leaving and missing punches", () => {
  it("OUT before 14:15 is a Half Day, at or after 14:15 is full", () => {
    expect(kindOf(calc({ 1: ok(1, "07:45", "14:14") }), 1)).toBe(DAY_KIND.HALF);
    expect(kindOf(calc({ 1: ok(1, "07:45", "10:30") }), 1)).toBe(DAY_KIND.HALF);
    expect(kindOf(calc({ 1: ok(1, "07:45", "14:15") }), 1)).toBe(DAY_KIND.FULL);
  });
  it("a late LC plus an early out is one half day plus the LC", () => {
    const r = calc({ 1: ok(1, "08:05", "13:00"), 2: ok(2, "08:05") });
    expect(r.summary.halfDays).toBe(1);
    expect(r.summary.lcCount).toBe(2);
    expect(r.summary.deductionDays).toBe(0.5 + 0.5); // half day + LC 2
  });
  it("a missing IN or OUT is a Half Day, unless the date is a missed-punch relaxation day", () => {
    const miss = { 1: { day: 1, in: "07:45", out: null, status: "P" } };
    expect(calc(miss).summary.deductionDays).toBe(0.5);
    const r = calc(miss, { missedPunchRelaxationDays: ["2026-10-01"] });
    expect(r.summary.deductionDays).toBe(0);
    expect(r.days[0].note).toMatch(/forgiven/);
  });
  it("no punches on a working day is a full-day absence", () => {
    const r = calc({ 1: { day: 1, in: null, out: null, status: "A" } });
    expect(r.summary).toMatchObject({ absentDays: 1, deductionDays: 1 });
  });
  it("leave in e-Time is unpaid for now and says so", () => {
    const r = calc({ 1: { day: 1, in: null, out: null, status: "LV" } });
    expect(r.summary).toMatchObject({ leaveDays: 1, deductionDays: 1 });
    expect(r.days[0].note).toMatch(/approved leave/);
  });
  it("holidays are paid, from the settings or from e-Time", () => {
    const r = calc(
      { 2: { day: 2, in: null, out: null, status: "A" } },
      { holidays: ["2026-10-02"] },
    );
    expect(r.summary.deductionDays).toBe(0);
    expect(kindOf(r, 2)).toBe(DAY_KIND.OFF);
    expect(
      kindOf(calc({ 2: { day: 2, in: null, out: null, status: "HL" } }), 2),
    ).toBe(DAY_KIND.OFF);
  });
  it("a day missing from the PDF counts as no punch", () => {
    const days = month().filter((d) => d.day !== 1);
    const r = calculateMonth({ month: M, timing, days, grossPaise: 3000000 });
    expect(kindOf(r, 1)).toBe(DAY_KIND.ABSENT);
  });
});

describe("sandwich rule", () => {
  const gone = (d) => ({ day: d, in: null, out: null, status: "A" });
  it("absent on Saturday and Monday also loses the Sunday between", () => {
    const r = calc({ 3: gone(3), 5: gone(5) });
    expect(r.days[3].sandwich).toBe(true);
    expect(r.summary).toMatchObject({
      sandwichDays: 1,
      absentDays: 2,
      deductionDays: 3,
    });
  });
  it("one side only does not trigger it", () => {
    expect(calc({ 3: gone(3) }).summary.sandwichDays).toBe(0);
    expect(calc({ 5: gone(5) }).summary.sandwichDays).toBe(0);
  });
  it("a holiday joined to a Sunday is one run", () => {
    // Sat 10 and Mon 12 absent; Sun 11 plus a holiday on Mon would change the run; use Fri 9 holiday
    const r = calc({ 8: gone(8), 12: gone(12) }, { holidays: ["2026-10-09"] });
    // 9 is a holiday but 10 (Sat) is a working day, so the Sunday run (11) sits between 10 and 12
    expect(r.summary.sandwichDays).toBe(0);
    const s = calc(
      { 10: gone(10), 12: gone(12) },
      { holidays: ["2026-10-09"] },
    );
    expect(s.summary.sandwichDays).toBe(1);
  });
  it("half days do not trigger it, and month edges are never deducted", () => {
    const rows = classifyDays({
      month: M,
      timing,
      days: month({ 3: gone(3), 5: ok(5, "07:45", "12:00") }),
    });
    expect(sandwichDays(rows)).toEqual([]);
    const edge = calc({ 31: gone(31) });
    expect(edge.summary.sandwichDays).toBe(0);
  });
});

describe("money", () => {
  it("per day is gross divided by the days in that month (31-day October)", () => {
    // 1 absent day: 3,000,000 paise (30,000 rupees) * 30/31 = 29,032.26 -> 29,032
    expect(
      calc({ 1: { day: 1, in: null, out: null, status: "A" } }).summary
        .earnedPaise,
    ).toBe(2903200);
  });
  it("a half day takes half a day's pay", () => {
    expect(calc({ 1: ok(1, "07:45", "12:00") }).summary.earnedPaise).toBe(
      2951600,
    ); // 30000 - 483.87 -> 29516
  });
  it("28-day February uses 28", () => {
    const days = month({}, "2026-02");
    days[1] = { day: 2, in: null, out: null, status: "A" }; // 1 Feb 2026 is a Sunday
    const r = calculateMonth({
      month: "2026-02",
      timing,
      days,
      grossPaise: 2800000,
    });
    expect(r.summary.earnedPaise).toBe(2700000); // 28000 * 27/28
  });
  it("ESIC is 0.75% of the earned gross, rounded UP, only when it applies", () => {
    expect(calc({}, { esicApplies: true }).summary).toMatchObject({
      earnedPaise: 3000000,
      esiPaise: 22500,
      netPaise: 2977500,
    }); // 225 exactly
    expect(calc({}, { esicApplies: false }).summary.esiPaise).toBe(0);
    expect(esiRupees(10000)).toBe(75);
    expect(esiRupees(10001)).toBe(76); // 75.0075 rounds up
    expect(esiRupees(0)).toBe(0);
  });
  it("the pay never goes below zero", () => {
    const over = {};
    for (let d = 1; d <= 31; d += 1)
      over[d] = { day: d, in: null, out: null, status: "A" };
    const r = calc(over);
    expect(r.summary.earnedPaise).toBe(0);
    expect(r.summary.netPaise).toBe(0);
  });
  it("with no salary line yet, no money is worked out but the days still are", () => {
    const r = calc(
      { 1: { day: 1, in: null, out: null, status: "A" } },
      { grossPaise: null },
    );
    expect(r.summary.netPaise).toBeNull();
    expect(r.summary.absentDays).toBe(1);
  });
  it("rounds to the nearest rupee, halves up", () => {
    // gross 100.50 rupees: no deduction -> 100.5 -> 101
    const r = calculateMonth({
      month: M,
      timing,
      days: month(),
      grossPaise: 10050,
    });
    expect(r.summary.earnedPaise).toBe(10100);
  });
});

describe("approved leave, casual leave (CL), paper, advances and extras", () => {
  const leave = (...ds) => ({
    approvedLeaveDates: ds.map((d) => `2026-10-${String(d).padStart(2, "0")}`),
  });
  const gone = (d) => ({ day: d, in: null, out: null, status: "A" });
  it("approved leave is paid from CL while the balance lasts", () => {
    const r = calc({ 1: gone(1) }, { ...leave(1), clAvailable: 1 });
    expect(r.summary).toMatchObject({ approvedLeaveDays: 1, clUsed: 1, clRemaining: 0, deductionDays: 0, earnedPaise: 3000000 }); // prettier-ignore
    expect(r.days[0].note).toMatch(/paid from casual leave/);
  });
  it("leave beyond the CL balance is unpaid, in date order", () => {
    const r = calc(
      { 1: gone(1), 2: gone(2), 3: gone(3) },
      { ...leave(1, 2, 3), clAvailable: 1 },
    );
    expect(r.summary).toMatchObject({ clUsed: 1, deductionDays: 2 });
    expect(r.days[0].halfUnits).toBe(0);
    expect(r.days[1].note).toMatch(/no CL left/);
  });
  it("approved leave wins over punches, and over e-Time Absent", () => {
    expect(kindOf(calc({}, { ...leave(1), clAvailable: 0 }), 1)).toBe(
      DAY_KIND.LEAVE,
    );
  });
  it("leave on a Sunday or holiday changes nothing", () => {
    const r = calc({}, { ...leave(4), clAvailable: 1 });
    expect(r.summary.clUsed).toBe(0);
    expect(kindOf(r, 4)).toBe(DAY_KIND.OFF);
  });
  it("approved leave does not trigger the sandwich rule, unapproved absence still does", () => {
    const sat = 3,
      mon = 5;
    expect(calc({ [sat]: gone(sat), [mon]: gone(mon) }, { ...leave(sat, mon), clAvailable: 0 }).summary.sandwichDays).toBe(0); // prettier-ignore
    expect(
      calc({ [sat]: gone(sat), [mon]: gone(mon) }).summary.sandwichDays,
    ).toBe(1);
  });
  it("a signed paper that came late cuts 1 extra day for each such leave", () => {
    const r = calc({}, { ...leave(1), clAvailable: 1, paperLateCount: 1 });
    expect(r.summary).toMatchObject({ paperLateDays: 1, deductionDays: 1 });
  });
  it("advances come off and extras go on, and ESIC is only on the earned gross", () => {
    const r = calc(
      {},
      { esicApplies: true, advancesPaise: 100000, extrasPaise: 50000 },
    );
    expect(r.summary).toMatchObject({
      esiPaise: 22500,
      netPaise: 3000000 - 22500 - 100000 + 50000,
    });
  });
  it("a net below zero is shown with a warning", () => {
    const r = calc({}, { advancesPaise: 4000000 });
    expect(r.summary.netPaise).toBe(-1000000);
    expect(r.warnings.join()).toMatch(/below zero/);
  });
  it("unused CL is paid with March at March gross / 31 per day", () => {
    const days = month({}, "2027-03");
    const r = calculateMonth({
      month: "2027-03",
      timing,
      days,
      grossPaise: 3100000,
      esicApplies: false,
      clAvailable: 3,
    });
    expect(r.summary).toMatchObject({ clRemaining: 3, clEncashDays: 3, clEncashPaise: 300000, netPaise: 3100000 + 300000 }); // prettier-ignore
  });
  it("no CL payout in other months", () => {
    expect(calc({}, { clAvailable: 3 }).summary.clEncashDays).toBe(0);
  });
});
