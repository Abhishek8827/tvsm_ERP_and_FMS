/**
 * An in-memory advance store for route tests: it behaves like makeAdvanceStore (same method names,
 * same shapes, add-only postCarry) so the dues screens can be tested without a database.
 * `rows`: [{ studentId, fy, fromFy, head, amountPaise }]
 */
export function makeFakeAdvanceStore(rows = []) {
  const data = [...rows];
  const shape = (list) =>
    list.map((r) => ({ head: r.head, amount: r.amountPaise }));
  return {
    async listForStudent(_tenantId, studentId, fy) {
      return shape(
        data.filter(
          (r) => String(r.studentId) === String(studentId) && r.fy === fy,
        ),
      );
    },
    async listForStudents(_tenantId, studentIds, fy) {
      const ids = new Set(studentIds.map(String));
      const out = new Map();
      for (const r of data)
        if (r.fy === fy && ids.has(String(r.studentId)))
          out.set(String(r.studentId), [
            ...(out.get(String(r.studentId)) ?? []),
            ...shape([r]),
          ]);
      return out;
    },
    async postCarry(_tenantId, toFy, items, { fromFy }) {
      for (const i of items)
        if (
          !data.some(
            (r) =>
              String(r.studentId) === String(i.studentId) &&
              r.fy === toFy &&
              r.fromFy === fromFy &&
              r.head === i.head,
          )
        )
          data.push({
            studentId: i.studentId,
            fy: toFy,
            fromFy,
            head: i.head,
            amountPaise: i.amountPaise,
          });
      return data.filter((r) => r.fy === toFy && r.fromFy === fromFy).length;
    },
    all: () => data,
  };
}
