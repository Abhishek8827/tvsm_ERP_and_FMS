# Requirements

Each requirement has an ID. Tests and PROGRESS.md refer to these IDs.
Last updated: 2026-12-13

## A. Sign-in and accounts

| ID   | Requirement                                               | Acceptance                                                                                  |
| ---- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| A-01 | Sign-in needs School ID, email or username, and password. | Wrong School ID is refused with the same message as a wrong password.                       |
| A-02 | Owner and school logins are separate.                     | An Owner login cannot act as a school user, and a school login cannot open the Owner panel. |
| A-03 | Roles: admin, cashier, accountant, teacher, principal.    | Each role sees only its menu and gets 403 on forbidden routes.                              |
| A-04 | Password minimum per role (ROLES.md section 5).           | Shorter passwords refused on create and reset.                                              |
| A-05 | Sessions end after idle time.                             | Matches the school's setting.                                                               |
| A-06 | Suspended school cannot sign in.                          | Users of a suspended school get a clear message.                                            |

## B. School setup

| ID   | Requirement                                              | Acceptance                                   |
| ---- | -------------------------------------------------------- | -------------------------------------------- |
| B-01 | School profile drives the letterhead and receipt format. | Changing the profile changes printed output. |
| B-02 | Financial year April to March. Session June to March.    | Dates inside each are computed correctly.    |
| B-03 | Classes, sections, and streams per school.               | Can be set up without code changes.          |
| B-04 | One or more bank accounts per school.                    | Each payment mode maps to an account.        |
| B-05 | Class teacher per class and section.                     | Teacher scope (C-07) uses this.              |

## C. Students

| ID   | Requirement                                            | Acceptance                                          |
| ---- | ------------------------------------------------------ | --------------------------------------------------- |
| C-01 | Admission number is unique per school.                 | Duplicate refused.                                  |
| C-02 | Search by name, admission number, phone.               | Fast on 1,500+ students (indexed).                  |
| C-03 | Import from Excel template.                            | Totals match old records. Errors listed row by row. |
| C-04 | Student leaves: status inactive with reason and date.  | Never deleted except by Admin with audit.           |
| C-05 | Sensitive fields (Aadhaar, bank) encrypted and masked. | Only Admin sees full values. Principal sees masked. |
| C-06 | Teacher edits basic details only (ROLES.md section 3). | Locked fields refused by the server.                |
| C-07 | Teacher sees only own class students.                  | Enforced in the query. Other IDs return 404.        |
| C-08 | Cashier data entry: add and full edit of students.     | Admission and scholar number are Admin only.        |

## D. Fees and receipts

| ID   | Requirement                                                                                             | Acceptance                                                |
| ---- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| D-01 | Fee heads and structures are set per school.                                                            | No fee names hard-coded in code.                          |
| D-02 | A final fee structure is locked; only Admin changes it, with a reason, from a month it chooses forward. | Plain save refused (409); change shows a preview first.   |
| D-03 | Payments accepted in any amount until session end.                                                      | No late fee is charged.                                   |
| D-04 | Mixed payment lines (cash, UPI, cheque).                                                                | Lines sum to the amount received.                         |
| D-05 | Oldest dues cleared first; same month, school fee first.                                                | Allocation test covers months, carry-forward and reorder. |
| D-06 | Receipt numbers per financial year, gap-free, restart at 1.                                             | Concurrent receipts produce no gaps or duplicates.        |
| D-07 | Receipt printed and shareable.                                                                          | Print output matches the approved format.                 |
| D-08 | Receipts immutable.                                                                                     | Edit refused. Corrections only via W7 to W9.              |
| D-09 | Carry-forward shows as two heads.                                                                       | "School fees (all except transport)" and "Transport".     |
| D-10 | Concession: Cashier requests, Admin approves.                                                           | Not applied before approval.                              |
| D-11 | Dues reports (defaulters, collection, outstanding).                                                     | Totals reconcile with receipts.                           |
| D-12 | Overpayment becomes advance credit.                                                                     | Non-refundable. Used against later dues.                  |
| D-13 | March rebate only if June to February are each fully paid.                                              | Else cancelled; dues carry forward. Timing OPEN.          |
| D-15 | Next-year admission owes nothing in the current year.                                                   | No charges posted; not promoted at this year change.      |
| D-14 | One receipt series for school and transport fees.                                                       | Not built: code counts them separately today.             |

## E. Cancellations

