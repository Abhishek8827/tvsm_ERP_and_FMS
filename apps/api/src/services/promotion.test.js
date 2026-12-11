import { describe, expect, it } from "vitest";
import {
  afterState,
  buildPlan,
  decisionProblem,
  promotionChecks,
} from "./promotion.js";

const stu = (id, classKey, extra = {}) => ({ _id: id, classKey, section: 'A', status: 'active', isNewAdmission: false, ...extra }); // prettier-ignore

describe("decisionProblem", () => {
  it("promote needs a next class: class 12 cannot be promoted", () => {
    expect(decisionProblem(stu("1", "12"), { outcome: "promote" })).toMatch(
      /Class 12 cannot be promoted/,
    );
    expect(decisionProblem(stu("1", "5"), { outcome: "promote" })).toBeNull();
  });
  it("passed out is only for class 12", () => {
    expect(
      decisionProblem(stu("1", "12"), { outcome: "passed_out" }),
    ).toBeNull();
    expect(decisionProblem(stu("1", "10"), { outcome: "passed_out" })).toMatch(
      /only for class 12/,
    );
  });
  it("class 10 -> 11 needs a stream; 11 -> 12 may keep the stream it has", () => {
    expect(decisionProblem(stu("1", "10"), { outcome: "promote" })).toMatch(
      /Choose a stream/,
    );
    expect(
      decisionProblem(stu("1", "10"), {
        outcome: "promote",
        toStream: "SCIENCE",
      }),
    ).toBeNull();
    expect(
      decisionProblem(stu("1", "11", { stream: "ARTS" }), {
        outcome: "promote",
      }),
    ).toBeNull();
    expect(decisionProblem(stu("1", "11"), { outcome: "promote" })).toMatch(
      /Choose a stream/,
    );
    expect(
      decisionProblem(stu("1", "10"), {
        outcome: "promote",
        toStream: "MUSIC",
      }),
    ).toMatch(/Unknown stream/);
  });
  it("keep and left-without-TC are allowed in any class; an unknown outcome is not", () => {
    for (const c of ["PG", "5", "12"]) {
      expect(decisionProblem(stu("1", c), { outcome: "keep" })).toBeNull();
      expect(
        decisionProblem(stu("1", c), { outcome: "left_without_tc" }),
      ).toBeNull();
    }
    expect(decisionProblem(stu("1", "5"), { outcome: "fly" })).toMatch(
      /Choose an outcome/,
    );
  });
});

describe("afterState", () => {
  it("promote: next class, section cleared, new-admission cleared (admission/form fee was paid last year)", () => {
    const a = afterState(stu("1", "5", { isNewAdmission: true }), {
      outcome: "promote",
    });
    expect(a).toMatchObject({ classKey: '6', section: null, stream: null, status: 'active', isNewAdmission: false }); // prettier-ignore
  });
  it("promote 10 -> 11 takes the chosen stream; 11 -> 12 keeps the stream", () => {
    expect(afterState(stu('1', '10'), { outcome: 'promote', toStream: 'COMMERCE' })).toMatchObject({ classKey: '11', stream: 'COMMERCE' }); // prettier-ignore
    expect(afterState(stu('1', '11', { stream: 'ARTS' }), { outcome: 'promote' })).toMatchObject({ classKey: '12', stream: 'ARTS' }); // prettier-ignore
  });
  it("keep: same class, section and stream; new-admission cleared", () => {
    const a = afterState(
      stu("1", "11", { stream: "ARTS", isNewAdmission: true }),
      {
        outcome: "keep",
      },
    );
    expect(a).toMatchObject({ classKey: '11', section: 'A', stream: 'ARTS', status: 'active', isNewAdmission: false }); // prettier-ignore
  });
  it("passed out / left without TC: inactive with the right reason, class untouched", () => {
    expect(afterState(stu('1', '12'), { outcome: 'passed_out' })).toMatchObject({ classKey: '12', status: 'inactive', inactiveReason: 'passed_out' }); // prettier-ignore
    expect(afterState(stu('1', '5'), { outcome: 'left_without_tc' })).toMatchObject({ classKey: '5', status: 'inactive', inactiveReason: 'left_without_tc' }); // prettier-ignore
  });
  it("does not change the student object it is given", () => {
    const s = stu("1", "5");
    afterState(s, { outcome: "promote" });
    expect(s.classKey).toBe("5");
  });
});

