import { describe, expect, it } from "vitest";
import { normalizeClass } from "./classes.js";
import { addDaysToDateString } from "./financialYear.js";
import {
  buildCharges,
  computeDues,
  instalmentSchedule,
  sessionMonths,
} from "./fees.js";
import { fyMonths } from "./transport.js";

const classFee4 = { tuition: 120_000, admission: 200_000, form: 10_000 }; // class 4th: 1200, 2000, 100

describe("instalment schedule", () => {
  it("has 10 months, June to March, due on the 10th, and Jan-Mar fall in the next year", () => {
    const s = instalmentSchedule("2026-27");
    expect(s).toHaveLength(10);
    expect(s[0]).toEqual({ period: "2026-06", dueDate: "2026-06-10" });
    expect(s[6]).toEqual({ period: "2026-12", dueDate: "2026-12-10" });
    expect(s[7]).toEqual({ period: "2027-01", dueDate: "2027-01-10" });
    expect(s[9]).toEqual({ period: "2027-03", dueDate: "2027-03-10" });
  });
});

describe("buildCharges", () => {
  it("yearly tuition is monthly x 10 as on the school chart", () => {
    const charges = buildCharges({ fy: "2026-27", classFee: classFee4 });
    const tuition = charges.filter((c) => c.head === "tuition");
    expect(tuition).toHaveLength(10);
    expect(tuition.reduce((s, c) => s + c.amount, 0)).toBe(1_200_000); // Rs 12,000
    expect(charges.some((c) => c.head === "transport")).toBe(false); // optional: only if chosen
    expect(charges.some((c) => c.head === "admission")).toBe(false);
  });
  it("adds transport only with a village amount, and admission + form exactly once", () => {
    const charges = buildCharges({
      fy: "2026-27",
      classFee: classFee4,
      transportMonthly: 100_000,
      chargeAdmission: true,
    });
    expect(charges.filter((c) => c.head === "transport")).toHaveLength(10);
    expect(charges.filter((c) => c.head === "admission")).toHaveLength(1);
    expect(charges.filter((c) => c.head === "form")).toHaveLength(1);
    expect(charges.find((c) => c.head === "admission").dueDate).toBe(
      "2026-06-10",
    );
  });
  it("rejects non-integer money", () => {
    expect(() =>
      buildCharges({ fy: "2026-27", classFee: { tuition: 100.5 } }),
    ).toThrow();
  });
});

function ledger(extra = {}) {
  const charges = buildCharges({
    fy: "2026-27",
    classFee: classFee4,
    transportMonthly: 50_000,
  }).map((c, i) => ({ ...c, id: `c${i}` }));
  return { charges, ...extra };
}

describe("computeDues", () => {
  it("there is no late fee: an overdue month only counts as overdue", () => {
    const r = computeDues({ ...ledger(), asOf: "2026-09-30" });
    expect(r.totals).not.toHaveProperty("lateFee");
    expect(r.instalments.every((i) => !("lateFee" in i))).toBe(true);
    expect(r.totals.overdue).toBeGreaterThan(0);
    expect(r.totals.dueNow).toBeGreaterThan(0);
  });
  it("before any due date nothing is due now but everything is outstanding", () => {
    const r = computeDues({ ...ledger(), asOf: "2026-06-01" });
    expect(r.totals.dueNow).toBe(0);
    expect(r.totals.outstanding).toBe(10 * (120_000 + 50_000));
  });
  it("outstanding = billed - concession - paid, and a reversal puts the amount back", () => {
    const l = ledger();
    const c0 = l.charges[0];
    const credits = [
      { appliesTo: c0.id, kind: "concession", amount: 20_000 },
      { appliesTo: c0.id, kind: "payment", amount: 100_000 },
    ];
    const r = computeDues({ ...l, credits, asOf: "2026-06-01" });
    expect(r.totals.billed - r.totals.concession - r.totals.paid).toBe(
      r.totals.outstanding,
    );
    expect(r.totals.outstanding).toBe(10 * 170_000 - 120_000);
    const reversed = computeDues({
      ...l,
      credits: [
        ...credits,
        { appliesTo: c0.id, kind: "reversal", amount: -100_000 },
      ],
      asOf: "2026-06-01",
    });
    expect(reversed.totals.outstanding).toBe(10 * 170_000 - 20_000);
  });
  it("never reports a negative due for an over-credited charge", () => {
    const l = ledger();
    const r = computeDues({
      ...l,
      credits: [
        { appliesTo: l.charges[0].id, kind: "payment", amount: 999_999 },
      ],
      asOf: "2026-06-01",
    });
    expect(r.instalments[0].items[0].due).toBe(0);
  });
});

