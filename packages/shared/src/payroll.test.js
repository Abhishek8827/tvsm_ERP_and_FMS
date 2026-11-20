import { describe, expect, it } from "vitest";
import {
  DEFAULT_GROUP_TIMING,
  EMPLOYEE_GROUPS,
  LC_TABLE,
  daysInMonth,
  defaultTimings,
  isPayrollMonth,
  lcDeductionDays,
  normalizeEmpCode,
  previousMonth,
  timingProblems,
} from "./index.js";

describe("LC deduction (owner table)", () => {
  it("the formula matches every row of the table, to LC 30", () => {
    for (const row of LC_TABLE)
      for (let n = row.from; n <= row.to; n++)
        expect(lcDeductionDays(n), `LC ${n}`).toBe(row.days);
  });
  it("continues the same formula beyond 30", () => {
    expect(lcDeductionDays(31)).toBe(5); // ceil(30 / 3) x 0.5
    expect(lcDeductionDays(32)).toBe(5.5);
    expect(lcDeductionDays(34)).toBe(5.5);
    expect(lcDeductionDays(35)).toBe(6);
  });
  it("0 or 1 is free", () => {
    expect(lcDeductionDays(0)).toBe(0);
    expect(lcDeductionDays(1)).toBe(0);
  });
});

describe("payroll months", () => {
  it("validates, counts days and steps back", () => {
    expect(isPayrollMonth("2026-10")).toBe(true);
    for (const bad of ["2026-13", "2026-00", "26-10", "October", "", null])
      expect(isPayrollMonth(bad)).toBe(false);
    expect(daysInMonth("2026-02")).toBe(28);
    expect(daysInMonth("2028-02")).toBe(29);
    expect(daysInMonth("2026-10")).toBe(31);
    expect(previousMonth("2026-01")).toBe("2025-12");
    expect(previousMonth("2026-10")).toBe("2026-09");
  });
  it("e-Time codes compare without leading zeros", () => {
    expect(normalizeEmpCode("0001")).toBe("1");
    expect(normalizeEmpCode(" 101 ")).toBe("101");
    expect(normalizeEmpCode("0")).toBe("0");
    expect(normalizeEmpCode("00")).toBe("0");
  });
});

describe("group timings", () => {
  it("defaults cover all five groups and are valid", () => {
    const t = defaultTimings();
    expect(Object.keys(t).sort()).toEqual([...EMPLOYEE_GROUPS].sort());
    expect(EMPLOYEE_GROUPS).toEqual([
      "principal",
      "teaching",
      "admin",
      "non_teaching",
      "part_time",
    ]);
    for (const g of EMPLOYEE_GROUPS) expect(timingProblems(t[g])).toEqual({});
    expect(DEFAULT_GROUP_TIMING).toMatchObject({
      reportTime: "07:50",
      lcGraceMinutes: 10,
      halfDayLateMinutes: 50,
      leaveTime: "14:15",
    });
  });
  it("defaults are separate copies, not shared", () => {
    const t = defaultTimings();
    t.teaching.reportTime = "09:00";
    expect(t.admin.reportTime).toBe("07:50");
    expect(DEFAULT_GROUP_TIMING.reportTime).toBe("07:50");
  });
  it("flags bad times and minutes", () => {
    const ok = { ...DEFAULT_GROUP_TIMING };
    expect(
      timingProblems({ ...ok, reportTime: "7:50" }).reportTime,
    ).toBeTruthy();
    expect(
      timingProblems({ ...ok, leaveTime: "25:00" }).leaveTime,
    ).toBeTruthy();
    expect(
      timingProblems({ ...ok, leaveTime: "07:40" }).leaveTime,
    ).toBeTruthy();
    expect(
      timingProblems({ ...ok, lcGraceMinutes: -1 }).lcGraceMinutes,
    ).toBeTruthy();
    expect(
      timingProblems({ ...ok, lcGraceMinutes: 5.5 }).lcGraceMinutes,
    ).toBeTruthy();
    expect(
      timingProblems({ ...ok, halfDayLateMinutes: 5 }).halfDayLateMinutes,
    ).toBeTruthy();
    expect(timingProblems(undefined)).toMatchObject({
      reportTime: expect.any(String),
    });
  });
});
