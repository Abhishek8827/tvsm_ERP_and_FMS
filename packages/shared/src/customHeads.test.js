import { describe, expect, it } from "vitest";
import { ReceiptRuleError, moduleDues, planReceipt } from "./collect.js";
import {
  builtinHeadLabel,
  customAmountForClass,
  customHeadLabel,
  customHeadsFor,
  isCustomHead,
  isHeadOff,
  isRenamed,
  makeHeadKey,
} from "./customHeads.js";
import { buildCharges, computeDues } from "./fees.js";

const rs = (n) => n * 100;
const chart = {
  customHeads: [
    { key: "x_lab", label: "Lab Fee", receipt: "school", active: true, classAmounts: [{ classKey: "9", monthlyPaise: rs(200) }] },
    { key: "x_gps", label: "GPS Fee", receipt: "transport", active: true, classAmounts: [{ classKey: "9", monthlyPaise: rs(50) }] },
  ],
}; // prettier-ignore
const withIds = (list, p) => list.map((c, i) => ({ ...c, id: `${p}${i}` }));
const charges = withIds(
  buildCharges({
    fy: "2026-27",
    classFee: { tuition: rs(1000) },
    customFees: [
      { key: "x_lab", monthlyPaise: rs(200) },
      { key: "x_gps", monthlyPaise: rs(50) },
    ],
    config: chart,
  }),
  "c",
);

describe("custom head keys", () => {
  it("makes a stable key from the name and avoids clashes", () => {
    expect(makeHeadKey("Lab Fee")).toBe("x_labfee");
    expect(makeHeadKey("Lab Fee", ["x_labfee"])).toBe("x_labfee2");
    expect(makeHeadKey("  !!  ")).toBe("");
    expect(isCustomHead("x_labfee")).toBe(true);
    expect(isCustomHead("tuition")).toBe(false);
    expect(isCustomHead("x_")).toBe(false);
  });
  it("finds a head's label, receipt and class amount", () => {
    expect(customHeadLabel("x_lab", chart)).toBe("Lab Fee");
    expect(customHeadsFor(chart, "transport").map((h) => h.key)).toEqual([
      "x_gps",
    ]);
    expect(customAmountForClass(chart.customHeads[0], "9")).toBe(rs(200));
    expect(customAmountForClass(chart.customHeads[0], "1")).toBe(0);
  });
});

describe("custom heads in the fee plan", () => {
  it("are billed in every month beside tuition, and nothing else changes", () => {
    const months = charges.filter((c) => c.head === "tuition").length;
    expect(charges.filter((c) => c.head === "x_lab")).toHaveLength(months);
    const base = buildCharges({
      fy: "2026-27",
      classFee: { tuition: rs(1000) },
    });
    expect(charges.filter((c) => c.head === "tuition")).toEqual(
      withIds(base, "c").map(({ id: _id, ...c }) => ({
        ...c,
        id: expect.any(String),
      })),
    );
  });
  it("a head with no amount for the class is not billed", () => {
    const none = buildCharges({
      fy: "2026-27",
      classFee: { tuition: rs(1000) },
      customFees: [{ key: "x_lab", monthlyPaise: 0 }],
    });
    expect(none.some((c) => c.head === "x_lab")).toBe(false);
  });
});

describe("a head added mid-year", () => {
  it("is billed only from its first month, never back-dated", () => {
    const list = buildCharges({
      fy: "2026-27",
      classFee: { tuition: rs(1000) },
      customFees: [
        { key: "x_lab", monthlyPaise: rs(200), fromPeriod: "2026-09" },
      ],
    });
    const periods = list.filter((c) => c.head === "x_lab").map((c) => c.period);
    expect(periods[0]).toBe("2026-09");
    expect(periods.every((p) => p >= "2026-09")).toBe(true);
  });
});

