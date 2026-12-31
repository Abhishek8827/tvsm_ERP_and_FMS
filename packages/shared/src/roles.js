import { z } from "zod";
import { rolesWith } from "./permissions.js";
/** One role per account (confirmed). Separate accounts for separate roles. */
export const ROLES = ["admin", "principal", "cashier", "accountant", "teacher"];
/** Roles the Admin may give to a new login. A Teacher login must also be linked to a staff record. */
export const ASSIGNABLE_ROLES = ROLES;
/** The platform Owner: not a school role, so not in ROLES. Has only the Owner panel. */
export const OWNER_ROLE = "owner";
/** The School ID the Owner types at sign-in. No school may use it. */
export const OWNER_SCHOOL_ID = "00001";
export const roleSchema = z.enum(ROLES);
/**
 * Role-based navigation matches the Figma sidebars:
 *  Cashier:   Dashboard, Collect Fee, Receipts, Students (no Petty Cash, no Bank & Cash)
 *  Principal: read-only (no approvals since 2026-10-31): Dashboard, Rebates (view), Reports, Students, Expenses, Petty Cash, Bank & Cash, Audit Log
 *  Admin:     Dashboard, Approvals (Cashier cancellation requests), Students, Fee Structure, Fees & Receipts, Fees Database, Rebates, Expenses,
 *             Petty Cash, Bank & Cash, Reports, TC & Bonafide, Data Import, Users & Settings, Audit Log
 * Server-side RBAC (Step 2) is the real enforcement; this only drives the UI.
 */
const RAW_NAV_ITEMS = [
  {
    key: "dashboard",
    label: "Dashboard",
    path: "/",
    roles: ROLES,
    availableFromStep: 1,
  },
  {
    key: "my-class",
    label: "My Class",
    path: "/my-class",
    permission: "teacher.view",
    availableFromStep: 6,
  },
  {
    key: "session",
    group: "administration",
    label: "Session",
    path: "/session",
    permission: "session.view",
    availableFromStep: 12,
  },
  {
    key: "promotion",
    group: "administration",
    label: "Promotion",
    path: "/promotion",
    permission: "promotion.view",
    availableFromStep: 12,
  },
  {
    key: "approvals",
    label: "Approvals",
    path: "/approvals",
    permission: "certificate.manage",
    availableFromStep: 8,
  },
  {
    key: "collect-fee",
    group: "fees",
    label: "Collect Fee",
    path: "/collect-fee",
    permission: "receipt.collect",
    availableFromStep: 4,
  },
  {
    key: "receipts",
    group: "fees",
    label: "Receipts",
    path: "/receipts",
    roles: ["cashier"],
    availableFromStep: 5,
  },
  {
    key: "fees-receipts",
    group: "fees",
    label: "Fees & Receipts",
    path: "/fees-receipts",
    permission: "receipt.export",
    availableFromStep: 5,
  },
  {
    key: "fees-database",
    group: "fees",
    label: "Fees Database",
    path: "/fees-database",
    // Everyone can LOOK; the Cashier sees it read-only (no export, no changes).
    permission: "feesdb.view",
    availableFromStep: 6,
  },
  {
    key: "rebates",
    group: "fees",
    label: "Rebate & Concession",
    path: "/rebates",
    // Admin gives, imports and reverses; the Principal can look and export. Not for the Cashier.
    permission: "rebate.view",
    availableFromStep: 8,
  },
  {
    key: "transport",
    group: "fees",
    label: "Transport Fees",
    path: "/transport",
    // Everyone can look (the Cashier needs it at the counter); only the Admin changes it.
    permission: "transport.view",
    availableFromStep: 8,
  },
  {
    key: "students",
    group: "students",
    label: "Student Directory",
    path: "/students",
    permission: "student.read",
    availableFromStep: 3,
  },
  {
    key: "new-admissions",
    group: "admissions",
    label: "New Admissions",
    path: "/new-admissions",
    // Admin and Cashier enter forms and collect fees; only the Admin decides. Principal can look.
    permission: "admission.view",
    availableFromStep: 12,
  },
  {
    key: "transfer-certificate",
    group: "students",
    label: "Transfer Certificate",
    path: "/transfer-certificate",
    permission: "certificate.view",
    availableFromStep: 8,
  },
  {
    key: "bonafide-certificate",
    group: "students",
    label: "Bonafide Certificate",
    path: "/bonafide-certificate",
    permission: "certificate.view",
    availableFromStep: 8,
  },
  // Examination Module: planned, not built yet. Each page says "Coming soon".
  {
    key: "marks-entry",
    group: "examination",
    label: "Marks Entry",
    path: "/examination/marks",
    roles: ["admin", "principal"],
    availableFromStep: null,
    soon: true,
  },
  {
    key: "admit-cards",
    group: "examination",
    label: "Admit Cards",
    path: "/examination/admit-cards",
    roles: ["admin", "principal"],
    availableFromStep: null,
    soon: true,
  },
  {
    key: "results",
    group: "examination",
    label: "Results",
    path: "/examination/results",
    roles: ["admin", "principal"],
    availableFromStep: null,
    soon: true,
  },
  // Planned modules: the link shows "(Soon)" and opens a Coming soon page.
  {
    key: "attendance",
    group: "students",
    label: "Attendance Management",
    path: "/attendance",
    roles: ["admin", "principal"],
    availableFromStep: null,
    soon: true,
  },
  {
    key: "timetable",
    group: "examination",
    label: "Time Table",
    path: "/examination/time-table",
    roles: ["admin", "principal"],
    availableFromStep: null,
    soon: true,
  },
  {
    key: "employees",
    group: "staff",
    label: "Employee Management",
    path: "/employees",
    permission: "employee.read",
    availableFromStep: 12,
  },
  {
    key: "payroll",
    group: "staff",
    label: "Staff & Payroll Management",
    path: "/payroll",
    permission: "payroll.read",
    availableFromStep: 13,
  },
  {
    key: "cashbook",
    group: "money",
    label: "Cashbook",
    path: "/cashbook",
    // The school's daily notebook as a report. Everyone can look; only the Admin edits settings.
    permission: "cashbook.view",
    availableFromStep: 8,
  },
  {
    key: "expense-vouchers",
    group: "money",
    label: "Expense Vouchers",
    path: "/expense-vouchers",
    // Admin makes vouchers and reversal requests; the Principal views. The Cashier has no expense screen.
    permission: "accounts.view",
    availableFromStep: 6,
  },
  {
    key: "payments",
    group: "money",
    label: "Payments",
    path: "/payments",
    // Payments made against expense vouchers. Same access as the vouchers.
    permission: "accounts.view",
    availableFromStep: 6,
  },
  {
    key: "petty-cash",
    group: "money",
    label: "Petty Cash",
    path: "/petty-cash",
    // The Cashier has no petty cash screen (removed 2026-10-29).
    permission: "accounts.view",
    availableFromStep: 6,
  },
  {
    key: "bank-cash",
    group: "money",
    label: "Bank & Cash",
    path: "/bank-cash",
    // The Cashier has no Bank & Cash screen and no PIN (removed 2026-10-29).
    permission: "accounts.view",
    availableFromStep: 6,
  },
  {
    key: "reports",
    group: "reports",
    label: "MIS",
    path: "/reports",
    permission: "report.view",
    availableFromStep: 12,
  },
  {
    key: "audit-log",
    group: "reports",
    label: "Audit Trail",
    path: "/audit-log",
    permission: "audit.view",
    availableFromStep: 12,
  },
  {
    key: "classes",
    group: "administration",
    label: "Classes & Sections",
    path: "/classes",
    permission: "class.manage",
    availableFromStep: 3,
  },
  {
    key: "fee-structure",
    group: "administration",
    label: "Fee Structure",
    path: "/fee-structure",
    // Cashier and Principal can only LOOK at the chart; only Admin can change it.
    permission: "feestructure.view",
    availableFromStep: 3,
  },
  {
    key: "data-import",
    group: "administration",
    label: "Data Import",
    path: "/data-import",
    permission: "student.import",
    availableFromStep: 3,
  },
  {
    key: "users-settings",
    group: "administration",
    label: "Users & Permissions",
    path: "/users-settings",
    permission: "user.manage",
    availableFromStep: 6,
  },
  {
    key: "access-control",
    group: "administration",
    label: "Access control",
    path: "/access-control",
    permission: "access.manage",
    availableFromStep: 6,
  },
  {
    key: "system-settings",
    group: "system",
    label: "System Settings",
    path: "/system-settings",
    // Backup & Restore and other system-wide settings. Admin only.
    permission: "backup.manage",
    availableFromStep: 12,
  },
];
/** Every item with its roles taken from the permission map (items without a permission list roles by hand). */
export const NAV_ITEMS = RAW_NAV_ITEMS.map((i) =>
  i.permission ? { ...i, roles: rolesWith(i.permission) } : i,
);
/** Sidebar categories, in the order they appear. Items without a group (Dashboard, Approvals) stand alone. */
export const NAV_GROUPS = [
  { key: "fees", label: "Fee Management" },
  { key: "admissions", label: "Admission Management", alwaysCategory: true },
  { key: "students", label: "Student Management" },
  { key: "examination", label: "Examination Module" },
  { key: "staff", label: "Staff & HR" },
  { key: "money", label: "Accounts & Finance" },
  { key: "reports", label: "Reports & Audit" },
  { key: "administration", label: "Administration" },
  { key: "system", label: "System Settings" },
];

