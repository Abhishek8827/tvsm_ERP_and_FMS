import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  postAdvanceMonths,
  postFullYear,
  postLastMonth,
  postPlans,
} from "./feePlan.js";
import { chargesForStudent } from "./feePlan.js";
import { lastPlanRun, runMonthlyPlan } from "./monthlyPlan.js";
import { makeFakeAdvanceStore } from "./fakeAdvanceStore.js";

const chart = {
  fy: "2026-27",
  classFees: [
    { classKey: "1", monthlyTuitionPaise: 100000, admissionPaise: 0 },
  ],
  villages: [],
  formFeePaise: 0,
};
const student = { _id: "s1", admissionNo: "1", name: "Asha", classKey: "1" };

function fakeDeps() {
  const charges = [];
  return {
    charges,
    deps: {
      feeStore: { get: async () => chart },
      studentStore: { activeForPlan: async () => [student] },
      receiptStore: { listForStudent: async () => [] },
      advanceStore: makeFakeAdvanceStore(),
      chargeStore: {
        listForStudent: async () =>
          charges.map((c, i) => ({ ...c, _id: `c${i}` })),
        postMany: async (_t, _s, _fy, list) => {
          let n = 0;
          for (const c of list)
            if (
              !charges.some((x) => x.period === c.period && x.head === c.head)
            ) {
              charges.push({ ...c, amountPaise: c.amount });
              n += 1;
            }
          return n;
        },
      },
    },
  };
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-08-10T06:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("month-by-month fee posting", () => {
  it("posts June to the current month only, and never twice", async () => {
    const { deps, charges } = fakeDeps();
    const a = await postPlans({
      deps,
      tenantId: "t",
      students: [student],
      fy: "2026-27",
    });
    expect(a.newCharges).toBe(3);
    const b = await postPlans({
      deps,
      tenantId: "t",
      students: [student],
      fy: "2026-27",
    });
    expect(b.newCharges).toBe(0);
    expect(charges).toHaveLength(3);
  });

  it("the monthly job posts the new month on its own when a month begins", async () => {
    const { deps, charges } = fakeDeps();
    const logger = { info: () => {}, error: () => {} };
    await runMonthlyPlan({ deps, tenantId: "t", logger });
    expect(charges).toHaveLength(3);
    vi.setSystemTime(new Date("2026-09-01T00:30:00Z"));
    await runMonthlyPlan({ deps, tenantId: "t", logger, now: new Date() });
    expect(charges).toHaveLength(4);
  });

  it("a student the chart cannot price is skipped with a reason, not guessed", async () => {
    const { deps } = fakeDeps();
    const odd = { ...student, _id: "s2", admissionNo: "2", classKey: "9" };
    const r = await postPlans({
      deps,
      tenantId: "t",
      students: [odd],
      fy: "2026-27",
    });
    expect(r.skipped[0].reason).toMatch(/no fee for this class/i);
  });
});

describe("advance payment posts only the months it needs", () => {
  it("paying 2 months more than posted posts exactly 2 more months", async () => {
    const { deps, charges } = fakeDeps();
    await postPlans({
      deps,
      tenantId: "t",
      students: [student],
      fy: "2026-27",
    }); // Jun-Aug
    const added = await postAdvanceMonths({
      deps,
      tenantId: "t",
      student,
      fy: "2026-27",
      kind: "school",
      wantPaise: 500000, // 3 months open (300000) + 2 more
    });
    expect(added).toBe(2);
    expect(charges).toHaveLength(5);
  });
  it("posts nothing when the amount already fits, or when there is no fee chart", async () => {
    const { deps } = fakeDeps();
    await postPlans({
      deps,
      tenantId: "t",
      students: [student],
      fy: "2026-27",
    });
    expect(
      await postAdvanceMonths({
        deps,
        tenantId: "t",
        student,
        fy: "2026-27",
        kind: "school",
        wantPaise: 300000,
      }),
    ).toBe(0);
    deps.feeStore.get = async () => null;
    expect(
      await postAdvanceMonths({
        deps,
        tenantId: "t",
        student,
        fy: "2026-27",
        kind: "school",
        wantPaise: 900000,
      }),
    ).toBe(0);
  });
  it("never goes past the end of the year", async () => {
    const { deps, charges } = fakeDeps();
    await postAdvanceMonths({
      deps,
      tenantId: "t",
      student,
      fy: "2026-27",
      kind: "school",
      wantPaise: 99_000_000,
    });
    expect(charges).toHaveLength(10);
  });
});

describe("last month posting and the unpriced warning", () => {
  it("postLastMonth posts only March, once", async () => {
    const { deps, charges } = fakeDeps();
    const args = {
      deps,
      tenantId: "t",
      student,
      fy: "2026-27",
      kind: "school",
    };
    expect(await postLastMonth(args)).toBe(1);
    expect(await postLastMonth(args)).toBe(0);
    expect(charges).toHaveLength(1);
    expect(charges[0].dueDate.startsWith("2027-03")).toBe(true);
  });
  it("postFullYear posts every fee month of the year, once", async () => {
    const { deps, charges } = fakeDeps();
    const args = {
      deps,
      tenantId: "t",
      student,
      fy: "2026-27",
      kind: "school",
    };
    expect(await postFullYear(args)).toBe(10);
    expect(await postFullYear(args)).toBe(0);
    expect(charges).toHaveLength(10);
  });
  it("postLastMonth does nothing (no error) when the chart cannot price the student", async () => {
    const { deps } = fakeDeps();
    const odd = { ...student, classKey: "9th" };
    expect(
      await postLastMonth({
        deps,
        tenantId: "t",
        student: odd,
        fy: "2026-27",
        kind: "school",
      }),
    ).toBe(0);
  });
  it("the monthly run remembers who it could not price, grouped by reason, for the Dashboard", async () => {
    const { deps } = fakeDeps();
    deps.studentStore.activeForPlan = async () => [
      student,
      { _id: "s2", admissionNo: "2", name: "Ravi", classKey: "9th" },
      { _id: "s3", admissionNo: "3", name: "Meera", classKey: "9th" },
    ];
    await runMonthlyPlan({
      deps,
      tenantId: "t",
      logger: { info: () => {}, error: () => {} },
    });
    const run = lastPlanRun("t");
    expect(run.problems).toHaveLength(1);
    expect(run.problems[0]).toMatchObject({
      count: 2,
      reason: "The fee chart has no fee for this class.",
    });
    expect(run.problems[0].examples).toEqual(["2 Ravi", "3 Meera"]);
  });
});

describe("the school's own monthly heads in the fee plan", () => {
  const own = {
    ...chart,
    customHeads: [
      { key: "x_lab", label: "Lab Fee", receipt: "school", active: true, fromPeriod: "2026-08", classAmounts: [{ classKey: "1", monthlyPaise: 20000 }] },
      { key: "x_gps", label: "GPS", receipt: "transport", active: true, classAmounts: [{ classKey: "1", monthlyPaise: 5000 }] },
      { key: "x_old", label: "Old", receipt: "school", active: false, classAmounts: [{ classKey: "1", monthlyPaise: 9900 }] },
    ],
  }; // prettier-ignore
  const heads = (list) => [...new Set(list.map((c) => c.head))].sort();

  it("posts the school's heads for the school plan, from their first month only", () => {
    const list = chargesForStudent({
      student,
      chart: own,
      fy: "2026-27",
      kinds: ["school"],
      asOf: "2026-10-05",
    });
    expect(heads(list)).toEqual(["tuition", "x_lab"]);
    expect(list.filter((c) => c.head === "x_lab").map((c) => c.period)).toEqual(
      ["2026-08", "2026-09", "2026-10"],
    );
  });
  it("a switched-off head posts nothing new", () => {
    const list = chargesForStudent({
      student,
      chart: own,
      fy: "2026-27",
      kinds: ["school"],
      asOf: null,
    });
    expect(heads(list)).not.toContain("x_old");
  });
  it("a bus head follows the bus receipt and only for a student on the bus", () => {
    const bus = { ...student, village: "SIWAL", transportFrom: "2026-06" };
    const withVillage = {
      ...own,
      villages: [{ name: "SIWAL", monthlyPaise: 50000 }],
    };
    expect(
      chargesForStudent({
        student,
        chart: own,
        fy: "2026-27",
        kinds: ["transport"],
        asOf: null,
      }),
    ).toEqual([]);
    const stops = { ...bus, transportUntil: "2026-08" };
    const last = chargesForStudent({
      student: stops,
      chart: withVillage,
      fy: "2026-27",
      kinds: ["transport"],
      asOf: null,
    });
    expect(last.filter((c) => c.head === "x_gps").at(-1).period).toBe(
      "2026-08",
    );
    expect(
      heads(
        chargesForStudent({
          student: bus,
          chart: withVillage,
          fy: "2026-27",
          kinds: ["transport"],
          asOf: null,
        }),
      ),
    ).toEqual(["transport", "x_gps"]);
  });
  it("a chart with no custom heads posts exactly what it did before", () => {
    const before = chargesForStudent({
      student,
      chart,
      fy: "2026-27",
      kinds: ["school"],
      asOf: "2026-10-05",
    });
    expect(heads(before)).toEqual(["tuition"]);
  });
});

describe("a standard head the school switched off", () => {
  const withOff = (k) => ({
    ...chart,
    headSettings: { [k]: { active: false } },
  });
  const heads = (list) => [...new Set(list.map((c) => c.head))].sort();
  const newStudent = { ...student, isNewAdmission: true };
  it("is not posted any more, the others still are", () => {
    const list = chargesForStudent({
      student: newStudent,
      chart: withOff("form"),
      fy: "2026-27",
      kinds: ["school"],
      asOf: "2026-10-05",
    });
    expect(heads(list)).not.toContain("form");
    expect(heads(list)).toContain("tuition");
    const t = chargesForStudent({
      student: newStudent,
      chart: withOff("tuition"),
      fy: "2026-27",
      kinds: ["school"],
      asOf: "2026-10-05",
    });
    expect(heads(t)).not.toContain("tuition");
  });
  it("nothing is switched off by default", () => {
    const list = chargesForStudent({
      student: newStudent,
      chart,
      fy: "2026-27",
      kinds: ["school"],
      asOf: "2026-10-05",
    });
    expect(heads(list)).toContain("tuition");
  });
});

describe("stream-wise fees (11th and 12th)", () => {
  const sChart = {
    ...chart,
    classFees: [
      ...chart.classFees,
      { classKey: "11", monthlyTuitionPaise: 100000, admissionPaise: 500000 },
    ],
    customHeads: [
      { key: "x_exam", label: "Exam Fee", receipt: "school", active: true, fromPeriod: "2026-04", classAmounts: [{ classKey: "11", monthlyPaise: 10000 }] },
    ],
    streamFees: [
      { classKey: "11", stream: "SCIENCE", head: "tuition", paise: 150000 },
      { classKey: "11", stream: "SCIENCE", head: "admission", paise: 800000 },
      { classKey: "11", stream: "SCIENCE", head: "x_exam", paise: 25000 },
    ],
  }; // prettier-ignore
  const pupil = (stream) => ({
    ...student,
    classKey: "11",
    stream,
    isNewAdmission: true,
  });
  const amount = (list, head) => list.find((c) => c.head === head)?.amount;
  const run = (st) =>
    chargesForStudent({
      student: pupil(st),
      chart: sChart,
      fy: "2026-27",
      kinds: ["school"],
      asOf: "2026-06-30",
    });

  it("a Science student pays the Science amounts for tuition, admission and the exam fee", () => {
    const list = run("SCIENCE");
    expect(amount(list, "tuition")).toBe(150000);
    expect(amount(list, "admission")).toBe(800000);
    expect(amount(list, "x_exam")).toBe(25000);
  });
  it("a stream with no stream-wise amount pays the class amounts", () => {
    const list = run("ARTS");
    expect(amount(list, "tuition")).toBe(100000);
    expect(amount(list, "admission")).toBe(500000);
    expect(amount(list, "x_exam")).toBe(10000);
  });
  it("other classes and students without a stream are untouched", () => {
    expect(amount(chargesForStudent({ student, chart: sChart, fy: "2026-27", kinds: ["school"], asOf: "2026-06-30" }), "tuition")).toBe(100000); // prettier-ignore
  });
});

describe("next-year admission (fees start in 2027-28)", () => {
  const full = {
    ...chart,
    classFees: [
      { classKey: "1", monthlyTuitionPaise: 100000, admissionPaise: 300000 },
    ],
    formFeePaise: 10000,
  };
  const child = {
    ...student,
    isNewAdmission: true,
    feeStartSession: "2027-28",
  };
  const depsWith = () => {
    const f = fakeDeps();
    f.deps.feeStore = { get: async () => full };
    return f;
  };

  it("owes nothing this year, by any way of posting fees", async () => {
    const { deps, charges } = depsWith();
    const args = { deps, tenantId: "t", student: child, fy: "2026-27" };
    expect(
      chargesForStudent({ student: child, chart: full, fy: "2026-27" }),
    ).toEqual([]);
    await postPlans({ ...args, students: [child] });
    await postAdvanceMonths({ ...args, kind: "school", wantPaise: 500000 });
    await postLastMonth({ ...args, kind: "school" });
    await postFullYear({ ...args, kind: "school" });
    expect(charges).toEqual([]);
  });

  it("is billed from June of the next year, with the one-time fees", () => {
    const list = chargesForStudent({
      student: child,
      chart: full,
      fy: "2027-28",
      asOf: null,
    });
    const tuition = list.filter((c) => c.head === "tuition");
    expect(tuition).toHaveLength(10);
    expect(tuition[0].period).toBe("2027-06");
    expect(list.filter((c) => c.period === "once").map((c) => c.head)).toEqual([
      "admission",
      "form",
    ]);
  });

  it("a student without the field is billed exactly as before", () => {
    const list = chargesForStudent({
      student,
      chart: full,
      fy: "2026-27",
    });
    expect(list.map((c) => c.period)).toEqual([
      "2026-06",
      "2026-07",
      "2026-08",
    ]);
  });
});
