import { describe, expect, it } from "vitest";
import {
  buildCarry,
  closeChecks,
  dayAfterFy,
  fyEndDate,
  nextFy,
} from "./sessionClose.js";

describe("year arithmetic", () => {
  it("next year, last day, day after", () => {
    expect(nextFy("2026-27")).toBe("2027-28");
    expect(nextFy("2099-00")).toBe("2100-01");
    expect(fyEndDate("2026-27")).toBe("2027-03-31");
    expect(dayAfterFy("2026-27")).toBe("2027-04-01");
    expect(() => nextFy("26-27")).toThrow();
  });
});

describe("carry forward", () => {
  const row = (id, school, bus, status = "active") => ({
    id,
    status,
    school: { outstandingPaise: school },
    transport: { outstandingPaise: bus },
  });
  it("turns each unpaid school and bus amount into ONE old fee of the next year", () => {
    const { items, totals } = buildCarry({
      rows: [
        row("a", 500000, 120000),
        row("b", 0, 0),
        row("c", 0, 80000, "inactive"),
      ],
      toFy: "2027-28",
    });
    expect(items).toEqual([
      {
        studentId: "a",
        head: "old_fees",
        period: "opening",
        dueDate: "2027-04-01",
        amountPaise: 500000,
      },
      {
        studentId: "a",
        head: "transport_old",
        period: "opening",
        dueDate: "2027-04-01",
        amountPaise: 120000,
      },
      {
        studentId: "c",
        head: "transport_old",
        period: "opening",
        dueDate: "2027-04-01",
        amountPaise: 80000,
      },
    ]);
    expect(totals).toMatchObject({
      students: 2,
      schoolCarryPaise: 500000,
      transportCarryPaise: 200000,
      carryCharges: 3,
      byStatus: { active: 1, inactive: 1 },
    });
  });
  it("a student who paid more than billed (negative) carries nothing", () => {
    const { items } = buildCarry({
      rows: [row("a", -100, -50)],
      toFy: "2027-28",
    });
    expect(items).toEqual([]);
  });
  it("the carried total equals the sum of the items (nothing lost or invented)", () => {
    const { items, totals } = buildCarry({
      rows: Array.from({ length: 50 }, (_, i) =>
        row(`s${i}`, i * 1000, (i % 3) * 700),
      ),
      toFy: "2027-28",
    });
    expect(items.reduce((s, i) => s + i.amountPaise, 0)).toBe(
      totals.schoolCarryPaise + totals.transportCarryPaise,
    );
  });
});

describe("pre-close checklist", () => {
  const ok = {
    fy: "2026-27",
    today: "2027-03-31",
    openFys: ["2026-27"],
    backupAgeHours: 2,
    pendingCancellations: 0,
    pendingVouchers: 0,
    hasNextStructure: true,
    carryConflicts: 0,
  };
  const failing = (o) =>
    closeChecks({ ...ok, ...o })
      .filter((c) => !c.ok)
      .map((c) => c.key);
  it("all green when everything is in order", () =>
    expect(failing({})).toEqual([]));
  it("blocks before 31 March", () =>
    expect(failing({ today: "2027-03-30" })).toEqual(["date"]));
  it("blocks without a fresh backup", () => {
    expect(failing({ backupAgeHours: null })).toEqual(["backup"]);
    expect(failing({ backupAgeHours: 30 })).toEqual(["backup"]);
  });
  it("blocks on pending cancellations, vouchers, a missing next structure", () => {
    expect(failing({ pendingCancellations: 1 })).toEqual(["cancellations"]);
    expect(failing({ pendingVouchers: 2 })).toEqual(["vouchers"]);
    expect(failing({ hasNextStructure: false })).toEqual(["structure"]);
  });
  it("blocks when the next year already holds a hand-entered Old Fee for a carrying student", () => {
    expect(failing({ carryConflicts: 3 })).toEqual(["conflicts"]);
  });
  it("an older open year must be closed first", () => {
    expect(
      failing({
        fy: "2027-28",
        today: "2028-03-31",
        openFys: ["2026-27", "2027-28"],
      }),
    ).toContain("oldest");
  });
});

describe("carry forward: unused advance", () => {
  it("collects each student's unused advance by fee type; it is not dues", () => {
    const { items, advanceItems, totals } = buildCarry({
      rows: [
        {
          id: "a",
          status: "active",
          school: { outstandingPaise: 0 },
          transport: { outstandingPaise: 0 },
          unusedAdvance: [
            { head: "tuition", amount: 20000 },
            { head: "transport", amount: 5000 },
          ],
        },
        { id: "b", status: "active", unusedAdvance: [] },
      ],
      toFy: "2027-28",
    });
    expect(items).toEqual([]);
    expect(advanceItems).toEqual([
      { studentId: "a", head: "tuition", amountPaise: 20000 },
      { studentId: "a", head: "transport", amountPaise: 5000 },
    ]);
    expect(totals).toMatchObject({ advancePaise: 25000, advanceStudents: 1 });
  });
});
