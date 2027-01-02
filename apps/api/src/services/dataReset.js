import { AuditLog } from "../models/AuditLog.js";
import { AdmissionSettings } from "../models/AdmissionSettings.js";
import { BankAccount } from "../models/BankAccount.js";
import { BonafideCertificate } from "../models/BonafideCertificate.js";
import { CashbookSettings } from "../models/CashbookSettings.js";
import { CertificateRequest } from "../models/CertificateRequest.js";
import { CertificateSettings } from "../models/CertificateSettings.js";
import { ClassSetup } from "../models/ClassSetup.js";
import { Charge } from "../models/Charge.js";
import { Counter } from "../models/Counter.js";
import { Employee } from "../models/Employee.js";
import { EmployeeSalary } from "../models/EmployeeSalary.js";
import { ExpenseHead } from "../models/ExpenseHead.js";
import { PayrollAttendance } from "../models/PayrollAttendance.js";
import { PayrollSettings } from "../models/PayrollSettings.js";
import { PayrollRun } from "../models/PayrollRun.js";
import { PayrollEntry } from "../models/PayrollEntry.js";
import { CasualLeaveOpening } from "../models/CasualLeaveOpening.js";
import { PromotionDecision } from "../models/PromotionDecision.js";
import { PromotionLog } from "../models/PromotionLog.js";
import { PromotionRun } from "../models/PromotionRun.js";
import { PlatformAudit } from "../models/PlatformAudit.js";
import { PlatformUser } from "../models/PlatformUser.js";
import { School } from "../models/School.js";
import { SchoolProfile } from "../models/SchoolProfile.js";
import { SessionYear } from "../models/SessionYear.js";
import { SettingsLock } from "../models/SettingsLock.js";
import { AccessRules } from "../models/AccessRules.js";
import { ClassTeacher } from "../models/ClassTeacher.js";
import { ExpensePayment } from "../models/ExpensePayment.js";
import { ExpenseRefund } from "../models/ExpenseRefund.js";
import { ExpenseReversal } from "../models/ExpenseReversal.js";
import { ExpenseVoucher } from "../models/ExpenseVoucher.js";
import { FeeStructure } from "../models/FeeStructure.js";
import { LedgerEntry } from "../models/LedgerEntry.js";
import { NewAdmission } from "../models/NewAdmission.js";
import { FeeRevision } from "../models/FeeRevision.js";
import { OldFeeAdjustment } from "../models/OldFeeAdjustment.js";
import { AdvanceCarry } from "../models/AdvanceCarry.js";
import { PettyEntry } from "../models/PettyEntry.js";
import { Rebate } from "../models/Rebate.js";
import { RebateHead } from "../models/RebateHead.js";
import { Receipt } from "../models/Receipt.js";
import { ReceiptCancellation } from "../models/ReceiptCancellation.js";
import { ReceiptNote } from "../models/ReceiptNote.js";
import { ReportSettings } from "../models/ReportSettings.js";
import { Student } from "../models/Student.js";
import { TransferCertificate } from "../models/TransferCertificate.js";
import { User } from "../models/User.js";

/**
 * "Make the application new": removes test data before the school starts using it for real.
 * Owner's decisions (2026-10-29): KEEP users and the fee structure / settings; everything else is
 * test data; all numbers restart at 0001; opening balances go back to zero.
 *
 * EVERY model must appear below (a test fails if a new model file is not classified), so a model
 * added later can never be silently left out of, or wrongly swept into, a cleanup.
 *
 *   keep  - left exactly as it is
 *   wipe  - every row of this school is deleted
 *   reset - the row stays, but the listed fields go back to their empty state
 */
