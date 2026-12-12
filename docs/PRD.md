# Product requirements: Aksoftect ERP

Status: reconstructed from chat decisions. Reconcile with PRD V1.2 and the TDD before relying on it.
Last updated: 2026-12-12

## 1. What the product is

A school ERP and finance system sold to many schools. Each school has its own data and its own logins, on one shared platform. Aksoftect hosts it.

## 2. Customers

- Customer #1: TVSM School, Nepanagar, MP. State board (MP Board). About 1,500 students and 50+ staff, one campus.
- Future customers: Indian schools, mostly state-board, single campus, similar size.

## 3. Users (roles)

| Role       | Who                              | Summary                                                                                                                 |
| ---------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Owner      | Aksoftect (product owner)        | Creates schools, manages school logins, sees who did what. Separate account. Never sees school money or student values. |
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
| Receipt cancellation (request and approve)                  | Built                                                           |
| Old dues import (carry-forward)                             | Built                                                           |
| Expenses, petty cash, bank and cash, cheques (for payments) | Built                                                           |
| Cashbook, day book, ledgers, reports                        | Built                                                           |
| Transfer Certificate and Bonafide                           | Built                                                           |
| Staff, salary, payroll                                      | Built, approval flow to be changed                              |
| Attendance                                                  | Later, via API from the attendance website (students and staff) |
| Examination: marks, admit cards, results, time table        | Later                                                           |
| WhatsApp notifications                                      | Later (mechanism open)                                          |
| Parent and student portal                                   | Not planned (parents receive WhatsApp only)                     |

## 5. Key business rules (from owner decisions)

- Fee heads, billing cycles (monthly, quarterly, yearly), and amounts are set by each school.
- Parents can pay any amount at any time until session end. No late fees for now.
- Unpaid dues carry forward to the next session as two heads: "School fees (all except transport)" and "Transport".
- No fee structure change mid-session.
- Concessions and rebates are given by the Admin only. Rebate applies monthly (at month end) or yearly, as the school sets (exact rule: OPEN).
- Payment modes: cash, UPI, cheque (recorded as a method with cheque number and bank), or a mix. One receipt can hold several payment lines.
- Cash is "cash in hand". A "deposit to bank" entry moves cash to a bank account and records the deposit details.
- A school can have one or more bank accounts. The school sets which account receives each payment mode (OPEN: see below).
- Expenses and cash entries by Admin or Accountant go directly into the books. No approval.
- Receipt cancellation: Cashier and Accountant request, Admin approves or rejects. Admin can cancel directly. Every step is logged.
- Payroll: Accountant prepares and sends, Admin approves before any payment.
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
3. Overpayment: advance credit or refund?
4. Same-month fee order when several heads are due.
5. Exact rebate rule (monthly at month end, or yearly).
6. WhatsApp mechanism: `wa.me` link (manual) or WhatsApp Cloud API (templates needed).
7. Razorpay: what is it used for?
8. Which bank account receives each payment mode (school setting, one default per school, or one per mode)?