describe("buildPlan", () => {
  const students = [
    stu("a", "5"),
    stu("b", "12"),
    stu("c", "3"),
    stu("d", "10"),
  ];
  it("splits into planned, unmarked and invalid, and counts outcomes", () => {
    const plan = buildPlan({
      students,
      decisions: [
        { studentId: "a", outcome: "promote" },
        { studentId: "b", outcome: "promote" }, // class 12: invalid
        { studentId: "d", outcome: "keep" },
      ],
    });
    expect(plan.items.map((i) => i.student._id)).toEqual(["a", "d"]);
    expect(plan.unmarked.map((s) => s._id)).toEqual(["c"]);
    expect(plan.invalid.map((x) => x.student._id)).toEqual(["b"]);
    expect(plan.counts).toEqual({
      promote: 1,
      keep: 1,
      passed_out: 0,
      left_without_tc: 0,
    });
  });
  it("every item carries the before and after state (for the log)", () => {
    const [item] = buildPlan({
      students,
      decisions: [{ studentId: "a", outcome: "promote" }],
    }).items;
    expect(item.before.classKey).toBe("5");
    expect(item.after.classKey).toBe("6");
  });
  it("a decision for a student who is not in the list is ignored", () => {
    const plan = buildPlan({
      students: [stu("a", "5")],
      decisions: [{ studentId: "zzz", outcome: "keep" }],
    });
    expect(plan.items).toEqual([]);
    expect(plan.unmarked).toHaveLength(1);
  });
});

describe("promotionChecks", () => {
  const clean = { unmarked: [], invalid: [] };
  const base = { fromFy: '2026-27', toFy: '2027-28', fromClosed: true, nextOpen: true, alreadyApplied: false, plan: clean }; // prettier-ignore
  const failing = (o) =>
    promotionChecks({ ...base, ...o })
      .filter((c) => !c.ok)
      .map((c) => c.key);
  it("passes when everything is in order", () =>
    expect(failing({})).toEqual([]));
  it("blocks until the old year is closed (promotion only after close)", () => {
    expect(failing({ fromClosed: false })).toEqual(["closed"]);
  });
  it("blocks when the next year is not open, or the year was already promoted", () => {
    expect(failing({ nextOpen: false })).toEqual(["next"]);
    expect(failing({ alreadyApplied: true })).toEqual(["once"]);
  });
  it("blocks on unmarked students and on rule-breaking outcomes", () => {
    expect(failing({ plan: { unmarked: [1], invalid: [] } })).toEqual([
      "marked",
    ]);
    expect(failing({ plan: { unmarked: [], invalid: [1] } })).toEqual([
      "valid",
    ]);
  });
});

describe("a school that runs only some classes", () => {
  // A school with 1st to 10th: class 10 is its last class.
  const setup = {
    classes: ["PG", "NURSERY", "LKG", "UKG", "11", "12"].map((key) => ({ key, enabled: false })),
  }; // prettier-ignore
  const s = (classKey) => ({ _id: classKey, classKey, status: "active" });

  it("promotes class 10 to nothing: it passes out, and 12 does not exist", () => {
    expect(decisionProblem(s("10"), { outcome: "promote" }, setup)).toMatch(
      /cannot be promoted/,
    );
    expect(
      decisionProblem(s("10"), { outcome: "passed_out" }, setup),
    ).toBeNull();
    expect(decisionProblem(s("9"), { outcome: "passed_out" }, setup)).toMatch(
      /only for class 10/,
    );
  });
  it("needs no stream when the school has no class 11", () => {
    expect(decisionProblem(s("9"), { outcome: "promote" }, setup)).toBeNull();
    expect(afterState(s("9"), { outcome: "promote" }, setup).classKey).toBe(
      "10",
    );
  });
  it("skips a class that is switched off in the middle", () => {
    const gap = { classes: [{ key: "5", enabled: false }] };
    expect(afterState(s("4"), { outcome: "promote" }, gap).classKey).toBe("6");
  });
  it("with no setup it behaves exactly as before", () => {
    expect(decisionProblem(s("12"), { outcome: "passed_out" })).toBeNull();
    expect(afterState(s("4"), { outcome: "promote" }, null).classKey).toBe("5");
  });
});