export function navForRole(role) {
  return NAV_ITEMS.filter((item) => item.roles.includes(role));
}

/**
 * The sidebar for one role: standalone links and collapsible categories, in order. A category that
 * would hold only one link for this role is shown as a plain link (a dropdown of one is pointless).
 */
export function navLayoutForRole(role) {
  const items = navForRole(role);
  const out = [];
  for (const item of items.filter((i) => !i.group))
    out.push({ type: "link", item });
  for (const g of NAV_GROUPS) {
    const inGroup = items.filter((i) => i.group === g.key);
    if (inGroup.length === 1 && !g.alwaysCategory)
      out.push({ type: "link", item: inGroup[0] });
    else if (inGroup.length >= 1)
      out.push({ type: "group", key: g.key, label: g.label, items: inGroup });
  }
  return out;
}

/**
 * The phone's bottom bar: the pages each role uses most, in the order shown. Only pages the
 * person's own sidebar contains are used, so this never gives access; it only picks a shortcut.
 * If fewer than `max` of these are available, the rest are filled from the sidebar order.
 */
export const BOTTOM_NAV_PRIORITY = {
  admin: ["dashboard", "collect-fee", "students", "reports"],
  principal: ["dashboard", "students", "reports", "fees-receipts"],
  cashier: ["dashboard", "collect-fee", "receipts", "students"],
  accountant: ["dashboard", "fees-receipts", "expense-vouchers", "cashbook"],
  teacher: ["dashboard", "my-class", "students"],
};

/** Which page keys go in the bottom bar. `availableKeys` is the role's sidebar, in sidebar order. */
export function bottomNavKeys(role, availableKeys, max = 4) {
  const wanted = (BOTTOM_NAV_PRIORITY[role] ?? []).filter((k) =>
    availableKeys.includes(k),
  );
  const rest = availableKeys.filter((k) => !wanted.includes(k));
  return [...wanted, ...rest].slice(0, max);
}