export const PLAN = [
  // --- kept
  { name: "User", model: User, action: "keep", why: "logins stay" },
  {
    name: "FeeStructure",
    model: FeeStructure,
    action: "keep",
    why: "fee chart is setup, not test data",
  },
  { name: "ExpenseHead", model: ExpenseHead, action: "keep", why: "setup" },
  {
    name: "School",
    model: School,
    platform: true, // the Owner's data: never in a school's backup, count or cleanup
    action: "keep",
    why: "the Owner's list of schools: platform data, never part of one school's cleanup",
  },
  {
    name: "PlatformUser",
    model: PlatformUser,
    platform: true, // the Owner's data: never in a school's backup, count or cleanup
    action: "keep",
    why: "the Owner's login: platform data",
  },
  {
    name: "PlatformAudit",
    model: PlatformAudit,
    platform: true, // the Owner's data: never in a school's backup, count or cleanup
    action: "keep",
    why: "what the Owner did to which school: platform data, insert-only",
  },
  {
    name: "SchoolProfile",
    model: SchoolProfile,
    action: "keep",
    why: "the school's name, logo and details are setup, not test data",
  },
  {
    name: "Employee",
    model: Employee,
    action: "keep",
    why: "real staff records, typed in by the Admin (not imported test data)",
  },
  {
    name: "PayrollSettings",
    model: PayrollSettings,
    action: "keep",
    why: "monthly payroll rules typed by the Admin",
  },
  {
    name: "PayrollAttendance",
    model: PayrollAttendance,
    action: "keep",
    why: "uploaded staff attendance, needed for payroll",
  },
  {
    name: "PayrollRun",
    model: PayrollRun,
    action: "keep",
    why: "finalised payroll months of real staff",
  },
  {
    name: "PayrollEntry",
    model: PayrollEntry,
    action: "keep",
    why: "approved leave, advances and extras typed by the Admin for real staff",
  },
  {
    name: "CasualLeaveOpening",
    model: CasualLeaveOpening,
    action: "keep",
    why: "opening casual-leave balances typed by the Admin",
  },
  {
    name: "EmployeeSalary",
    model: EmployeeSalary,
    action: "keep",
    why: "salary history of the staff",
  },
  {
    name: "SettingsLock",
    model: SettingsLock,
    action: "keep",
    why: "the Settings PIN stays",
  },
  {
    name: "AccessRules",
    model: AccessRules,
    action: "keep",
    why: "the Admin's access switches stay",
  },
  {
    name: "ClassTeacher",
    model: ClassTeacher,
    action: "keep",
    why: "which staff member is class teacher of each section",
  },
  {
    name: "AdmissionSettings",
    model: AdmissionSettings,
    action: "keep",
    why: "which session admission forms are collected for",
  },
  {
    name: "CertificateSettings",
    model: CertificateSettings,
    action: "keep",
    why: "TC book no. and start Sl. No.",
  },
  {
    name: "ClassSetup",
    model: ClassSetup,
    action: "keep",
    why: "which classes the school runs, their names and sections",
  },
  // --- reset to empty
  {
    name: "CashbookSettings",
    model: CashbookSettings,
    action: "reset",
    set: { transportOpeningPaise: 0, history: [] },
    why: "transport opening balance back to zero (heads and start date stay)",
  },
  {
    name: "ReportSettings",
    model: ReportSettings,
    action: "reset",
    set: { fixedAssetsPaise: 0, capitalPaise: 0, history: [] },
    why: "fixed assets and capital back to zero",
  },
  // --- wiped
  {
    name: "Student",
    model: Student,
    action: "wipe",
    why: "students are re-imported from the real Excel",
  },
  { name: "NewAdmission", model: NewAdmission, action: "wipe" },
  { name: "Charge", model: Charge, action: "wipe" },
  {
    name: "SessionYear",
    model: SessionYear,
    action: "wipe",
    why: "sessions start fresh with the data",
  },
  { name: "OldFeeAdjustment", model: OldFeeAdjustment, action: "wipe" },
  { name: "AdvanceCarry", model: AdvanceCarry, action: "wipe" },
  { name: "FeeRevision", model: FeeRevision, action: "wipe" },
  { name: "Receipt", model: Receipt, action: "wipe" },
  { name: "ReceiptCancellation", model: ReceiptCancellation, action: "wipe" },
  { name: "ReceiptNote", model: ReceiptNote, action: "wipe" },
  { name: "Rebate", model: Rebate, action: "wipe" },
  { name: "RebateHead", model: RebateHead, action: "keep", why: "setup" },
  { name: "PromotionDecision", model: PromotionDecision, action: "wipe" },
  { name: "PromotionLog", model: PromotionLog, action: "wipe" },
  { name: "PromotionRun", model: PromotionRun, action: "wipe" },
  { name: "ExpenseVoucher", model: ExpenseVoucher, action: "wipe" },
  { name: "ExpensePayment", model: ExpensePayment, action: "wipe" },
  { name: "ExpenseRefund", model: ExpenseRefund, action: "wipe" },
  { name: "ExpenseReversal", model: ExpenseReversal, action: "wipe" },
  { name: "PettyEntry", model: PettyEntry, action: "wipe" },
  {
    name: "LedgerEntry",
    model: LedgerEntry,
    action: "wipe",
    why: "includes the DEMO opening balances (cash, banks, petty)",
  },
  { name: "TransferCertificate", model: TransferCertificate, action: "wipe" },
  { name: "BonafideCertificate", model: BonafideCertificate, action: "wipe" },
  { name: "CertificateRequest", model: CertificateRequest, action: "wipe" },
  {
    name: "Counter",
    model: Counter,
    action: "wipe",
    why: "receipt / voucher / petty / Bonafide numbers restart at 0001",
  },
  {
    name: "AuditLog",
    model: AuditLog,
    action: "wipe",
    why: "test history; ONE entry recording this cleanup is written afterwards",
  },
  {
    name: "BankAccount",
    model: BankAccount,
    action: "wipe",
    filter: { name: { $regex: "\\(DEMO\\)", $options: "i" } },
    why: 'only banks whose name contains "(DEMO)"; real bank accounts stay',
  },
];

