# Product requirements: Aksoftech ERP

Status: reconstructed from chat decisions. Reconcile with PRD V1.2 and the TDD before relying on it.
Last updated: 2026-12-13

## 1. What the product is

A school ERP and finance system sold to many schools. Each school has its own data and its own logins, on one shared platform. Aksoftech hosts it.

## 2. Customers

- Customer #1: TVSM School, Nepanagar, MP. State board (MP Board). About 1,500 students and 50+ staff, one campus.
- Future customers: Indian schools, mostly state-board, single campus, similar size.

## 3. Users (roles)

| Role       | Who                              | Summary                                                                                                                 |
| ---------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Owner      | Aksoftech (product owner)        | Creates schools, manages school logins, sees who did what. Separate account. Never sees school money or student values. |
| Admin      | School head/owner                | Does everything inside the school.                                                                                      |
| Cashier    | Front office                     | Collects fees, prints receipts, data entry for students.                                                                |
| Accountant | School accounts                  | Expenses, cash, bank, payroll preparation, accounts reports.                                                            |
| Teacher    | Class teacher or subject teacher | Own class only: basic student details, class fee view. Later: marks, admit cards, results, attendance.                  |
| Principal  | School head                      | View-only, can download reports.                                                                                        |

Full rules are in docs/ROLES.md.

## 4. Scope by module

| Module                                                      | Status (see PROGRESS.md)                                        |
| ----------------------------------------------------------- | --------------------------------------------------------------- |
| School profile, sessions, settings                          | Built                                                           |
| Users and roles                                             | Built, roles being extended                                     |
| Classes, sections, streams                                  | Built                                                           |
| Students: admission, profile, import, promotion, leaving    | Built                                                           |
| Fee structure and fee heads (school-defined)                | Built                                                           |
| Fee collection, receipts, mixed payments                    | Built                                                           |
| Rebates and concessions                                     | Built                                                           |
| Receipt cancellation (direct, same day only)                | Built                                                           |
| Old dues import (carry-forward)                             | Built                                                           |
| Expenses, petty cash, bank and cash, cheques (for payments) | Built                                                           |
| Cashbook, day book, ledgers, reports                        | Built                                                           |
| Transfer Certificate and Bonafide                           | Built                                                           |
| Staff, salary, payroll                                      | Built. Accountant prepares and finalises, no approval           |
| Attendance                                                  | Later, via API from the attendance website (students and staff) |
| Examination: marks, admit cards, results, time table        | Later                                                           |
| WhatsApp notifications                                      | wa.me link now, Cloud API later                                 |
| Parent and student portal                                   | Not planned (parents receive WhatsApp only)                     |

## 5. Key business rules (from owner decisions)

- Fee heads, billing cycles (monthly, quarterly, yearly), and amounts are set by each school.
- Parents can pay any amount at any time until session end. Oldest dues are cleared first. No late fees, ever.
- Overpayment becomes advance credit, which is non-refundable.
- Unpaid dues carry forward to the next session as two heads: "School fees (all except transport)" and "Transport".
- The fee structure is locked once final; only the Admin changes it mid-year, with a reason, from a chosen month forward.
- Concessions: Cashier enters, Admin approves. March rebate only if June to February are each fully paid; otherwise cancelled and the dues carry forward (timing OPEN).
- School and transport fees share one receipt series.
- Payment modes: cash, UPI, cheque (a method only, with cheque number and bank; no clearing workflow), or a mix. One receipt can hold several payment lines.
- Cash is "cash in hand". A "deposit to bank" entry moves cash to a bank account and records the deposit details.
- A school can have one or more bank accounts. The school sets which account receives each payment mode (OPEN: see below).
- Expenses and cash entries by Admin or Accountant go directly into the books. No approval.
- Receipt cancellation (owner, 2026-12-28): Admin, Cashier and Accountant cancel directly, with a reason, and only on the day the receipt was issued (IST). No approval step. The Admin sees every cancellation (Receipts "Cancelled" filter, "Receipts cancelled today" on the dashboard). Every cancellation is logged.
- Payroll (owner, 2026-12-28): Accountant (or Admin) prepares and finalises, no approval step. Only the Admin reopens a finalised month. The Admin dashboard shows which month was finalised, by whom and when. Payment recording is not in the product.
- Reports: the income-group lines are labelled "School fees" and "Transport".

## 6. Pricing and licence (business rules)

- Each school buys a yearly licence. Price = fixed yearly charge + package price by student count.
- Packages (from the owner's list): ₹500, ₹750, ₹1,000, ₹1,250, ₹1,500 (final list: OPEN).
- Mid-year upgrade charge = the remaining part of the higher package + ₹500.
- Payment is taken outside the product (bank transfer or invoice). The product stores only the licence plan, expiry date, and student limit.
- Expired licence: the school becomes read-only. No data changes, and no downloads.
- Student limit enforcement (warn or block at the limit): OPEN.

## 7. Out of scope for now

Parent portal, mobile app, payroll tax filings, library, hostel, inventory, online admission.

## 8. OPEN

1. Final package list and price per tier.
2. What happens when a school crosses its student limit: warning or block?
3. Receipt start number value (item 3), printed receipt format, and whether admission receipts join the common series.
4. Rebate timing and the bill line that carries it.
5. Which bank account receives each payment mode (school setting, one default per school, or one per mode)?
6. Scope of the "admissions" later phase.
