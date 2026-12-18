/**
 * Advance carried into `fy` from the closed year, as the fee engine wants it:
 * [{ head, amount }]. One place, so every screen that works out dues reads it the same way.
 */
export async function advancesFor(deps, tenantId, studentId, fy) {
  return deps.advanceStore.listForStudent(tenantId, studentId, fy);
}
