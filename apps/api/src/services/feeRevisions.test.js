import { describe, expect, it } from "vitest";
import {
  applyFeeRevisions,
  lateFeeEffect,
  planRevision,
  summarise,
} from "./feeRevisions.js";

const chart = (tuition = 100_000, extra = {}) => ({
  classFees: [
    { classKey: "5", monthlyTuitionPaise: tuition, admissionPaise: 0 },
  ],
  formFeePaise: 0,
  villages: [{ name: "SIWAL", monthlyPaise: 50_000 }],
  dueDay: 10,
  graceDays: 10,
  lateFeePaise: 10_000,
  ...extra,
});
const student = (id, extra = {}) => ({
  _id: id,
  name: `Student ${id}`,
  admissionNo: id,
  classKey: "5",
  ...extra,
});
const charge = (id, studentId, period, amountPaise, head = "tuition") => ({
  _id: id,
  studentId,
  head,
  period,
  dueDate: `${period}-10`,
  amountPaise,
});

describe("applyFeeRevisions", () => {
  it("returns the very same charges when there are no revisions", () => {
    const c = [charge("c1", "s1", "2026-06", 100_000)];
    expect(applyFeeRevisions(c, [])).toBe(c);
  });
  it("adds the net change and keeps the posted amount", () => {
    const c = [
      charge("c1", "s1", "2026-06", 100_000),
      charge("c2", "s1", "2026-07", 100_000),
    ];
    const out = applyFeeRevisions(c, [
      { chargeId: "c1", deltaPaise: 20_000 },
      { chargeId: "c1", deltaPaise: -5_000 },
    ]);
    expect(out[0]).toMatchObject({
      amountPaise: 115_000,
      postedPaise: 100_000,
      revisionPaise: 15_000,
    });
    expect(out[1]).toBe(c[1]);
  });
});

describe("planRevision: TVSM stays unchanged when nothing differs", () => {
  it("posted charges equal to the chart give no change at all", () => {
    const r = planRevision({
      students: [student("s1")],
      charges: [
        charge("c1", "s1", "2026-06", 100_000),
        charge("c2", "s1", "2026-07", 100_000),
      ],
      chart: chart(),
      fy: "2026-27",
    });
    expect(r.items).toEqual([]);
    expect(summarise(r.items)).toEqual({
      students: 0,
      months: 0,
      upPaise: 0,
      downPaise: 0,
    });
  });
});

describe("planRevision", () => {
  const posted = [
    charge("c1", "s1", "2026-06", 100_000),
    charge("c2", "s1", "2026-07", 100_000),
  ];
  it("a rise gives a positive change for each posted month only, not for future months", () => {
    const r = planRevision({
      students: [student("s1")],
      charges: posted,
      chart: chart(120_000),
      fy: "2026-27",
    });
    expect(r.items.map((i) => [i.period, i.deltaPaise])).toEqual([
      ["2026-06", 20_000],
      ["2026-07", 20_000],
    ]);
    expect(r.items[0].dueDate).toBe("2026-06-10"); // the ORIGINAL due date
    expect(summarise(r.items)).toEqual({
      students: 1,
      months: 2,
      upPaise: 40_000,
      downPaise: 0,
    });
  });
  it("a cut gives negative changes", () => {
    const r = planRevision({
      students: [student("s1")],
      charges: posted,
      chart: chart(90_000),
      fy: "2026-27",
    });
    expect(summarise(r.items)).toMatchObject({ upPaise: 0, downPaise: 20_000 });
  });
  it("uses the fee as already revised, so applying twice finds nothing the second time", () => {
    const revised = applyFeeRevisions(posted, [
      { chargeId: "c1", deltaPaise: 20_000 },
      { chargeId: "c2", deltaPaise: 20_000 },
    ]);
    const r = planRevision({
      students: [student("s1")],
      charges: revised,
      chart: chart(120_000),
      fy: "2026-27",
    });
    expect(r.items).toEqual([]);
  });
  it("bus fee follows the village; a student the chart cannot price is listed, not guessed", () => {
    const bus = student("s2", { transportFrom: "2026-06", village: "SIWAL" });
    const noVillage = student("s3", {
      transportFrom: "2026-06",
      village: "UNKNOWN",
    });
    const charges = [
      charge("t1", "s2", "2026-06", 40_000, "transport"),
      charge("t2", "s3", "2026-06", 40_000, "transport"),
    ];
    const r = planRevision({
      students: [bus, noVillage],
      charges,
      chart: chart(),
      fy: "2026-27",
    });
    expect(
      r.items.map((i) => [i.student.admissionNo, i.head, i.deltaPaise]),
    ).toEqual([["s2", "transport", 10_000]]);
    expect(r.skipped).toHaveLength(1);
    expect(r.skipped[0].admissionNo).toBe("s3");
  });
  it("one-time and old fees are never touched", () => {
    const charges = [
      charge("o1", "s1", "once", 5_000, "admission"),
      { ...charge("o2", "s1", "opening", 9_000, "old_fees") },
    ];
    const r = planRevision({
      students: [student("s1")],
      charges,
      chart: chart(120_000),
      fy: "2026-27",
    });
    expect(r.items).toEqual([]);
  });
});

describe("lateFeeEffect", () => {
  it("a rise on a month paid on time starts a late fee at once (the extra is due on the original date)", () => {
    const charges = [charge("c1", "s1", "2026-06", 100_000)];
    const items = [{ studentId: "s1", chargeId: "c1", deltaPaise: 20_000 }];
    const paid = [
      {
        studentId: "s1",
        lines: [{ chargeId: "c1", amountPaise: 100_000, head: "tuition" }],
        lateFee: { amountPaise: 0, periods: [] },
      },
    ];
    const effect = lateFeeEffect({
      items,
      charges,
      receiptsBy: new Map([["s1", paid]]),
      rebatesBy: new Map(),
      chart: chart(),
      asOf: "2026-09-01",
    });
    expect(effect.beforePaise).toBe(0);
    expect(effect.afterPaise).toBe(10_000);
    expect(effect.studentsAffected).toBe(1);
  });
  it("a cut never adds a late fee", () => {
    const charges = [charge("c1", "s1", "2026-06", 100_000)];
    const items = [{ studentId: "s1", chargeId: "c1", deltaPaise: -20_000 }];
    const effect = lateFeeEffect({
      items,
      charges,
      receiptsBy: new Map(),
      rebatesBy: new Map(),
      chart: chart(),
      asOf: "2026-09-01",
    });
    expect(effect.afterPaise).toBeLessThanOrEqual(effect.beforePaise);
  });
});