describe("helpers", () => {
  it("adds days across month and year ends", () => {
    expect(addDaysToDateString("2026-12-25", 10)).toBe("2027-01-04");
    expect(addDaysToDateString("2027-02-20", 10)).toBe("2027-03-02");
  });
  it("recognises the class names used in the Excel sheet", () => {
    expect(normalizeClass("1st")).toBe("1");
    expect(normalizeClass("5TH")).toBe("5");
    expect(normalizeClass("Class 9")).toBe("9");
    expect(normalizeClass("play group")).toBe("PG");
    expect(normalizeClass("Nursery")).toBe("NURSERY");
    expect(normalizeClass("13th")).toBeNull();
    expect(normalizeClass("")).toBeNull();
  });
});

describe("Fee Settings: school-specific rules (defaults must equal TVSM's old rules)", () => {
  it("with no settings the schedule is the old 10 months, June to March, due on the 10th", () => {
    const s = instalmentSchedule("2026-27");
    expect(s.map((x) => x.period)).toEqual([
      "2026-06",
      "2026-07",
      "2026-08",
      "2026-09",
      "2026-10",
      "2026-11",
      "2026-12",
      "2027-01",
      "2027-02",
      "2027-03",
    ]);
    expect(s.every((x) => x.dueDate.endsWith("-10"))).toBe(true);
    expect(sessionMonths()).toEqual([6, 7, 8, 9, 10, 11, 12, 1, 2, 3]);
  });

  it("a school can pick other months (April to March, 12 months) and they stay in session order", () => {
    const all = instalmentSchedule(
      "2026-27",
      5,
      [3, 1, 12, 4, 5, 6, 7, 8, 9, 10, 11, 2],
    );
    expect(all).toHaveLength(12);
    expect(all[0]).toEqual({ period: "2026-04", dueDate: "2026-04-05" });
    expect(all[11]).toEqual({ period: "2027-03", dueDate: "2027-03-05" });
    expect(fyMonths("2026-27", [4, 5, 6])).toEqual([
      "2026-04",
      "2026-05",
      "2026-06",
    ]);
  });

  it("buildCharges follows the school's months and posts nothing for other months", () => {
    const charges = buildCharges({
      fy: "2026-27",
      classFee: { tuition: 100_000 },
      config: { billingMonths: [7, 8, 9] },
    });
    expect(charges.map((c) => c.period)).toEqual([
      "2026-07",
      "2026-08",
      "2026-09",
    ]);
  });
});

describe("mid-year fee change: reduced fee after payment", () => {
  const base = (id, period, dueDate, amount, extra = {}) => ({
    id,
    head: "tuition",
    period,
    dueDate,
    amount,
    ...extra,
  });
  const paid = (appliesTo, amount) => ({ appliesTo, kind: "payment", amount });

  it("nothing changes for charges that were never revised", () => {
    const charges = [
      base("a", "2026-06", "2026-06-10", 100_000),
      base("b", "2026-07", "2026-07-10", 100_000),
    ];
    const credits = [paid("a", 100_000)];
    const r = computeDues({ charges, credits, asOf: "2026-07-05" });
    expect(r.totals).toMatchObject({
      billed: 200_000,
      paid: 100_000,
      outstanding: 100_000,
    });
  });

  it("June was paid at 1000, the fee is cut to 800: Rs 200 moves to July's due", () => {
    const charges = [
      base("a", "2026-06", "2026-06-10", 80_000, { revision: -20_000 }),
      base("b", "2026-07", "2026-07-10", 80_000),
    ];
    const r = computeDues({
      charges,
      credits: [paid("a", 100_000)],
      asOf: "2026-07-05",
    });
    expect(r.instalments.map((i) => i.due)).toEqual([0, 60_000]);
    // money is conserved: everything the parent paid is still counted as paid
    expect(r.totals.paid).toBe(100_000);
    expect(r.totals.billed - r.totals.paid - r.totals.concession).toBe(
      r.totals.outstanding,
    );
  });

  it("an unpaid month simply owes the reduced amount, nothing moves", () => {
    const charges = [
      base("a", "2026-06", "2026-06-10", 80_000, { revision: -20_000 }),
    ];
    const r = computeDues({ charges, credits: [], asOf: "2026-06-05" });
    expect(r.totals.outstanding).toBe(80_000);
  });

  it("the advance can cover several later months, and never goes to another head", () => {
    const charges = [
      base("a", "2026-06", "2026-06-10", 50_000, { revision: -50_000 }),
      base("b", "2026-07", "2026-07-10", 30_000),
      base("c", "2026-08", "2026-08-10", 30_000),
      {
        id: "t",
        head: "transport",
        period: "2026-07",
        dueDate: "2026-07-10",
        amount: 20_000,
      },
    ];
    const r = computeDues({
      charges,
      credits: [paid("a", 100_000)],
      asOf: "2026-08-20",
    });
    const due = (period, head) =>
      r.instalments
        .find((i) => i.period === period)
        .items.find((x) => x.head === head).due;
    expect(due("2026-07", "tuition")).toBe(0);
    expect(due("2026-08", "tuition")).toBe(10_000); // the Rs 500 advance: 300 pays July, 200 pays August
    expect(due("2026-07", "transport")).toBe(20_000);
  });

  it("only the part caused by the reduction moves forward, not an ordinary overpayment", () => {
    const charges = [
      base("a", "2026-06", "2026-06-10", 80_000, { revision: -5_000 }),
      base("b", "2026-07", "2026-07-10", 80_000),
    ];
    const r = computeDues({
      charges,
      credits: [paid("a", 100_000)],
      asOf: "2026-07-05",
    });
    // 20_000 over the new fee, but only 5_000 is due to the reduction
    expect(r.instalments[1].due).toBe(75_000);
  });
});

