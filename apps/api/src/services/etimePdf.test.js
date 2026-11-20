import { describe, expect, it } from "vitest";
import {
  countStatuses,
  parseEtimeItems,
  parseReportMonth,
} from "./etimePdf.js";

// Builds the positioned text of one e-Time page. Same geometry as the real report:
// header line, day numbers, weekday names, then rows IN / OUT / WORK / Break / OT / Status.
const COL0 = 90;
const STEP = 23;
const item = (str, x, y, w = str.length * 5) => ({ str, x, y, w });
function block(top, e, n) {
  const out = [
    item("Empcode", 45, top), item("0".repeat(0) + e.code, 100, top), item("Name", 169, top), item(e.name, 216, top),
    item("Present", 332, top), item(String(e.header?.present ?? 0), 378, top),
    item("WO", 404, top), item(String(e.header?.weekOff ?? 0), 432, top),
    item("HL", 452, top), item(String(e.header?.holiday ?? 0), 478, top),
    item("LV", 499, top), item(String(e.header?.leave ?? 0), 525, top),
    item("Absent", 548, top), item(String(e.header?.absent ?? 0), 592, top),
  ]; // prettier-ignore
  const rowY = {
    IN: top - 47,
    OUT: top - 63,
    WORK: top - 79,
    Break: top - 94,
    OT: top - 110,
    Status: top - 125,
  };
  for (const [label, y] of Object.entries(rowY))
    out.push(item(label, 50, y, 15));
  for (let d = 1; d <= n; d++) {
    const cx = COL0 + STEP * (d - 1);
    out.push(item(String(d), cx - 3, top - 16, 6));
    out.push(item("Thu", cx - 8, top - 31, 16));
    const day = e.days[d - 1] ?? {};
    // times are 25 wide and drawn centred on the column
    if (day.in !== undefined)
      out.push(
        item(day.in ?? "--:--", cx - 12, rowY.IN + (day.shift ?? 0), 25),
      );
    if (day.out !== undefined)
      out.push(item(day.out ?? "--:--", cx - 12, rowY.OUT, 25));
    out.push(item("00:00", cx - 12, rowY.WORK, 25));
    if (day.status !== undefined)
      out.push(item(day.status, cx - 4, rowY.Status, 8));
  }
  return out;
}
function page(blocks, n = 31, month = "October-2026") {
  const items = [];
  blocks.forEach((b, i) => {
    const top = 527 - i * 156;
    items.push(item("Dept. Name", 45, top + 15), item("Report Month", 666, top + 15), item(" ", 714, top + 15), item(month, 727, top + 15));
    items.push(...block(top, b, n));
  }); // prettier-ignore
  return { items };
}
const days = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));
const full = (n = 31) =>
  days(n, () => ({ in: "07:55", out: "14:30", status: "P" }));
const emp = (code, name, d, header) => ({ code, name, days: d, header });

describe("parseReportMonth", () => {
  it("reads month names", () => {
    expect(parseReportMonth("October-2026")).toBe("2026-10");
    expect(parseReportMonth("january-2027")).toBe("2027-01");
    for (const bad of ["", "Octobr-2026", "2026-10", null])
      expect(parseReportMonth(bad)).toBeNull();
  });
});

