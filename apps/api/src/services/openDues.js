import { AppError } from "../utils/errors.js";
import { studentDues } from "./certificates.js";

/**
 * B9: from 1 April every screen reads the new year. Until the old year is closed, its unpaid
 * fees are not yet Old Fees of the new year, so the new year's figures look clean. This finds
 * them. A year counts until it is marked closed (a close that is half way still counts).
 */
export async function unclosedYears(deps, tenantId, years, currentFy) {
  const older = years.filter((fy) => fy < currentFy);
  if (!older.length) return [];
  const rows = await deps.sessionStore.list(tenantId);
  const closed = new Set(
    rows.filter((s) => s.status === "closed").map((s) => s.fy),
  );
  return older.filter((fy) => !closed.has(fy)).sort();
}

/** [{ fy, duePaise }] for every older year, not yet closed, in which the student still owes. */
export async function olderOpenDues({
  deps,
  tenantId,
  student,
  currentFy,
  asOf,
}) {
  const years = await deps.chargeStore.yearsForStudent(tenantId, student._id);
  const open = await unclosedYears(deps, tenantId, years, currentFy);
  const out = [];
  for (const fy of open) {
    const dues = await studentDues({ deps, tenantId, student, fy, asOf });
    if (dues.totals.outstanding > 0)
      out.push({ fy, duePaise: dues.totals.outstanding });
  }
  return out;
}

export function oldYearOpenError(older) {
  const list = older.map((o) => o.fy).join(", ");
  return new AppError(
    "OLD_YEAR_OPEN",
    409,
    `Fees of ${list} are unpaid and that year is not closed. Close ${older[0].fy} first (Session page).`,
  );
}
