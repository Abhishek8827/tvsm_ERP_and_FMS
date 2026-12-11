import {
  STREAMS,
  STREAM_CLASSES,
  lastEnabledClassKey,
  nextClassKey,
  resolveStreamSetup,
} from "@erp/shared";

/**
 * Year-end promotion rules (pure; nothing here touches the database).
 *
 *  promote          Pass: the next class. Section is cleared (the Admin sets it later). Class 10 -> 11
 *                   needs a stream. Not allowed in the last class (12).
 *  keep             Fail: same class, same section, same stream.
 *  passed_out       Class 12 only: inactive, reason "passed_out".
 *  left_without_tc  Any class: inactive, reason "left_without_tc".
 *
 * A student who took a TC is already inactive ("left_with_tc") and is not part of the promotion.
 * Promote and keep also clear "new admission": the admission and form fee were paid last year.
 */
export const OUTCOME_LABEL = {
  promote: "Promote",
  keep: "Keep in same class",
  passed_out: "Passed out",
  left_without_tc: "Left without TC",
};

const stateOf = (s) => ({
  classKey: s.classKey ?? null,
  section: s.section ?? null,
  stream: s.stream ?? null,
  status: s.status ?? "active",
  inactiveReason: s.inactiveReason ?? null,
  isNewAdmission: !!s.isNewAdmission,
});

/** Why this decision cannot be applied to this student, or null when it can. */
export function decisionProblem(student, decision, setup) {
  const { outcome, toStream } = decision ?? {};
  const LAST_CLASS = lastEnabledClassKey(setup); // the school's last class (12 when nothing is set)
  if (!OUTCOME_LABEL[outcome]) return "Choose an outcome";
  if (outcome === "passed_out" && student.classKey !== LAST_CLASS)
    return `Passed out is only for class ${LAST_CLASS}`;
  if (outcome === "promote") {
    if (!nextClassKey(student.classKey, setup))
      return `Class ${LAST_CLASS} cannot be promoted: choose Passed out, Keep or Left without TC`;
    if (toStream != null && !STREAMS.includes(toStream))
      return "Unknown stream";
    if (
      toStream != null &&
      !resolveStreamSetup(setup).find((s) => s.key === toStream)?.enabled
    )
      return "This stream is not run by the school";
    const target = nextClassKey(student.classKey, setup);
    if (STREAM_CLASSES.includes(target) && !(toStream ?? student.stream))
      return `Choose a stream for class ${target}`;
  }
  return null;
}

/** What the student looks like after the decision (a full state, ready to $set). */
export function afterState(student, decision, setup) {
  const before = stateOf(student);
  switch (decision.outcome) {
    case "promote": {
      const target = nextClassKey(student.classKey, setup);
      return {
        ...before,
        classKey: target,
        section: null,
        stream: STREAM_CLASSES.includes(target)
          ? (decision.toStream ?? student.stream ?? null)
          : null,
        isNewAdmission: false,
      };
    }
    case "keep":
      return { ...before, isNewAdmission: false };
    case "passed_out":
      return { ...before, status: "inactive", inactiveReason: "passed_out" };
    default:
      return {
        ...before,
        status: "inactive",
        inactiveReason: "left_without_tc",
      };
  }
}

/**
 * Turns the active students plus the Admin's decisions into the plan.
 * `unmarked` = active students with no decision; `invalid` = decisions that break a rule. The
 * promotion is applied only when both are empty (nothing is guessed, nobody is skipped).
 */
export function buildPlan({ students, decisions, setup }) {
  const byStudent = new Map(decisions.map((d) => [String(d.studentId), d]));
  const items = [];
  const unmarked = [];
  const invalid = [];
  const counts = { promote: 0, keep: 0, passed_out: 0, left_without_tc: 0 };
  for (const s of students) {
    const d = byStudent.get(String(s._id));
    if (!d) {
      unmarked.push(s);
      continue;
    }
    const problem = decisionProblem(s, d, setup);
    if (problem) {
      invalid.push({ student: s, message: problem });
      continue;
    }
    counts[d.outcome] += 1;
    items.push({
      student: s,
      outcome: d.outcome,
      before: stateOf(s),
      after: afterState(s, d, setup),
    });
  }
  return { items, unmarked, invalid, counts };
}

/**
 * The checklist before applying. `ok: false` rows block the promotion.
 * `fromClosed`: the old year is closed; `nextOpen`: the next year exists and is open.
 */
export function promotionChecks({
  fromFy,
  toFy,
  fromClosed,
  nextOpen,
  alreadyApplied,
  plan,
}) {
  return [
    {
      key: "closed",
      label: `Session ${fromFy} is closed`,
      ok: !!fromClosed,
      detail: fromClosed
        ? ""
        : `Close ${fromFy} in Session first. Promotion changes classes after the old year is final.`,
    },
    {
      key: "next",
      label: `Session ${toFy} is open`,
      ok: !!nextOpen,
      detail: nextOpen ? "" : `${toFy} is not open.`,
    },
    {
      key: "once",
      label: "This year has not been promoted already",
      ok: !alreadyApplied,
      detail: alreadyApplied ? `${fromFy} was already promoted.` : "",
    },
    {
      key: "marked",
      label: "Every active student has an outcome",
      ok: plan.unmarked.length === 0,
      detail: plan.unmarked.length
        ? `${plan.unmarked.length} student(s) have no outcome yet.`
        : "",
    },
    {
      key: "valid",
      label: "Every outcome follows the rules",
      ok: plan.invalid.length === 0,
      detail: plan.invalid.length
        ? `${plan.invalid.length} student(s) need a different outcome.`
        : "",
    },
  ];
}
