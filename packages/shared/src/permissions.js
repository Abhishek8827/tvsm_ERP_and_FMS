/**
 * THE permission map (docs/ROLES.md section 4). One place says which role may do what.
 * Routes check it through `requirePermission(name)`; the menu reads it too, so the screen and
 * the server cannot disagree. Unknown role or unknown permission: refused, never a fallback.
 *
 * Today's behaviour is kept unless the owner decided otherwise. Where docs/ROLES.md already
 * gives the Accountant a right, the Accountant gets the READ side now; the WRITE side comes with
 * its phase (P3 expenses and cash, P4 cancellation requests, P5 payroll) and is marked below.
 * The Teacher holds nothing yet: Teacher rights arrive with P2 (own classes only).
 */
const A = "admin";
const P = "principal";
const C = "cashier";
const AC = "accountant";
const T = "teacher";

export const PERMISSIONS = {
  // ---- Everyone signed in at school
  "school.view": [A, P, C, AC, T], // school name and logo for headers and prints
  "school.manage": [A],
  // ---- Dashboard
  "dashboard.overview": [A, P, AC],
  "dashboard.collection": [A, P, C, AC],
  "dashboard.fee-summary": [A, P, AC],
  "search.use": [A, P, C],
  // ---- Fee collection and receipts
  "receipt.collect": [A, C],
  "receipt.view": [A, P, C, AC], // list and open a receipt
  "receipt.reprint": [A, C],
  "receipt.export": [A, AC],
  "receipt.cancel": [A, C, AC], // owner 2026-12-28: direct, same day only, no approval
  "receipt.note": [A], // owner 2027-01-01: Admin adds a correction note to a wrong receipt of an earlier day
  "receipt.import": [A],
  "dues.view": [A, P, C], // the "what is due" helper on the collect screen
  "banks.options": [A, P, C, AC], // bank names for cheque and UPI entries
  // ---- Students, classes, admissions
  "student.read": [A, P, C],
  "student.write": [A], // add and edit one student. Cashier: only if the school switches it on (ACCESS_RULES)
  "student.delete": [A], // bulk delete: never switchable
  "student.import": [A],
  "student.fee.view": [A, P, C, AC], // fee details, ledger, old-fee lines of one student
  "student.feeplan.write": [A],
  "student.oldfee.write": [A],
  "class.view": [A, P, C, AC],
  "class.manage": [A],
  "admission.view": [A, P, C],
  "admission.enter": [A, C],
  "admission.decide": [A],
  "admission.settings": [A],
  "promotion.view": [A, P],
  "promotion.manage": [A],
  "session.view": [A, P],
  "session.close": [A],
  // ---- Fee structure, fees database, rebates, transport
  "feestructure.view": [A, P, C, AC],
  "feestructure.manage": [A],
  "feesdb.view": [A, P, C, AC],
  "feesdb.export": [A, P],
  "rebate.view": [A, P],
  "rebate.manage": [A],
  "transport.view": [A, P, C, AC],
  "transport.manage": [A],
  // ---- Teacher (own class only, through the /api/teacher routes: the class comes from the server)
  "teacher.view": [T], // own class list, one student, fee amounts (read-only)
  "teacher.student.edit": [T], // only TEACHER_EDIT_FIELDS
  // ---- Certificates
  "certificate.view": [A, P, C],
  "certificate.manage": [A],
  // ---- Accounts: cash, bank, expenses (read now; the Accountant's writes are P3)
  "accounts.view": [A, P, AC],
  "money.opening.set": [A],
  "bank.manage": [A],
  "expensehead.manage": [A],
  "expense.write": [A, AC], // P3: Accountant (direct)
  "expense.amount.edit": [A], // owner 2026-12-24: only the Admin changes a voucher amount (nothing paid yet)
  "petty.write": [A, AC],
  "transfer.write": [A, AC], // deposit to bank
  "cashbook.view": [A, P, AC], // not the Cashier (owner, 2026-12-13)
  "cashbook.manage": [A],
  "report.view": [A, P, AC],
  "report.manage": [A],
  "audit.view": [A, P, AC],
  // ---- Staff and payroll
  "employee.read": [A, P, AC], // Accountant: view only (OPEN item 5, default from ROLES.md)
  "employee.write": [A],
  "payroll.read": [A, P, AC], // includes the Excel payroll sheet
  "payroll.write": [A, AC], // owner 2026-12-28: Accountant prepares and finalises, no approval step
  "payroll.reopen": [A], // unlocking a finalised month stays with the Admin (reason required)
  // ---- Administration
  "user.manage": [A],
  "backup.manage": [A],
  "settingslock.manage": [A],
  "system.hardreset": [A],
  "access.manage": [A], // the Access control switches
};

export const PERMISSION_NAMES = Object.keys(PERMISSIONS);

/** True only when the role is listed for the permission. Unknown role or permission: false. */
export function can(role, permission) {
  return PERMISSIONS[permission]?.includes(role) === true;
}
export const rolesWith = (permission) => PERMISSIONS[permission] ?? [];

/**
 * Access switches (P1b). The Admin of each school can give one extra right to one role, or take it
 * away again. Only the pairs listed here can be switched: nothing money-critical (receipt cancel,
 * cashbook, payroll approval) and never for the Admin or the Principal. A switch can only ADD a
 * right to the role named in the rule; it never removes a right the map already gives.
 */
export const ACCESS_RULES = [
  {
    key: "cashier.student.write",
    role: C,
    permission: "student.write",
    label: "Cashier can add and edit students",
  },
  {
    key: "accountant.employee.write",
    role: AC,
    permission: "employee.write",
    label: "Accountant can edit staff records",
  },
  {
    key: "accountant.transport.manage",
    role: AC,
    permission: "transport.manage",
    label: "Accountant can edit transport settings",
  },
];

export const ACCESS_RULE_KEYS = ACCESS_RULES.map((r) => r.key);

/** `can`, plus the switches that are ON for the school (a list of rule keys). */
export function canWith(role, permission, enabledKeys = []) {
  if (can(role, permission)) return true;
  return ACCESS_RULES.some(
    (r) =>
      r.role === role &&
      r.permission === permission &&
      enabledKeys.includes(r.key),
  );
}

/** The only student fields a Teacher may change (docs/ROLES.md section 3). Photo comes with P8. */
export const TEACHER_EDIT_FIELDS = [
  "name",
  "fatherName",
  "motherName",
  "contactNo",
  "address",
];

/** Student fields only the Admin may change. A Cashier with the student-edit switch on may not. */
export const ADMIN_ONLY_STUDENT_FIELDS = [
  "status",
  "inactiveReason",
  "feeStartSession",
];
