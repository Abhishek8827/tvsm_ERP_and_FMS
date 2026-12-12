# Roles and permissions

Status: decided in chat, 2026-12-12. Enforced on the server through one permission map (see section 4).

## 1. Role list

Roles: `admin`, `cashier`, `accountant`, `teacher`, `principal`. The Owner is a separate platform account and is not a school role.

One person with two jobs uses two accounts with two different emails. One account has one role.

## 2. Permission matrix (v1)

Key: Y = yes, V = view only, N = no, D = direct (no approval), R = request (Admin approves), OWN = own classes only, LATER = not built yet.

| Feature                                 | Admin               | Cashier        | Accountant       | Teacher                    | Principal    |
| --------------------------------------- | ------------------- | -------------- | ---------------- | -------------------------- | ------------ |
| Collect fee, print receipt              | Y                   | Y              | N                | N                          | V            |
| Cancel receipt                          | D                   | R              | R                | N                          | N            |
| Approve or reject cancellation          | Y                   | N              | N                | N                          | N            |
| Expenses (create, pay)                  | Y                   | N              | Y (D)            | N                          | V            |
| Reverse expense                         | Y (D)               | N              | Y (D)            | N                          | V            |
| Petty cash                              | Y                   | N              | Y                | N                          | V            |
| Cash entries, deposit to bank           | Y                   | N              | Y                | N                          | V            |
| Cash-in-hand balance                    | Y                   | Y              | Y                | N                          | V            |
| Bank accounts (setup)                   | Y                   | N              | V                | N                          | V            |
| Cashbook, day book, ledgers             | Y                   | N              | Y                | N                          | V            |
| Payroll: prepare and send               | Y                   | N              | Y                | N                          | V            |
| Payroll: approve before payment         | Y                   | N              | N                | N                          | V            |
| Payroll: record payment                 | Y                   | N              | Y (OPEN)         | N                          | V            |
| Staff records (employees)               | Y                   | N              | V (OPEN)         | N                          | V            |
| Add student                             | Y                   | Y (data entry) | N                | N                          | V            |
| Edit student, full                      | Y                   | Y (data entry) | N                | N                          | V            |
| Edit student, basic details (see 3)     | Y                   | Y              | N                | Y (OWN)                    | V            |
| Change scholar or admission number      | Y                   | N (OPEN)       | N                | N                          | N            |
| Student fee details                     | Y (full)            | Y (collect)    | V                | V amounts (OWN, read-only) | V            |
| Fee structure                           | Y (change)          | V              | V                | N                          | V            |
| Fees database                           | Y                   | V              | V                | N                          | V            |
| Rebates and concessions (give)          | Y                   | N              | N                | N                          | V            |
| Receipts list                           | Y                   | Y              | Y (all receipts) | N                          | V            |
| Accounts reports                        | Y                   | N              | Y                | N                          | Y (download) |
| Fee and receipt reports                 | Y                   | Y              | Y                | N                          | Y (download) |
| Transfer Certificate, Bonafide (issue)  | Y                   | V              | N                | N                          | V            |
| New admissions (enter)                  | Y                   | Y              | N (OPEN)         | N                          | V            |
| New admissions (decide)                 | Y (OPEN: approval?) | N              | N                | N                          | V            |
| Transport fee settings                  | Y                   | V              | V (OPEN)         | N                          | V            |
| Session and promotion                   | Y                   | N              | N                | N                          | V            |
| Users and settings                      | Y                   | N              | N                | N                          | N            |
| Audit trail                             | Y                   | N              | N (OPEN)         | N                          | V            |
| Hard reset                              | OPEN (see 5)        | N              | N                | N                          | N            |
| Marks, admit cards, results, time table | LATER               | N              | N                | LATER (OWN)                | LATER        |
| Attendance                              | LATER (via API)     | N              | N                | LATER (OWN, view)          | LATER        |

## 3. Teacher rules (exact)

- Sees only students in classes where they are the class teacher (class and section).
- May edit only: name, father's name, mother's name, phone, address, photo.
- Cannot edit (locked): admission number, scholar number, class, section, stream, status, any fee, any TC field, Aadhaar, bank details.
- Cannot see transport or admissions screens.
- Sees fee amounts (paid and due) for own class students, read-only.

## 4. Server rules (the permission map)

1. Every route declares its permission name, such as `receipt.cancel.request`, `student.basic.edit`, `payroll.approve`.
2. One map (in `packages/shared`) lists which roles hold each permission. Routes check the map, not hand-written role lists.
3. The check happens on the server. The UI hides buttons, but that is not security.
4. Teacher scope is applied in the database query (only own classes), not only in the response.
5. Locked fields are rejected by the server with a clear error, even if the UI sends them.
6. Principal: every write route refuses the Principal. No exceptions.
7. Unknown role: refuse access. Never fall back to another role.
8. Every allowed or refused action on sensitive data is audited.

## 5. Passwords by role (minimum length)

| Role       | Min length   | Note                   |
| ---------- | ------------ | ---------------------- |
| Owner      | 12           | Decided 2026-12-03     |
| Admin      | 8            |                        |
| Principal  | 8            |                        |
| Accountant | 8            | Owner agreed           |
| Teacher    | 8            | Owner agreed           |
| Cashier    | 6 (OPEN: 8?) | Owner's answer unclear |

Existing shorter passwords keep working until changed. Every role must be listed explicitly in code. An unknown role must fail, not fall back to Admin's length.

## 6. Sidebar per role (follows the matrix)

- Admin: all modules.
- Cashier: Dashboard, Collect Fee, Receipts, Students, Fees Database (read-only), TC and Bonafide (read-only). No Cashbook, no Expenses, no Petty Cash, no Bank & Cash.
- Accountant: Dashboard, Receipts (all), Expenses, Petty Cash, Bank & Cash, Cashbook, Payroll (prepare), Accounts reports, Fee and receipt reports.
- Teacher: Dashboard (own class), Students (own class, basic edit), Class fee view. Later: marks, admit cards, results, attendance.
- Principal: view everything in scope, download reports. No writes.

## 7. Dual role

Two accounts, two emails, two passwords. Example: a teacher who also collects fees has a teacher account and a cashier account.

## 8. OPEN

- Accountant: Employees, New Admissions, Audit Trail?
- Who records a payroll payment after Admin approves? (Assumed: Accountant.)
- Cashier: can they change a student's admission number?
- New admissions "Admin decides": is this approval still wanted?
- Hard reset: who may use it (see SECURITY.md).