export const CONFIRM_PHRASE = "DELETE ALL TEST DATA";

/** Reads the command line: --wipe, --db=NAME, --phrase="..." . */
export function parseArgs(argv) {
  const out = { wipe: false, db: undefined, phrase: undefined };
  for (const a of argv) {
    if (a === "--wipe") out.wipe = true;
    else if (a.startsWith("--db=")) out.db = a.slice(5);
    else if (a.startsWith("--phrase=")) out.phrase = a.slice(9);
  }
  return out;
}

/**
 * Returns a plain-language reason why a REAL wipe must not run, or null when every guard passed.
 * Four guards: an env switch that is meant to be removed after the cleanup, --wipe itself, the
 * exact database name, and the exact confirmation phrase. A dry run needs none of them.
 */
export function wipeBlockedReason({ args, env, dbName }) {
  if (env.ALLOW_DATA_RESET !== "yes")
    return "ALLOW_DATA_RESET=yes is not set. Set it only for this cleanup and remove it afterwards.";
  if (args.db !== dbName)
    return `--db must be the exact database name in use (${dbName}). You typed: ${args.db ?? "nothing"}.`;
  if (args.phrase !== CONFIRM_PHRASE)
    return `--phrase must be exactly: ${CONFIRM_PHRASE}`;
  return null;
}

const scope = (tenantId, step) => ({ tenantId, ...(step.filter ?? {}) });

/** How many rows each step would touch. Changes nothing. */
export async function countPlan(tenantId, plan = PLAN) {
  const rows = [];
  for (const step of plan.filter((p) => !p.platform)) {
    const n = await step.model.collection.countDocuments(scope(tenantId, step));
    rows.push({
      name: step.name,
      action: step.action,
      count: n,
      why: step.why,
    });
  }
  return rows;
}

/**
 * Does the cleanup. Uses the raw collections on purpose: the models refuse delete / update of
 * receipts and audit entries (that protection is the point of the system), and this one-time
 * pre-launch cleanup is the only place allowed to go around it. Then writes ONE audit entry that
 * says what was removed, by whom and why, so the new audit log does not start unexplained.
 */
export async function runWipe(
  tenantId,
  {
    by,
    plan = PLAN,
    role = "system",
    entityId = "pre-launch-cleanup",
    reason = "Pre-launch cleanup: all test data removed, numbers restarted, opening balances zeroed",
  } = {},
) {
  const before = await countPlan(tenantId, plan);
  const removed = {};
  const reset = [];
  for (const step of plan.filter((p) => !p.platform)) {
    if (step.action === "wipe") {
      const r = await step.model.collection.deleteMany(scope(tenantId, step));
      removed[step.name] = r.deletedCount;
    } else if (step.action === "reset") {
      const r = await step.model.collection.updateMany(
        { tenantId },
        { $set: step.set },
      );
      if (r.matchedCount > 0) reset.push(step.name);
    }
  }
  await AuditLog.create({
    tenantId,
    userId: by ?? "data-reset-script",
    userRole: role,
    action: "delete",
    entity: "system_data",
    entityId,
    reason,
    newValue: { removed, reset },
    at: new Date(),
  });
  return { before, removed, reset };
}