describe("parseEtimeItems", () => {
  it("reads the month, the employee and every day from a page", () => {
    const d = full();
    d[1] = { in: null, out: null, status: "A" };
    d[2] = { in: "08:09", out: "14:38", status: "P/2" };
    d[3] = { in: "07:56", out: null, status: "A" };
    const r = parseEtimeItems([
      page([emp("0004", "AARTI VERMA", d, { present: 28.5, absent: 2.5 })]),
    ]);
    expect(r.problems).toEqual([]);
    expect(r.month).toBe("2026-10");
    expect(r.employees).toHaveLength(1);
    const e = r.employees[0];
    expect(e).toMatchObject({
      empCode: "0004",
      name: "AARTI VERMA",
      header: { present: 28.5, absent: 2.5 },
    });
    expect(e.days).toHaveLength(31);
    expect(e.days[0]).toEqual({
      day: 1,
      in: "07:55",
      out: "14:30",
      status: "P",
    });
    expect(e.days[1]).toEqual({ day: 2, in: null, out: null, status: "A" });
    expect(e.days[2]).toEqual({
      day: 3,
      in: "08:09",
      out: "14:38",
      status: "P/2",
    });
    expect(e.days[3]).toEqual({ day: 4, in: "07:56", out: null, status: "A" }); // a missed punch stays visible
  });

  it("puts three employees of a page and several pages in order", () => {
    const a = emp("0001", "ONE", full());
    const b = emp("0002", "TWO", full());
    const c = emp("0003", "THREE", full());
    const r = parseEtimeItems([
      page([a, b, c]),
      page([emp("0004", "FOUR", full())]),
    ]);
    expect(r.problems).toEqual([]);
    expect(r.employees.map((e) => e.empCode)).toEqual([
      "0001",
      "0002",
      "0003",
      "0004",
    ]);
    expect(r.employees[1].name).toBe("TWO");
  });

  it("a blank cell or a slightly raised time does not move the other days", () => {
    const d = full();
    d[10] = { in: undefined, out: undefined, status: "WO" }; // nothing printed at all
    d[11] = { in: "07:58", shift: 2, out: "14:31", status: "P" }; // drawn 2 points higher
    const e = parseEtimeItems([page([emp("0001", "X", d)])]).employees[0];
    expect(e.days[10]).toEqual({ day: 11, in: null, out: null, status: "WO" });
    expect(e.days[11]).toEqual({
      day: 12,
      in: "07:58",
      out: "14:31",
      status: "P",
    });
    expect(e.days[12].in).toBe("07:55");
  });

  it("works for a 30 day and a 28 day month", () => {
    const r30 = parseEtimeItems([
      page([emp("0001", "X", full(30))], 30, "November-2026"),
    ]);
    expect(r30.problems).toEqual([]);
    expect(r30.employees[0].days).toHaveLength(30);
    const r28 = parseEtimeItems([
      page([emp("0001", "X", full(28))], 28, "February-2027"),
    ]);
    expect(r28.month).toBe("2027-02");
    expect(r28.problems).toEqual([]);
  });

  it("a month with the wrong number of day columns is a problem", () => {
    const r = parseEtimeItems([
      page([emp("0001", "X", full(30))], 30, "October-2026"),
    ]);
    expect(r.problems.join(" ")).toMatch(
      /30 day columns, expected days 1 to 31/,
    );
  });

  it("a missing status is a problem, not a guess", () => {
    const d = full();
    d[4] = { in: "07:55", out: "14:30", status: undefined };
    expect(
      parseEtimeItems([page([emp("0001", "X", d)])]).problems.join(" "),
    ).toMatch(/day 5 has no status/);
  });

  it("two pages with different months, or an unreadable month, are problems", () => {
    const r = parseEtimeItems([
      page([emp("0001", "A", full())]),
      page([emp("0002", "B", full(30))], 30, "November-2026"),
    ]);
    expect(r.problems.join(" ")).toMatch(/differs from 2026-10/);
    expect(
      parseEtimeItems([
        page([emp("0001", "A", full())], 31, "Octobr-2026"),
      ]).problems.join(" "),
    ).toMatch(/not readable/);
  });

  it("the same Empcode twice is a problem", () => {
    const r = parseEtimeItems([
      page([emp("0001", "A", full()), emp("0001", "B", full())]),
    ]);
    expect(r.problems.join(" ")).toMatch(/0001 appears more than once/);
  });

  it("a page that is not an e-Time report is a problem", () => {
    const r = parseEtimeItems([{ items: [item("Hello", 10, 10)] }]);
    expect(r.employees).toEqual([]);
    expect(r.problems.join(" ")).toMatch(/No employee was found/);
  });

  it("warns (does not block) when the printed totals differ or a status is unknown", () => {
    const d = full();
    d[0].status = "XX";
    const e = parseEtimeItems([page([emp("0001", "X", d, { present: 31 })])])
      .employees[0];
    expect(e.warnings.join(" ")).toMatch(/Header says present 31/);
    expect(e.warnings.join(" ")).toMatch(/Unknown status in the file: XX/);
  });
});

describe("countStatuses", () => {
  it("counts like e-Time: a half day is half present and half absent", () => {
    const c = countStatuses([
      { status: "P" },
      { status: "P/2" },
      { status: "A" },
      { status: "WO" },
      { status: "HL" },
      { status: "LV" },
    ]);
    expect(c).toEqual({
      present: 1.5,
      weekOff: 1,
      holiday: 1,
      leave: 1,
      absent: 1.5,
    });
  });
});
