# Data model

Every collection has `tenantId` (the school). Every query filters on it.
Last updated: 2026-12-13

## 1. Existing main entities (from the repo file list)

| Entity                                                                            | Purpose                                                                          | Notes                                                                                                                                                                                 |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| School, SchoolProfile                                                             | School and letterhead                                                            | One per tenant                                                                                                                                                                        |
| User                                                                              | School login record                                                              | Links to Firebase by `firebaseUid`                                                                                                                                                    |
| PlatformUser, PlatformAudit                                                       | Owner account and Owner audit                                                    | Separate from school data. Owner audit actions now include create_owner, update_owner, suspend_owner, reactivate_owner, reset_owner_password, delete_owner (email only, never values) |
| SessionYear                                                                       | Academic session                                                                 | June to March                                                                                                                                                                         |
| ClassSetup                                                                        | Classes, sections, streams                                                       |                                                                                                                                                                                       |
| Student                                                                           | One student. Unique admission number per school. Encrypted: aadhaar, bankAccount | Inactive instead of deleted                                                                                                                                                           |
| NewAdmission, AdmissionSettings                                                   | Admission forms and settings                                                     |                                                                                                                                                                                       |
| FeeStructure, FeeRevision, Charge                                                 | Fee heads and structures per class                                               | Draft until finalized, then locked                                                                                                                                                    |
| OldFeeAdjustment                                                                  | Carry-forward dues                                                               | Two heads                                                                                                                                                                             |
| AdvanceCarry                                                                      | Unused advance carried into the next year (tuition, transport, any_school/bus)   | Insert-only, not money received                                                                                                                                                       |
| Rebate, RebateHead                                                                | Rebates and concessions                                                          | Cashier enters, Admin approves                                                                                                                                                        |
| Receipt                                                                           | Receipt header and lines                                                         | Immutable                                                                                                                                                                             |
| ReceiptCancellation                                                               | Cancellation requests and decisions                                              | Keep                                                                                                                                                                                  |
| Counter                                                                           | Atomic counters (receipts, TC, etc.)                                             | Per FY                                                                                                                                                                                |
| BankAccount                                                                       | School bank accounts                                                             | One or more                                                                                                                                                                           |
| CashbookSettings                                                                  | Cashbook settings                                                                |                                                                                                                                                                                       |
| ExpenseHead, ExpenseVoucher, ExpensePayment, ExpenseReversal                      | Expenses                                                                         | Direct, no approval                                                                                                                                                                   |
| PettyEntry                                                                        | Petty cash                                                                       |                                                                                                                                                                                       |
| LedgerEntry                                                                       | Double-entry lines                                                               | Basis of the books                                                                                                                                                                    |
| Employee                                                                          | Staff. Unique empCode. Encrypted: aadhaar, pan, bankAccount                      | Left, not deleted                                                                                                                                                                     |
| EmployeeSalary                                                                    | Salary history                                                                   |                                                                                                                                                                                       |
| PayrollRun, PayrollEntry, PayrollAttendance, PayrollSettings                      | Payroll                                                                          | Approval flow to change                                                                                                                                                               |
| PromotionRun, PromotionDecision, PromotionLog                                     | Promotion                                                                        |                                                                                                                                                                                       |
| TransferCertificate, BonafideCertificate, CertificateRequest, CertificateSettings | Certificates                                                                     | Request model may be unused after approvals change                                                                                                                                    |
| AuditLog                                                                          | Append-only audit                                                                |                                                                                                                                                                                       |
| SettingsLock                                                                      | Locks school settings after use                                                  |                                                                                                                                                                                       |

`Student.feeStartSession` (for example `2027-28`) is set only for a next-year admission. Empty means billed as usual, so old records need no migration.

## 2. Proposed changes (not built yet)

| Change                                                                                                                                          | Where                              | Why                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ----------------------------------------- |
| Add `accountant`, `teacher` to roles                                                                                                            | `packages/shared` roles, User enum | New roles                                 |
| `User.employeeId` (optional, links to Employee)                                                                                                 | User                               | Teacher scope and staff link              |
| `ClassTeacher` (class, section, employeeId): built as its own collection, not inside ClassSetup. `ClassSetup.sections[].classTeacherEmployeeId` | ClassSetup                         | Teacher's own classes                     |
| `Student.photo` (storage reference)                                                                                                             | Student                            | Teacher photo edit. Storage decision open |
| `PayrollRun.status`: draft, sent, approved, rejected                                                                                            | PayrollRun                         | Approval                                  |
| `PayrollRun.approvedBy`, `approvedAt`, `rejectReason`                                                                                           | PayrollRun                         | Audit of approval                         |
| `Licence` (plan, student limit, expiry, history)                                                                                                | School or new                      | Licence rules                             |
| `ReceiptCancellation.requestedBy`, `decidedBy` (roles: cashier or accountant, admin)                                                            | ReceiptCancellation                | Request and decision audit                |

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

## ExpenseRefund (P3c)

A refund received on an expense payment. Fields: fy, seq (gap-free per FY), voucherId, voucherNumber, paymentId, date, mode (cash or bank), bankId, bankName, amountPaise, reason, returnedBy, idempotencyKey, createdBy. Immutable. Each refund also adds one ledger entry of type `payment_refund` (money in, refId = the payment). `ExpensePayment.refundedPaise` is a running total that can never pass `amountPaise` (the guard is inside the update).
