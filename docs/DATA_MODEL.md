# Data model

Every collection has `tenantId` (the school). Every query filters on it.
Last updated: 2026-12-12

## 1. Existing main entities (from the repo file list)

| Entity                                                                            | Purpose                                                                          | Notes                                              |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------- |
| School, SchoolProfile                                                             | School and letterhead                                                            | One per tenant                                     |
| User                                                                              | School login record                                                              | Links to Firebase by `firebaseUid`                 |
| PlatformUser, PlatformAudit                                                       | Owner account and Owner audit                                                    | Separate from school data                          |
| SessionYear                                                                       | Academic session                                                                 | June to March                                      |
| ClassSetup                                                                        | Classes, sections, streams                                                       |                                                    |
| Student                                                                           | One student. Unique admission number per school. Encrypted: aadhaar, bankAccount | Inactive instead of deleted                        |
| NewAdmission, AdmissionSettings                                                   | Admission forms and settings                                                     |                                                    |
| FeeStructure, FeeRevision, Charge                                                 | Fee heads and structures per class                                               | No mid-session change                              |
| OldFeeAdjustment                                                                  | Carry-forward dues                                                               | Two heads                                          |
| Rebate, RebateHead                                                                | Rebates and concessions                                                          | Admin only                                         |
| Receipt                                                                           | Receipt header and lines                                                         | Immutable                                          |
| ReceiptCancellation                                                               | Cancellation requests and decisions                                              | Keep                                               |
| Counter                                                                           | Atomic counters (receipts, TC, etc.)                                             | Per FY                                             |
| BankAccount                                                                       | School bank accounts                                                             | One or more                                        |
| CashbookSettings                                                                  | Cashbook settings                                                                |                                                    |
| ExpenseHead, ExpenseVoucher, ExpensePayment, ExpenseReversal                      | Expenses                                                                         | Direct, no approval                                |
| PettyEntry                                                                        | Petty cash                                                                       |                                                    |
| LedgerEntry                                                                       | Double-entry lines                                                               | Basis of the books                                 |
| Employee                                                                          | Staff. Unique empCode. Encrypted: aadhaar, pan, bankAccount                      | Left, not deleted                                  |
| EmployeeSalary                                                                    | Salary history                                                                   |                                                    |
| PayrollRun, PayrollEntry, PayrollAttendance, PayrollSettings                      | Payroll                                                                          | Approval flow to change                            |
| PromotionRun, PromotionDecision, PromotionLog                                     | Promotion                                                                        |                                                    |
| TransferCertificate, BonafideCertificate, CertificateRequest, CertificateSettings | Certificates                                                                     | Request model may be unused after approvals change |
| AuditLog                                                                          | Append-only audit                                                                |                                                    |
| SettingsLock                                                                      | Locks school settings after use                                                  |                                                    |

## 2. Proposed changes (not built yet)

| Change                                                                               | Where                              | Why                                       |
| ------------------------------------------------------------------------------------ | ---------------------------------- | ----------------------------------------- |
| Add `accountant`, `teacher` to roles                                                 | `packages/shared` roles, User enum | New roles                                 |
| `User.employeeId` (optional, links to Employee)                                      | User                               | Teacher scope and staff link              |
| `ClassSetup.sections[].classTeacherEmployeeId`                                       | ClassSetup                         | Teacher's own classes                     |
| `Student.photo` (storage reference)                                                  | Student                            | Teacher photo edit. Storage decision open |
| `PayrollRun.status`: draft, sent, approved, rejected, paid                           | PayrollRun                         | Approval before payment                   |
| `PayrollRun.approvedBy`, `approvedAt`, `rejectReason`                                | PayrollRun                         | Audit of approval                         |
| `PayrollPayment` (if separate from run)                                              | New                                | Record payment after approval (OPEN)      |
| `Licence` (plan, student limit, expiry, history)                                     | School or new                      | Licence rules                             |
| `ReceiptCancellation.requestedBy`, `decidedBy` (roles: cashier or accountant, admin) | ReceiptCancellation                | Request and decision audit                |

Check each against the current file before changing. Remove `CertificateRequest` only after the approvals removal is merged and verified.

## 3. Rules for all entities

- Financial records are never hard-deleted. Corrections are reversals.
- Money stored as integer paise.
- Dates stored in UTC.
- Each entity has `createdAt`, `updatedAt`, and the user who created or changed it (where it matters).
- Indexes: `tenantId` first, then the lookup fields.
- Sensitive fields encrypted (Aadhaar, PAN, bank account).

## 4. Migration rules

- Every schema change is a migration script, dry run first, with a backup taken before `--apply`.
- Old records keep working (legacy statuses stay readable).
- Migration results are written to the audit log.
