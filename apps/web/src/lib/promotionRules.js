import { nextClassKey, STREAM_CLASSES } from "@erp/shared";

/** Same rules as the server (services/promotion.js); the server still checks every call. */
export const OUTCOMES = [
  { value: "promote", label: "Promote" },
  { value: "keep", label: "Keep in same class" },
  { value: "passed_out", label: "Passed out" },
  { value: "left_without_tc", label: "Left without TC" },
];

/** Outcomes the Admin may pick for a student of this class. */
export function allowedOutcomes(classKey) {
  const last = !nextClassKey(classKey);
  return OUTCOMES.filter((o) =>
    o.value === "promote" ? !last : o.value === "passed_out" ? last : true,
  );
}
export const isAllowed = (classKey, outcome) =>
  allowedOutcomes(classKey).some((o) => o.value === outcome);

/** Promoting from class 10 needs the Admin to pick a stream (class 11 keeps its own). */
export function needsStream(row, outcome) {
  if (outcome !== "promote") return false;
  const target = nextClassKey(row.classKey);
  return !!target && STREAM_CLASSES.includes(target) && !row.stream;
}

/** The row as it stands now: unsaved change first, else what the server has. */
export const effective = (row, edits) => ({
  outcome: edits[row.id] ? edits[row.id].outcome : row.outcome,
  toStream: edits[row.id] ? edits[row.id].toStream : row.toStream,
});

/** Bulk: only students with NO outcome yet, and only where the outcome is allowed for the class. */
export function bulkTargets(rows, edits, outcome) {
  return rows.filter(
    (r) => !effective(r, edits).outcome && isAllowed(r.classKey, outcome),
  );
}