describe("custom head months", () => {
  const base = {
    fy: "2026-27",
    classFee: { tuition: 0, admission: 0, form: 0 },
  };
  const heads = (fee) =>
    buildCharges({ ...base, customFees: [fee] }).map((c) => c.period);
  it("bills only the ticked months, from the start month", () => {
    expect(
      heads({
        key: "x_a",
        monthlyPaise: 100,
        fromPeriod: "2026-08",
        months: ["2026-06", "2026-09", "2026-12"],
      }),
    ).toEqual(["2026-09", "2026-12"]);
  });
  it("no months listed means every month", () => {
    expect(heads({ key: "x_a", monthlyPaise: 100 })).toHaveLength(10);
  });
});

describe("advance carried in from the closed year", () => {
  const ch = (id, head, period, dueDate, amount, extra = {}) => ({
    id,
    head,
    period,
    dueDate,
    amount,
    ...extra,
  });
  const old = ch("o", "old_fees", "opening", "2026-04-01", 30_000);
  const t1 = ch("t1", "tuition", "2026-06", "2026-06-10", 100_000);
  const t2 = ch("t2", "tuition", "2026-07", "2026-07-10", 100_000);
  const bus = ch("b1", "transport", "2026-06", "2026-06-10", 50_000);

  it("pays Old Fees first, then the oldest tuition; shown as adjusted, never as paid", () => {
    const r = computeDues({
      charges: [old, t1, t2],
      asOf: "2026-06-20",
      advances: [{ head: "tuition", amount: 80_000 }],
    });
    const items = r.instalments.flatMap((i) => i.items);
    expect(items.map((x) => [x.head, x.adjusted, x.due])).toEqual([
      ["old_fees", 30_000, 0],
      ["tuition", 50_000, 50_000],
      ["tuition", 0, 100_000],
    ]);
    expect(r.totals.adjusted).toBe(80_000);
    expect(r.totals.paid).toBe(0);
    expect(r.totals.outstanding).toBe(150_000);
    expect(r.unusedAdvance).toEqual([]);
  });

  it("school advance never pays bus fees, and bus advance never pays school fees", () => {
    const r = computeDues({
      charges: [t1, bus],
      asOf: "2026-06-20",
      advances: [
        { head: "tuition", amount: 500_000 },
        { head: "transport", amount: 20_000 },
      ],
    });
    const byHead = Object.fromEntries(
      r.instalments.flatMap((i) => i.items).map((x) => [x.head, x]),
    );
    expect(byHead.tuition.due).toBe(0);
    expect(byHead.transport.adjusted).toBe(20_000);
    expect(byHead.transport.due).toBe(30_000);
    expect(r.unusedAdvance).toEqual([{ head: "tuition", amount: 400_000 }]);
  });

  it("a reduction in the last month leaves an advance that is carried on", () => {
    const last = ch("m", "tuition", "2027-03", "2027-03-10", 80_000, {
      revision: -20_000,
    });
    const r = computeDues({
      charges: [last],
      credits: [{ appliesTo: "m", kind: "payment", amount: 100_000 }],
      asOf: "2027-03-31",
    });
    expect(r.unusedAdvance).toEqual([{ head: "tuition", amount: 20_000 }]);
  });

  it("extra from a reduced admission fee lowers the other school dues at once", () => {
    const adm = ch("a", "admission", "once", "2026-06-10", 150_000, {
      revision: -50_000,
    });
    const r = computeDues({
      charges: [adm, t1],
      credits: [{ appliesTo: "a", kind: "payment", amount: 200_000 }],
      asOf: "2026-06-20",
    });
    const tuition = r.instalments
      .flatMap((i) => i.items)
      .find((x) => x.head === "tuition");
    expect(tuition.adjusted).toBe(50_000);
    expect(tuition.due).toBe(50_000);
    expect(r.unusedAdvance).toEqual([]);
  });

  it("with nothing carried in, nothing changes", () => {
    const r = computeDues({ charges: [t1], asOf: "2026-06-20" });
    expect(r.totals.adjusted).toBe(0);
    expect(r.unusedAdvance).toEqual([]);
  });
});
