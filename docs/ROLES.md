# Roles and permissions

Status: owner rules of 2026-12-13. Enforced on the server through one permission map (see section 4).

## 1. Role list

Roles: `admin`, `cashier`, `accountant`, `teacher`, `principal`. The Owner is a separate platform account and is not a school role. Owners are managed only by an Owner (add, edit name, reset password, switch off or on, delete; see WORKFLOWS W16b). No school role can reach those routes.

One person with two jobs uses two accounts with two different emails. One account has one role.

## 2. Permission matrix (v1)

Key: Y = yes, V = view only, N = no, D = direct (no approval), R = request (Admin approves), OWN = own classes only, LATER = not built yet.

| Feature                                 | Admin           | Cashier        | Accountant       | Teacher                    | Principal    |
| --------------------------------------- | --------------- | -------------- | ---------------- | -------------------------- | ------------ |
| Collect fee, print receipt              | Y               | Y              | N                | N                          | V            |
| Cancel receipt (same day only)          | D               | D              | D                | N                          | N            |
| Expenses (create, pay)                  | Y               | N              | Y (D)            | N                          | V            |
| Reverse expense                         | N (removed)     | N              | N (removed)      | N                          | V            |
| Petty cash                              | Y               | N              | Y                | N                          | V            |
| Cash entries, deposit to bank           | Y               | N              | Y                | N                          | V            |
| Cash-in-hand balance                    | Y               | Y              | Y                | N                          | V            |
| Bank accounts (setup)                   | Y               | N              | V                | N                          | V            |
| Cashbook, day book, ledgers             | Y               | N              | Y                | N                          | V            |
| Payroll: prepare, finalise, export      | Y               | N              | Y                | N                          | V (Excel)    |
| Payroll: reopen a finalised month       | Y               | N              | N                | N                          | N            |
| Payroll: record payment                 | Not in product  | N              | N                | N                          | N            |
| Staff records (employees)               | Y               | N              | V (OPEN item 5)  | N                          | V            |
| Add student                             | Y               | Y (data entry) | N                | N                          | V            |
| Edit student, full                      | Y               | Y (data entry) | N                | N                          | V            |
| Edit student, basic details (see 3)     | Y               | Y              | N                | Y (OWN)                    | V            |
| Change scholar or admission number      | Y (see 4a)      | N              | N                | N                          | N            |
| Student fee details                     | Y (full)        | Y (collect)    | V                | V amounts (OWN, read-only) | V            |
| Fee structure                           | Y (change)      | V              | V                | N                          | V            |
| Fees database                           | Y               | V              | V                | N                          | V            |
| Concession: enter and request           | Y               | R              | N                | N                          | V            |
| Rebates and concessions: approve        | Y               | N              | N                | N                          | V            |
| Receipts list                           | Y               | Y              | Y (all receipts) | N                          | V            |
| Accounts reports                        | Y               | N              | Y                | N                          | Y (download) |
| Fee and receipt reports                 | Y               | Y              | Y                | N                          | Y (download) |
| Transfer Certificate, Bonafide (issue)  | Y               | V              | N                | N                          | V            |
| New admissions (enter)                  | Y               | Y              | V                | N                          | V            |
| New admissions (decide)                 | Y               | N              | V                | N                          | V            |
| Transport fee settings                  | Y               | V              | V (confirm P1)   | N                          | V            |
| Session and promotion                   | Y               | N              | N                | N                          | V            |
| Users and settings                      | Y               | N              | N                | N                          | N            |
| Audit trail                             | Y               | N              | V                | N                          | V            |
| Hard reset (Owner only, see 5a)         | N               | N              | N                | N                          | N            |
| Marks, admit cards, results, time table | LATER           | N              | N                | LATER (OWN)                | LATER        |
| Attendance                              | LATER (via API) | N              | N                | LATER (OWN, view)          | LATER        |

## 3. Teacher rules (exact)

- Sees only students in classes where they are the class teacher (class and section).
- May edit only: name, father's name, mother's name, phone, address, photo.
- Cannot edit (locked): admission number, scholar number, class, section, stream, status, any fee, any TC field, Aadhaar, bank details.
- Cannot see transport or admissions screens.
- Sees fee amounts (paid and due) for own class students, read-only.