| ID   | Requirement                                                                               | Acceptance                                    |
| ---- | ----------------------------------------------------------------------------------------- | --------------------------------------------- |
| E-01 | Admin, Cashier and Accountant cancel a receipt directly, with a reason. No approval step. | Receipt marked cancelled at once.             |
| E-02 | Cancel only on the day the receipt was issued (IST), for every role including the Admin.  | Later days are refused (409) by the server.   |
| E-03 | The receipt number stays in the sequence, marked cancelled. Its payments stop counting.   | Totals, dues and balances match after cancel. |
| E-04 | The Admin can see every cancellation: who, when, why. Dashboard shows "cancelled today".  | Receipts list, Cancelled filter, dashboard.   |

## F. Accounts

| ID   | Requirement                                                                                  | Acceptance                                   |
| ---- | -------------------------------------------------------------------------------------------- | -------------------------------------------- |
| F-01 | Expenses by Admin or Accountant go directly into the books.                                  | No approval step.                            |
| F-02 | No expense reversal. Voucher details can be edited (amount: Admin only, before any payment). | Edit audit names fields only.                |
| F-03 | Cash in hand and deposit to bank.                                                            | Balances move correctly.                     |
| F-04 | Cheques recorded as a payment method (number, bank, date).                                   | No cheque clearing status needed.            |
| F-05 | Cashbook, day book, ledgers, bank book.                                                      | Totals reconcile with receipts and payments. |
| F-06 | Cashier cannot see expenses, petty cash, bank and cash, or cashbook.                         | 403 on those routes.                         |

## G. Payroll

| ID   | Requirement                                                                                                                       | Acceptance                                                   |
| ---- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| G-01 | Admin or Accountant prepares and finalises the run. No approval step.                                                             | Month frozen; who and when saved and audited.                |
| G-02 | Only the Admin reopens a finalised month, with a reason.                                                                          | Accountant gets 403. Payment is not recorded in the product. |
| G-03 | Attendance from eTime PDF until API is ready.                                                                                     | Import works. Removed after API is live.                     |
| G-04 | Salary and bank details: Admin only in full.                                                                                      | Principal sees masked values.                                |
| G-05 | A salary voucher cannot be more than the month's net pay (less vouchers already made); a payment cannot be more than its voucher. | Refused by the server (existing rules, kept).                |

## H. Certificates

| ID   | Requirement                                    | Acceptance                                  |
| ---- | ---------------------------------------------- | ------------------------------------------- |
| H-01 | TC and Bonafide issued by Admin.               | Number from counter, immutable after issue. |
| H-02 | Missing data asked once, saved to the student. | Second TC does not ask again.               |
| H-03 | Reprint does not change the number.            | Same number on every print.                 |
| H-04 | No TC while any due is unpaid; no override.    | Refused at request and at approval.         |
| H-05 | Unclosed older year with dues blocks payment.  | 409 until the year is closed.               |

## I. Reports and audit

| ID   | Requirement                                        | Acceptance                            |
| ---- | -------------------------------------------------- | ------------------------------------- |
| I-01 | Admin sees all reports.                            |                                       |
| I-02 | Accountant sees accounts reports and all receipts. |                                       |
| I-03 | Principal can download reports.                    | Download allowed; no writes.          |
| I-04 | Audit trail is append-only.                        | No edit or delete route exists.       |
| I-05 | Audit records who, what, when.                     | Never values. Secrets never recorded. |

## J. Licence and product

| ID   | Requirement                                                 | Acceptance              |
| ---- | ----------------------------------------------------------- | ----------------------- |
| J-01 | Each school has a plan, student limit, and expiry date.     | Owner can set them.     |
| J-02 | Expired school is read-only. No data changes, no downloads. | Enforced on the server. |
| J-03 | Student limit warning or block.                             | OPEN.                   |

## K. Non-functional

| ID   | Requirement                                                                                 |
| ---- | ------------------------------------------------------------------------------------------- |
| K-01 | Works for 1,500 students and 50+ staff per school.                                          |
| K-02 | Peak fee days: lists paginated, rate limits per user (not per shared IP).                   |
| K-03 | Every screen has loading, empty, error, and success states.                                 |
| K-04 | Import files accept at least the largest expected student file (size limit set and tested). |
| K-05 | Backups: daily, restore tested.                                                             |
| K-06 | Mobile and desktop layouts usable at the counter.                                           |
| K-07 | Hindi and English labels where the school needs them (OPEN).                                |
