/**
 * Year-end close: the pure rules (no database). Everything that decides money lives here so it can be
 * tested without Mongo.
 *
 * What carries: for each student, the UNPAID school amount and the UNPAID bus amount of the closing
 * year (old fees imported + this year's unpaid months + admission/form, after payments and rebates)
 * become ONE Old Fee each in the next year (head old_fees / transport_old, period 'opening').
 * The unpaid LATE FEE is not carried (owner's decision): it stays on the closed year and is only
 * reported as a number.
 */

/** "2026-27" -> "2027-28". */
export function nextFy(fy) {
  const m = /^(\d{4})-(\d{2})$/.exec(fy);
  if (!m) throw new Error(`Invalid financial year: ${fy}`);
  const start = Number(m[1]) + 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export const fyStartYear = (fy) => Number(fy.slice(0, 4));
/** Last day of the year: 31 March, as an IST date string. */
export const fyEndDate = (fy) => `${fyStartYear(fy) + 1}-03-31`;
/** First day of the year: 1 April. */
export const fyStartDate = (fy) => `${fyStartYear(fy)}-04-01`;
/** The day after the last day (1 April of the next year). */
export const dayAfterFy = (fy) => `${fyStartYear(fy) + 1}-04-01`;

/**
 * rows: from buildFeeRows (school.outstandingPaise, transport.outstandingPaise, lateFeePaise, status).
 * Returns the Old Fee charges to write into the next year plus the totals shown before closing.
 */
export function buildCarry({ rows, toFy }) {
  const dueDate = fyStartDate(toFy);
  const items = [];
  let schoolCarryPaise = 0;
  let transportCarryPaise = 0;
  let lateFeeDroppedPaise = 0;
  const carried = new Set();
  const byStatus = {};
  for (const r of rows) {
    lateFeeDroppedPaise += Math.max(0, r.lateFeePaise ?? 0);
    const school = Math.max(0, r.school?.outstandingPaise ?? 0);
    const bus = Math.max(0, r.transport?.outstandingPaise ?? 0);
    if (school > 0) {
      items.push({
        studentId: r.id,
        head: 'old_fees',
        period: 'opening',
        dueDate,
        amountPaise: school,
      });
      schoolCarryPaise += school;
    }
    if (bus > 0) {
      items.push({
        studentId: r.id,
        head: 'transport_old',
        period: 'opening',
        dueDate,
        amountPaise: bus,
      });
      transportCarryPaise += bus;
    }
    if (school > 0 || bus > 0) {
      carried.add(r.id);
      const s = r.status ?? 'unknown';
      byStatus[s] = (byStatus[s] ?? 0) + 1;
    }
  }
  return {
    items,
    totals: {
      students: carried.size,
      schoolCarryPaise,
      transportCarryPaise,
      lateFeeDroppedPaise,
      carryCharges: items.length,
      byStatus,
    },
  };
}

/**
 * The pre-close checklist. Every item must be ok before the close button works.
 * input: { fy, today, sessions, backupAgeHours, pendingCancellations, pendingVouchers, hasNextStructure }
 */
export function closeChecks({
  fy,
  today,
  openFys,
  backupAgeHours,
  pendingCancellations,
  pendingVouchers,
  hasNextStructure,
  endDayClosed,
  carryConflicts,
}) {
  const end = fyEndDate(fy);
  const oldestOpen = [...openFys].sort()[0];
  return [
    {
      key: 'oldest',
      label: 'This is the oldest open session',
      ok: oldestOpen === fy,
      detail: oldestOpen === fy ? '' : `Close ${oldestOpen} first.`,
    },
    {
      key: 'date',
      label: `The year has ended (on or after 31 March ${fyStartYear(fy) + 1})`,
      ok: today >= end,
      detail: today >= end ? '' : `Closing opens on ${end}.`,
    },
    {
      key: 'dayclose',
      label: `The day closing of 31 March ${fyStartYear(fy) + 1} is done`,
      ok: endDayClosed === true,
      detail: endDayClosed === true ? '' : `Close the day ${end} in Day Close first.`,
    },
    {
      key: 'backup',
      label: 'A backup was taken in the last 24 hours',
      ok: backupAgeHours !== null && backupAgeHours <= 24,
      detail:
        backupAgeHours === null
          ? 'No backup has been taken yet. Take one in System Settings.'
          : backupAgeHours > 24
            ? 'The last backup is older than 24 hours. Take a fresh one.'
            : '',
    },
    {
      key: 'cancellations',
      label: 'No receipt cancellation is waiting for a decision',
      ok: pendingCancellations === 0,
      detail: pendingCancellations ? `${pendingCancellations} waiting.` : '',
    },
    {
      key: 'vouchers',
      label: 'No expense voucher is waiting for approval',
      ok: pendingVouchers === 0,
      detail: pendingVouchers ? `${pendingVouchers} waiting.` : '',
    },
    {
      key: 'structure',
      label: `The fee structure for ${nextFy(fy)} is ready`,
      ok: hasNextStructure,
      detail: hasNextStructure ? '' : `Set up the ${nextFy(fy)} fee structure first.`,
    },
    {
      key: 'conflicts',
      label: `No Old Fee for ${nextFy(fy)} was entered by hand for a student who carries forward`,
      ok: carryConflicts === 0,
      detail: carryConflicts
        ? `${carryConflicts} student(s) already have an Old Fee in ${nextFy(fy)}. Ask for help before closing.`
        : '',
    },
  ];
}