## 4. Server rules (the permission map)

1. Every route declares its permission name, such as `receipt.cancel`, `student.basic.edit`, `payroll.reopen`.
2. One map (in `packages/shared`) lists which roles hold each permission. Routes check the map, not hand-written role lists.
3. The check happens on the server. The UI hides buttons, but that is not security.
4. Teacher scope is applied in the database query (only own classes), not only in the response.
5. Locked fields are rejected by the server with a clear error, even if the UI sends them.
6. Principal: every write route refuses the Principal. No exceptions.
7. Unknown role: refuse access. Never fall back to another role.
8. Every allowed or refused action on sensitive data is audited.

### 4a. Admission number

Admin only. Admission and scholar numbers are unique per school. The admission number is locked once any entry exists; Admin can change it only at zero entries.

### 5a. Hard reset

Owner only (Owner > Schools > Erase data), and off in production by default. No school role can run it. The old Admin "Danger zone" card in System Settings is removed.

## 5. Passwords by role (minimum length)

| Role       | Min length | Note               |
| ---------- | ---------- | ------------------ |
| Owner      | 12         | Decided 2026-12-03 |
| Admin      | 8          |                    |
| Principal  | 8          |                    |
| Accountant | 8          | Owner agreed       |
| Teacher    | 8          | Owner agreed       |
| Cashier    | 8          | In code since P0   |

Existing shorter passwords keep working until changed. Every role must be listed explicitly in code. An unknown role must fail, not fall back to Admin's length.

## 6. Sidebar per role (follows the matrix)

- Admin: all modules.
- Cashier: Dashboard, Collect Fee, Receipts, Students (data entry), New Admissions, Fees Database and Fee Structure (read-only), concession requests, fee and receipt reports, TC and Bonafide (read-only). No Cashbook, no Expenses, no Petty Cash, no Bank & Cash, no cash deposits.
- Accountant: Dashboard, Receipts (all), Expenses, Petty Cash, Bank & Cash, Cashbook, Payroll (prepare, finalise, export), Accounts reports, Fee and receipt reports.
- Teacher: Dashboard (own class), Students (own class, basic edit), Class fee view. Later: marks, admit cards, results, attendance.
- Principal: view everything in scope, download reports. No writes.

Phone bottom bar (four pages plus More, only from the role's own sidebar): Admin: Dashboard, Collect Fee, Students, Reports. Principal: Dashboard, Students, Reports, Fees & Receipts. Cashier: Dashboard, Collect Fee, Receipts, Students. Accountant: Dashboard, Fees & Receipts, Expenses, Cashbook. Teacher: Dashboard, My Class, Students.

## 7. Dual role

Two accounts, two emails, two passwords. Example: a teacher who also collects fees has a teacher account and a cashier account.

## 8. OPEN

- Decided 2026-12-23: Accountant staff edit, Accountant transport edit and Cashier student add/edit are switchable by the Admin (see section 10).

## 9. Status

P1 (2026-12-22): the permission map is built and enforced on every school route. Teacher scope (P2) and Accountant writes (P3 to P5) are not built.

## 11. Teacher (P2)

Built 2026-12-24. A Teacher login is linked to an active teaching staff record. The Admin sets the class teacher of each section (one section has one class teacher; one teacher has one section). The Teacher uses only the `/api/teacher` routes (My Class). The class is worked out on the server. A student outside the class is a 404. The Teacher edits only name, father's name, mother's name, mobile and address; fee amounts are read-only: one student at a time, and a class-wide list (My Class > Fees tab: billed, paid and due per student, head by head, plus class totals; owner 2026-12-25). A Teacher with no class, no staff link or a staff record marked left sees nothing. Cashier student edit (switch) cannot change status or fee start.

## 10. Access switches (P1b)

The Admin opens Access control and switches these on or off for the school (default off): Cashier can add and edit students; Accountant can edit staff records; Accountant can edit transport settings. Bulk delete of students, money rights and everything for the Principal can never be switched.