describe("custom heads on a receipt", () => {
  const base = {
    kind: "school",
    charges,
    receipts: [],
    asOf: "2026-06-20",
    config: chart,
  };
  it("the school receipt owns the school heads, the transport receipt the transport heads", () => {
    const school = moduleDues(base);
    expect(school.instalments[0].items.map((i) => i.head).sort()).toEqual([
      "tuition",
      "x_lab",
    ]);
    const bus = moduleDues({ ...base, kind: "transport" });
    expect(bus.instalments[0].items.map((i) => i.head)).toEqual(["x_gps"]);
  });
  it("collects a custom head oldest month first, on its own line", () => {
    const r = planReceipt({
      ...base,
      input: { newPaise: rs(1000), extra: { x_lab: rs(200) } },
    });
    expect(r.totalPaise).toBe(rs(1200));
    expect(r.lines.map((l) => l.head)).toEqual(["tuition", "x_lab"]);
    expect(r.lines[1].note).toBe("Lab Fee"); // the name is kept on the receipt
    expect(r.monthLabel).toBe("June");
    expect(r.dueAfterPaise).toBe(0);
  });
  it("refuses more than is pending, an unknown head, a head of the other receipt, and a bad amount", () => {
    const code = (extra) => {
      try {
        planReceipt({ ...base, input: { extra } });
      } catch (e) {
        expect(e).toBeInstanceOf(ReceiptRuleError);
        return e.code;
      }
    };
    expect(code({ x_lab: rs(200 * 11) })).toBe("OVER_PAYMENT");
    expect(code({ x_nope: rs(1) })).toBe("BAD_HEAD");
    expect(code({ x_gps: rs(1) })).toBe("BAD_HEAD");
    expect(code({ x_lab: -1 })).toBe("BAD_AMOUNT");
    expect(code({ x_lab: 1.5 })).toBe("BAD_AMOUNT");
  });
  it("new fees (custom too) wait until old fees are cleared", () => {
    const old = {
      id: "o",
      head: "old_fees",
      period: "opening",
      dueDate: "2026-06-01",
      amount: rs(500),
    };
    try {
      planReceipt({
        ...base,
        charges: [...charges, old],
        input: { extra: { x_lab: rs(100) } },
      });
      expect.unreachable();
    } catch (e) {
      expect(e.code).toBe("OLD_FEES_PENDING");
    }
  });
  it("a student with no custom heads in the chart gets exactly the same dues as before", () => {
    const plain = withIds(
      buildCharges({ fy: "2026-27", classFee: { tuition: rs(1000) } }),
      "p",
    );
    const a = moduleDues({
      kind: "school",
      charges: plain,
      receipts: [],
      asOf: "2026-09-30",
    });
    const b = computeDues({ charges: plain, credits: [], asOf: "2026-09-30" });
    expect(a.totals).toEqual(b.totals);
  });
});

describe("renaming and switching off the four standard heads", () => {
  const cfg = {
    headSettings: {
      tuition: { label: "Monthly Fee" },
      form: { active: false },
    },
  };
  it("uses the school's name, else the standard one", () => {
    expect(builtinHeadLabel("tuition", cfg)).toBe("Monthly Fee");
    expect(builtinHeadLabel("transport", cfg)).toBe("Transport Fees");
    expect(builtinHeadLabel("admission", undefined)).toBe("Admission Fees");
  });
  it("knows which head is off and which is renamed", () => {
    expect(isHeadOff(cfg, "form")).toBe(true);
    expect(isHeadOff(cfg, "tuition")).toBe(false);
    expect(isHeadOff({}, "form")).toBe(false);
    expect(isRenamed("tuition", cfg)).toBe(true);
    expect(isRenamed("transport", cfg)).toBe(false);
    expect(isRenamed("old_fees", cfg)).toBe(false);
  });
  it("a renamed head prints under its new name on a NEW receipt, a normal one carries no note", () => {
    const all = withIds(
      buildCharges({
        fy: "2026-27",
        classFee: { tuition: rs(1000) },
        config: cfg,
      }),
      "r",
    );
    const plan = (config) =>
      planReceipt({
        kind: "school",
        charges: all,
        receipts: [],
        asOf: "2026-06-30",
        config,
        input: { newPaise: rs(1000) },
      });
    expect(plan(cfg).lines[0]).toMatchObject({
      head: "tuition",
      note: "Monthly Fee",
    });
    expect(plan({}).lines[0].note).toBeUndefined();
  });
});
