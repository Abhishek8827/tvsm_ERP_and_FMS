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
  it("before any due date nothing is due now but everything is outstanding", () => {
    const r = computeDues({ ...ledger(), asOf: "2026-06-01" });
    expect(r.totals.dueNow).toBe(0);
    expect(r.totals.outstanding).toBe(10 * (120_000 + 50_000));
    expect(r.totals.lateFee).toBe(0);
  });
  it("on the due date it is due now but not yet overdue, and has no late fee (10 day grace)", () => {
    const r = computeDues({ ...ledger(), asOf: "2026-06-10" });
    expect(r.totals.dueNow).toBe(170_000);
    expect(r.totals.overdue).toBe(0);
    expect(r.totals.lateFee).toBe(0);
    expect(
      computeDues({ ...ledger(), asOf: "2026-06-20" }).totals.lateFee,
    ).toBe(0); // last grace day
  });
  it("from the 21st, one flat Rs 100 late fee for the month, not per head", () => {
    const r = computeDues({ ...ledger(), asOf: "2026-06-21" });
    expect(r.totals.overdue).toBe(170_000);
    expect(r.totals.lateFee).toBe(10_000); // tuition + transport are both late, still Rs 100 once
  });
  it("late fee is once per overdue month: three months overdue = Rs 300", () => {
    const r = computeDues({ ...ledger(), asOf: "2026-08-30" }); // Jun, Jul, Aug all past grace
    expect(r.totals.lateFee).toBe(30_000);
    expect(r.instalments.filter((i) => i.lateFee > 0)).toHaveLength(3);
  });
  it("a fully paid month has no late fee and a partly paid month keeps it", () => {
    const l = ledger();
    const june = l.charges.filter((c) => c.period === "2026-06");
    const paidAll = june.map((c) => ({
      appliesTo: c.id,
      kind: "payment",
      amount: c.amount,
    }));
    expect(
      computeDues({ ...l, credits: paidAll, asOf: "2026-06-30" }).totals
        .lateFee,
    ).toBe(0);
    const paidTuitionOnly = [
      { appliesTo: june[0].id, kind: "payment", amount: june[0].amount },
    ];
    const partly = computeDues({
      ...l,
      credits: paidTuitionOnly,
      asOf: "2026-06-30",
    });
    expect(partly.totals.lateFee).toBe(10_000); // transport of June still unpaid
    expect(partly.totals.overdue).toBe(50_000);
  });
  it("already settled late fees are not charged again", () => {
    const r = computeDues({
      ...ledger(),
      asOf: "2026-06-30",
      lateFeesSettled: ["2026-06"],
    });
    expect(r.totals.lateFee).toBe(0);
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
  const charge = (period, dueDate, amount = 100_000, head = "tuition") => ({
    id: `${head}-${period}`,
    head,
    period,
    dueDate,
    amount,
  });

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

  it("late fee (default): one flat Rs 100 for an overdue month, none during grace", () => {
    const c = [charge("2026-06", "2026-06-10")];
    const at = (asOf) => computeDues({ charges: c, asOf }).totals.lateFee;
    expect(at("2026-06-20")).toBe(0); // last day of grace
    expect(at("2026-06-21")).toBe(10_000);
    expect(at("2026-09-30")).toBe(10_000); // not growing in per_month mode
  });

  it("late fee per day: amount for every day after grace, with an optional cap", () => {
    const c = [charge("2026-06", "2026-06-10")];
    const cfg = { lateFeeMode: "per_day", lateFeePaise: 1_000, graceDays: 5 };
    const at = (asOf, extra = {}) =>
      computeDues({ charges: c, asOf, config: { ...cfg, ...extra } }).totals
        .lateFee;
    expect(at("2026-06-15")).toBe(0);
    expect(at("2026-06-16")).toBe(1_000); // first late day
    expect(at("2026-06-25")).toBe(10_000); // ten late days
    expect(at("2026-06-25", { lateFeeCapPaise: 5_000 })).toBe(5_000);
    expect(at("2026-06-25", { lateFeeCapPaise: null })).toBe(10_000);
  });

  it("late fee cap also limits the flat monthly amount; amount 0 means no late fee at all", () => {
    const c = [charge("2026-06", "2026-06-10")];
    const calc = (config) =>
      computeDues({ charges: c, asOf: "2026-08-01", config }).totals.lateFee;
    expect(calc({ lateFeePaise: 10_000, lateFeeCapPaise: 4_000 })).toBe(4_000);
    expect(calc({ lateFeePaise: 0 })).toBe(0);
  });

  it("each overdue month is charged on its own, per day mode caps each month separately", () => {
    const c = [
      charge("2026-06", "2026-06-10"),
      charge("2026-07", "2026-07-10"),
    ];
    const r = computeDues({
      charges: c,
      asOf: "2026-07-31",
      config: {
        lateFeeMode: "per_day",
        lateFeePaise: 1_000,
        graceDays: 0,
        lateFeeCapPaise: 8_000,
      },
    });
    // June: 51 days late -> capped at 8000. July: 21 days late -> 21000 capped at 8000.
    expect(r.instalments.map((i) => i.lateFee)).toEqual([8_000, 8_000]);
  });

  it("a month already settled (late fee paid) does not charge again", () => {
    const c = [charge("2026-06", "2026-06-10")];
    const r = computeDues({
      charges: c,
      asOf: "2026-09-01",
      lateFeesSettled: ["2026-06"],
    });
    expect(r.totals.lateFee).toBe(0);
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
