/** What an inactive student's reason is called on screen. */
export const INACTIVE_REASONS = [
  { value: 'left_with_tc', label: 'Left with TC' },
  { value: 'left_without_tc', label: 'Left without TC' },
  { value: 'passed_out', label: 'Passed out' },
];
/** "Left 12 Nov 2026" or '' when the student left before dates were recorded. */
export const leftOn = (leftAt) =>
  leftAt
    ? `Left ${new Date(leftAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}`
    : '';
export const inactiveLabel = (reason) =>
  INACTIVE_REASONS.find((r) => r.value === reason)?.label ?? 'Inactive';
