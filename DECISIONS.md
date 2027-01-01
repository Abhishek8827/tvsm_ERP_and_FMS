# DECISIONS

Every business rule answered by the school, and every "you decide" choice, with the reason.
Any later change is appended with its date. Nothing here was invented by the developer unless marked **[dev decision]**.

## 2026-10-18 - Step 0/1 answers

### Process

- Build order: original 13 steps (Cashier 4-7, Principal 8, Admin 9-12, hardening 13). Approval APIs and tests are built in Steps 5-7; the Principal UI in Step 8.
- Attendance and academic management: **Step 14, after financial go-live**, with its own Step 0 questions.
- Develop and test 100% on localhost first; deploy only after approval.
- Every major step: report, then wait for "continue".

### Roles

- 1 Admin, 1 Principal, 1 real Cashier (2 cashier accounts exist only for faster data entry). One role per account.
- Principal is the only approver; no delegate.
- Desktop and mobile both required (Principal approves from phone).

### Fees (from the school's fee chart)

- Monthly class fees: Play Group/Nursery 700; LKG/UKG 770; 1st-3rd 1000; 4th-5th 1200; 6th-8th 1500; 9th-11th 1800. Yearly = monthly x 10.
- Bus fee by village (23 villages listed; more to be added later).
- Admission fee by class and a Form fee of 100 for all classes (chart supplied).
- Billing: **10 months, June to March**. Transport follows the same schedule (assumed - confirm).
- Late fee: Rs 100 per month, 10-day grace, applies to tuition and transport. Overdue carries forward and is shown as a separate line.
- Partial payments allowed, allocated oldest instalment first. Cashier cannot skip older dues; only Admin can, with a reason.
- Concessions: no Principal approval. Cashier limit to be set (**open**). Sibling link set by Admin.
- Cheques accepted (Admin marks cleared/bounced). Refunds and bank payments: Admin only.

### Documents and numbering

- Receipt series continues: last used number 2053; resets each April; format `FY2026-27/0001`-style (**exact format to confirm**).
- Half-A4 receipt, two copies (office/student). Optional note-in/note-out fields at collection.
- TC: Day-one build uses the supplied TC print frame; school will change it later.

### Day Close, expenses, petty cash

- Day Close is school-wide. Cashier counts, Admin verifies, only Admin reopens with a reason.
- Expenses entered and paid by Admin, approved by Principal (threshold **open**).
- Petty cash float Rs 10,000; voucher approval and replenishment approval both needed.

### Messaging

- WhatsApp: free "Share on WhatsApp" button (wa.me link + downloaded PDF) for now. Cloud API later behind a provider interface. Staff approval alerts are in-app only until then.
- No unofficial WhatsApp automation tools.

### Data

- Student data and history in Excel; downloadable import templates will be provided.
- No demo data anywhere: the old demo-seed scripts were removed. Opening balances are entered by the Admin on screen, from accountant-reviewed figures.

## 2026-10-18 - Developer decisions (Step 1)

- **[dev decision]** Monorepo: `apps/api`, `apps/web`, `packages/shared`, pnpm workspaces.
- **[dev decision]** Local MongoDB as a single-node replica set via docker-compose (transactions required).
- **[dev decision]** `@erp/shared` ships TypeScript source; API bundles it with tsup, web via Vite.
- **[dev decision]** Tenant plugin also blocks tenantId changes in updates and requires a concrete string (not `$ne`/`$exists`).
- **[dev decision]** Step 1 sign-in is a development-only role picker, replaced by Firebase login in Step 2.
- **[dev decision]** Vite 5 (not 6) to match the vitest 2 toolchain.

## 2026-10-18 - Step 2 decisions

- Language: **plain JavaScript (JSX)**, not TypeScript - the owner is new to TypeScript. MERN otherwise unchanged. Zod validation kept.
- Always use the latest dependency versions (Express 5, Mongoose 9, React 19, Vite 8, Tailwind 4, Zod 4).
- Database: MongoDB Atlas directly (no Docker). Code goes to GitHub; owner pulls and runs locally.
- Idle logout after **10 minutes** of inactivity (shared counter PCs).
- 4 accounts: 1 Admin, 1 Principal, 2 Cashier (same person, two accounts for faster entry). Each has one role.
- **[dev decision]** The database role is the source of truth; the Firebase claim must match it or the token is treated as stale (401, client refreshes once).
- **[dev decision]** Verified tokens are cached for 60 s (checkRevoked on) so a disabled account is cut off within a minute without a Firebase round-trip on every request.
- **[dev decision]** Failed passwords are logged by Firebase, not by our server (they never reach it). Successful login, logout and idle logout are audited.
- **[dev decision]** Passwords for seed accounts come only from environment variables, never from code or chat.

## Open items (blocking later steps)

See the Step 1 report for the list with the step each one blocks.

## 2026-10-18 - Step 3 answers (fees and students)

- Monthly fee due date: **15th of every month**, June to March (10 instalments). Transport follows the same schedule.
- Admission fee and Form fee: charged **once** (one time in the year), not monthly.
- Late fee: Rs 100 **once per overdue monthly instalment**, 10-day grace (so an instalment due on the 15th becomes late from the 26th). It does not repeat or compound for the same instalment.
- Cashier concession: **no limit**, no approval. **[dev decision]** a reason is still mandatory and every concession is audited and listed in the Concession report so the Principal can review.
- Classes now: Play Group to 10th. Class 11 and 12 (Arts, Commerce, Science) are added later when students are admitted; the 11th fee in the chart (1,800) is kept for then.
- Receipt number: `FY2026-27/2054` style (4 digits). The next receipt is 2054; from 1 April 2027 it restarts as `FY2027-28/0001`.
- Student Excel columns supplied: UNIQ. ID, STUDENT'S NAME, FATHER NAME, MOTHER NAME, CLASS, SEC, GENDER, D.O.B, AGE, CONTACT NO., ADDRESS, CATEGOURY, CAST, SAMAGRA, AADHAR, BANK, IFSC, FORM NO., STATUS, TRANSPORT, RTE, INACTIVE STATUS.

## 2026-12-12: Roles, approvals, and accounts (owner decisions)

- Roles: admin, cashier (front office), accountant, teacher, principal. Owner is a separate platform account.
- One role per account. A person with two roles uses two accounts with two emails.
- Receipt cancellation: Cashier and Accountant request, Admin approves or rejects. Admin cancels directly.
- Expenses, cash entries, deposits, and expense reversals by Admin or Accountant go directly into the books. No approval.
- Payroll: Accountant prepares and sends. Admin approves before any payment.
- Cashier: no Cashbook, no Expenses, no Petty Cash, no Bank & Cash.
- Accountant: sees every receipt. Accounts reports.
- Teacher: own class only (class teacher). Edits name, father's and mother's names, phone, address, and photo. Cannot edit admission or scholar number, class, section, fees, or TC. No admissions, no transport. Sees class fee amounts (read-only).
- Principal: view-only, can download reports.
- Passwords: Accountant 8, Teacher 8. Cashier: OPEN.
- Income-group report labels: "School fees" and "Transport".
- Carry-forward dues shown as two heads: "School fees (all except transport)" and "Transport".
- Receipts restart at 1 each financial year (April to March). Sessions run June to March.
- Mid-year upgrade charge: remaining part of the higher package + ₹500.
- Expired licence: read-only, no downloads.
- Cheque: recorded as a payment method (number, bank, date). No cheque clearing status.
- Attendance and exams: built later. Attendance comes from the attendance website via API (students and staff).
- Hard reset: OPEN (recommend Owner-only).

## Owner answers after the 2 Dec 2026 audit

- Accountant can view Employees, New Admissions and Audit Trail. (Edit rights: OPEN.)
- Concessions: Cashier enters, Admin approves. (Fee heads and printed signed form: OPEN.)
- Rebate: added automatically to the last month's fee. Parents pay months 1 to 9 (meaning: OPEN). Given only after all of that session's dues are paid. If the session changes first, no rebate is applied.
- Same-month fee order: set in school settings (default and options: OPEN).
- Admission number change: Admin only, and only when the student has no entries (what counts as an entry: OPEN).
- Passwords: 8 characters for all school roles, set by the role chosen at user creation. Owner: 12.
- Hard reset: Owner only, off in production.
- Language: JavaScript (MERN). No TypeScript.
- Puppeteer: removed from the stack. Re-add only with owner approval.
- TC and Bonafide: later (P12).
- Build order: repo plan P0 to P12 only. The old brief (Cashier, then Principal, then Admin; "Principal is the only approver") is cancelled.
- Principal: view and download only. Approves nothing.
- Admin decides New Admissions.
- Payroll: product records approval only. Payment is recorded outside the product.
- Parents: no login. WhatsApp only (wa.me link now, WhatsApp Cloud API later).
- Razorpay: not used.
- Expenses: Admin and Accountant entries go straight to the books, with no approval (existing decision). Second-person control for reversals and large payments: OPEN (audit B7).

## Owner answers, round 2 (after the 2 Dec 2026 audit)

- Rebate: the March rebate applies only if June to February (months 1 to 9) are paid. If not, the rebate is cancelled and the remaining fees move to next year's old dues. This replaces the earlier "after all of the year's fees" rule. OPEN: does "sibling" mean only the sibling rebate? Is "paid" per month or total? Does March's own fee go to old dues?
- Printed signed forms: admission, exam, school and transport. Each has the rules and regulations printed, and is signed by the parent and the admin office. The rule text comes from the school. Each form has a version number. OPEN: exact text per form; whether the signed scan is stored (P8).
- Concessions (reading to confirm): concessions apply to the admission, exam, school and transport heads, and each one needs the printed signed form.
- Admission number: locked once the student has any entry. Admin may change it only when the student has zero entries. Confirm.
- Receipt start number: an Admin setting. The 2026-27 start value is OPEN (2054 or 0001). It locks after the first live receipt.
- Same-month fee order: an Admin setting. Default and options OPEN.
- Expenses: single-person entry, approve and pay is accepted by the owner (option A). Risk recorded. The audit trail is visible to Principal and Accountant.
- Payroll: finalising is blocked if a paid salary voucher is above the new net. The paid voucher must be reversed first, then finalised.
- Settings PIN: removed. Replacement for session close and promotion OPEN.
- Backup downloads: encrypted with a passphrase. The owner keeps the passphrase safely outside the system.
- MFA for Owner and Admin: later.
- Accountant: view only on Employees, New Admissions and Audit Trail. Confirm.
- Support contact: phone 8827587252, email 01abhishekwani@gmail.com (temporary; a company email is recommended). GitHub is not shown to schools.
- DECISIONS.md walk-through: yes, to be scheduled.
- Test run: the web suite is not green locally (44 failures). P0 starts with triage.

## 2026-12-13: Owner rules (these replace any older entry they conflict with)

### Replaced older entries

- Late fee (2026-10-18, Rs 100 with grace; also the configurable late-fee idea of 2 December): **no late fees, ever.**
- Cheques "Admin marks cleared/bounced": cheque is a payment method only (cheque number and bank recorded). No clearing or bounce workflow.
- "Principal is the only approver", Principal approving expenses, petty cash or Day Close: Principal approves nothing.
- Concessions without approval: Cashier enters, Admin approves (printed signed form; rule text written by the owner).
- Rebate "added to the last month, months 1 to 9": the March rebate applies only if each month June to February is fully paid. If not, it is cancelled and the remaining fees move to next year's old dues. Timing and the bill line that carries it: **OPEN**.
- Audit log "old and new values": it records what and when, never values.
- Receipt series "continues from 2053": the start number is an Admin setting, value **OPEN** (item 3). It locks after the first live receipt. Numbers restart at 1 each financial year.

### Receipts

- School and transport fees use **one receipt series**, not separate series. Code today still counts S, T and A receipts separately and prints `2026-27/S-0054`; changing it needs its own approved phase. Printed format, and whether admission receipts join the same series: **OPEN**.

### Fees and students

- ~~No fee structure change mid-session.~~ Replaced on 2026-12-14 (see B8 below).
- Parents pay any amount until session end. Oldest dues first. Same month: school fee first, then other heads; Admin can reorder.
- Overpayment becomes advance credit. It is non-refundable.
- Payment modes: cash, UPI, cheque or a mix. One receipt can hold several payment lines.
- Unpaid amounts carry into the next session as two heads: "School fees (all except transport)" and "Transport".
- Admission number is unique per school and locked once any entry exists. Admin can change it only at zero entries.
- Students are set inactive, never deleted. Bulk delete is Admin only and audited.

### People, roles and security

- One role per account. Basic student edit by Teacher: own class only; photo after P8.
- Accountant views Employees (edit: **OPEN**, item 5), New Admissions, Audit Trail, Bank account setup and Transport fee settings (the last to be confirmed in P1).
- Employees who leave are marked left, not deleted. Aadhaar, PAN and bank account are encrypted.
- Payroll: block re-finalising at a lower net when a paid salary voucher is above the new net. Reverse the paid voucher first. Payroll payment recording is not in the product.
- Session close and promotion: Admin retypes own password (typed year: **OPEN**, item 4). Settings PIN is removed.
- Expenses: single-person entry is accepted. The risk is documented (audit B7); no approval is added.
- Passwords: Owner minimum 12; Admin, Cashier, Accountant, Teacher, Principal minimum 8.
- Hard reset: Owner only, off in production by default.
- Encrypted backups use a passphrase the owner keeps outside the system. Owner MFA: later.

### Product

- Licence: plan, student limit and expiry are stored. Expired means read-only, no download. Payment is outside the product.
- Support contact shown to schools (temporary): 8827587252, 01abhishekwani@gmail.com. Do not show the GitHub link to schools.
- No Razorpay. No Puppeteer. WhatsApp: wa.me now, Cloud API later. Parents have no login.
- Later phases: marks, admit cards, results, time table, attendance, and "admissions" (New Admissions is already built and this is not online admission; exact scope **OPEN**).

## 2026-12-13: P0 answers from the owner

- **One receipt series** for School, Transport **and Admission**. This closes the OPEN question above about admission receipts. The printed format is still **OPEN**. Not part of P0; it needs its own plan.
- Cashier password minimum 8 and hard reset Owner-only: done in P0. School roles are refused; the Owner's screen for hard reset comes in P6.
- Dialog focus (audit U11) was added to P0.
- **B10:** a student who joins mid-session pays fees from the joining month. A next-year admission gets next year's fees only.
- **B9:** when the year changes, all unpaid dues become old fees. A TC is issued only after all dues are clear.
- Order after P0: **B10 first, then B9.**
- Aksoftech sells this ERP; TVSM is the first school it was sold to.
- `.env.example` may keep safe default values.
- The software name is "Aksoftech School Management System".
- PR #49 (remove approvals) is closed without merging.

## 2026-12-13: B10, next-year admissions

- A student who joins **mid-session is billed for the whole session, June to March**. If management wants to relax the fee, Admin adds a rebate. This **replaces** the line above that says a mid-session joiner pays from the joining month.
- Admission and form fees of a mid-year joiner stay due from June.
- A **next-year admission** pays nothing for this year, is billed from June of that year, and is not part of this year's promotion.
- Admin can correct the "Fees start from" session only while the student has no receipt, rebate or old fee.

## 2026-12-14: B9, year change and dues

- A TC is given **only after all dues are clear**. There is **no override**. An amount that cannot be collected is taken off with an Admin rebate first.
- So that nothing stays stuck, rebates now cover **form fees** (with admission) and the school's **own extra fee heads** (with school or bus fees).
- While an older year is not closed, a student who still owes for it **cannot pay fees or get a TC**.
- "All dues" for a mid-year TC means the months **due up to that day**.
- Session close stays **manual**.
- Company name spelling: **Aksoftech**. The browser tab and installed-app icons are the AK mark.

## 2026-12-14: B8, fee structure

- The Admin prepares **this year or next year**: **copy last year's fees** or **start blank**. No developer command.
- A new chart is a **draft**: it charges nobody. **Finalize** locks it. Closing a year needs next year's fees finalized; schools should set them before closing.
- A locked fee is changed **only by the Admin**, with a reason, after a preview. (First answer: whole year, paid months included. **Replaced on 2026-12-15:** it applies from a chosen month forward.) This replaces "No fee structure change mid-session".
- **OPEN (owner to confirm, this is how it works now):** a fee set to 0 or switched off does not remove amounts already charged (use a rebate); a new fee head is charged from the month it is added.
- Unused advance **carries to the next year** and reduces the same type of fee, oldest dues first (to be built next).
- The data online on 2026-12-14 is **test data**.

## 2026-12-15: custom fee heads, mid-year change, late fee (owner answers)

- **Custom head:** the Admin ticks the months it is billed in and chooses the month it starts from (default: this month). Built.
- **Switch off / on:** a head is switched off, never deleted; history stays. Switching it on again asks for a start month. Built. (This settles the open question above: a new head starts from the chosen month.)
- **Mid-year change (replaces "whole year, paid months too"):** a fee change applies **from a chosen month forward**; earlier months stay as billed and paid. Changing the past is a separate adjustment (rebate or correction). Built: the Admin picks the "Apply the change from" month (default this month); a one-time fee (admission, form) changes only when the change starts from the first month.
- **Late fee: CANCELLED on 2026-12-16 (see the entry below). The text after this tag is the cancelled idea, kept for history.** ~~**Late fee (replaces "no late fees ever"):** ₹50 (editable by the Admin) for each month a student stays unpaid, per student, starting after the due day. Cashier requests a waiver, Admin approves or rejects. Shown on the receipt. Carries to next year. Not built yet.~~
- **Advance carry-forward:** carried to next year, same fee type, oldest dues first, shown as "Advance adjusted" (not "Paid"); extra from a reduced admission or form fee also reduces other dues. **Built (2026-12-18).** Owner answers: the carried advance pays Old Fees of the same module first, then the oldest new dues; school and bus stay separate; an unused advance stays with the school (nothing on the TC, not a refund case). It is not money received, so the cashbook is untouched. Reports (Fees Database, Dashboard) count it inside the Rebate figure so billed - paid - rebate = due still holds. **[dev decision]** the Excel and Dashboard 'Rebate' columns therefore include advance adjusted. The printed receipt shows an "Advance adjusted" line (owner, 2026-12-18); the amount is saved on the receipt when it is made and is not in the receipt total.

## 2026-12-16: late fee removed again (owner)

- Owner decision: **no late fee in the system, anywhere. Late fee is not charged, set, waived or carried.** The late fee PR (#56) is closed without merging; the planned "Old late fee" line and standalone waiver are cancelled.
- **Option A (owner):** old receipts, rebates and closed years that already carry a late-fee line or the `late_fee` rebate kind stay readable as history (read-only). Nothing new can be created. Receipts are a legal record and stay immutable.
- Main already created no late fee. The last visible leftover was an empty "LATE FEE" column in the Fees Database Excel export (its header had no values, so Status values sat under the wrong heading). Removed in PR #57.

## 2026-12-18: forgot password (owner)

- Owner approved a "Forgot password?" link on the sign-in screen for every role and the Owner.
- **Method built:** Firebase emails a reset link (no new service or library). The screen never says whether the email has an account.
- **OTP (SMS or email code): OPEN, not built.** It needs a paid SMS or email-OTP service and an owner decision on cost; the stack is fixed, so it is not added without approval.
- Firebase Console must have the reset email template and the app's domain under Authorized domains (owner checks once).

## 2026-12-20: Owner accounts screen, "Separate login" removed (owner)

- **Removed "Separate login"** (route, button, tests). It changed a school person's sign-in email, which is unsafe for a person who already has history. The shared-account block stays: a school action on an account that is also an Owner's is refused with a "contact support" message.
- **One email, one account.** An Owner and a school login never share a sign-in account. Adding an Owner with any email that already has a login is refused. A school login cannot take an Owner's email either (Firebase allows one account per email).
- **Owner > Owners screen:** list with last sign-in and recent Owner actions; add; edit **name only** (no email change); reset password (12 or more); switch off or on; delete.
- **Delete is always allowed with guards** (owner answer): not yourself, not the last active Owner, and not while a school login uses the same sign-in account. Past Owner actions keep the name as plain text.
- **Switch off** also disables the Firebase account and signs the person out everywhere.
- The old shared Owner and Admin account: the Admin was moved to its own login on 2026-12-20; the old Owner is deleted from this screen after the PR is merged.
- **School login email is locked after creation** (owner, 2026-12-20): neither the Admin nor the Owner can change a school person's sign-in email. An edit request that carries an email is refused (400), not ignored. To use another email: add a new login and switch the old one off.

## 2026-12-22: P1 roles and permission map (owner)

- **One map, enforced on the server.** `packages/shared/src/permissions.js` lists which roles hold each permission. Every school route calls `requirePermission(name)`; a misspelt name fails at server start. Owner routes keep `requireRole("owner")` (the Owner is not a school role). Menu items and web route gates read the same map.
- **Cashier loses the Cashbook** (owner, yes). Cashbook is for Admin, Principal and Accountant.
- **Teacher hidden until P2** (owner, yes): the role exists in the map with `school.view` only and cannot be assigned yet.
- **Accountant, read side now:** dashboard overview, receipts, fee views, transport (view only), staff records (view only), cashbook, expenses, petty cash, bank and cash, reports, audit log. Write side comes later: P3, P4, P5. **[dev default, owner did not answer]** view-only for staff records and transport.
- **`passwordMin(role)` throws for an unknown role** (no fallback to the Admin length), as ROLES.md section 5 says. The old test that expected the fallback was replaced.
- **Known gaps between ROLES.md and code, left as is:** Cashier add/edit student (code: Admin only); Accountant cancellation request (P4), receipts menu (P3) and payroll prepare (P5).

## 2026-12-23: access switches, P1b (owner)

- The Admin of each school can switch a few extra rights on or off. Owner answers: Accountant may edit staff records and transport settings, Cashier may add and edit students, each editable (on or off) by the Admin; a plain toggle is enough (no reason needed).
- **Only a fixed list can be switched** (`ACCESS_RULES` in `packages/shared`): Cashier student add/edit, Accountant staff edit, Accountant transport edit. Money-critical rights (receipt cancel, cashbook, payroll approval) are never switchable. A switch only adds a right to the role it names, never to the Admin or the Principal; the Principal stays view-only whatever the switches say. Teacher is out of scope until P2.
- **Default is off** for every school. For TVSM the Admin turns the three on in the page (no data migration).
- Switches are stored per school (`AccessRules`) and cached for 5 seconds on the server, so a change applies within seconds. Changing a switch is written to the audit log (what and when, no values).
- **[dev decision]** Bulk delete of students was split out of `student.write` into `student.delete` (Admin only), so a Cashier with student edit cannot delete students.
- Staff edit includes salary lines and leave/reactivate; Bank and IFSC stay visible to the Admin only. Student edit includes status change and fee start month.

## 2026-12-24: Teacher scope, P2 (owner)

- A Teacher uses only their own routes (`/api/teacher/...`), never the Admin student routes. The class comes from the server: login, staff record, class teacher of one section. Nothing about the class is read from the browser.
- **One teacher, one section; one section, one class teacher.** Enforced by unique indexes and a clear message.
- **Teacher login** is linked to an active teaching staff record, chosen from a list; one staff record can have one login. The Owner cannot create Teacher logins (they need a staff record); the school Admin does.
- A student outside the class is a 404. A Teacher with no class, no staff link, or a left staff record sees nothing.
- Teacher may edit name, father's name, mother's name, mobile, address. Anything else is refused with a 400 naming the field. Audit records field names only.
- Teacher sees a small student view (no date of birth, caste, IDs, bank, transport) and read-only fee amounts.
- **Cashier narrowing (owner):** with the student switch on, a Cashier cannot change status or fee start. Accountant staff edit keeps salary lines and leave (owner: "Accountant can also edit staff").
- **[dev decision]** Class teachers are stored in their own collection (`ClassTeacher`), so the Classes save does not touch them.

## 2026-12-24: Accountant screens, P3 (owner)

- The Accountant can make and pay expense vouchers, add adjustments, do petty cash (including reversing a petty entry), move money between cash and banks, and use the Fees & Receipts list with the Excel export. All of it goes directly into the books.
- **Expense reversal stays Admin-only** (owner: "do not add expense reversal"). Opening balance, bank setup and expense heads stay Admin-only.
- **No approval step for vouchers** (owner: "remove the approval also"). A new voucher is saved as approved, with the maker as the decider. The approve and reject routes and buttons are removed.
- **Old vouchers still waiting** (made before P3) are left as they are, shown as "Old (not approved)". They are not in the books. No migration was run.
- Cashier keeps the cash-in-hand balance on the dashboard (owner: keep it).
- Still OPEN: a second-person check for payments and reversals (audit B7).

## 2026-12-24: No reversals for money entries (owner)

- Expense reversal, payment reversal, voucher cancel and petty-cash reverse are removed from the whole system. Routes return 404. The Reversal requests tab, the waiting cards and the permission `expense.reverse` are gone. Old reversal records stay readable as history.
- Receipt cancellation (P4) is **not** touched. Rebate reversal is **not** touched.
- Voucher details can be edited (date, payee, particulars). The amount only by the Admin and only while nothing is paid and no adjustment exists (new permission `expense.amount.edit`). A staff voucher keeps payee and amount. The audit log names the fields only.
- A wrong payment cannot be undone. Wrong bank: use a transfer between accounts. Wrong amount paid: OPEN.
- Year close no longer counts waiting vouchers (nobody can approve them any more). Old waiting vouchers stay as they are.
- OPEN: payroll re-finalise at a lower net used to say "reverse the paid voucher first" (P5 to decide).

## 2026-12-25: Teacher class-wide fee list (owner)

- My Class has a Fees tab: every own-class student with billed, paid and due, head by head, and class totals. Read-only. Route `GET /api/teacher/fees`; the class comes from the server only. Up to 100 students are counted (a class is far smaller; a banner appears otherwise).
- The figures come from the same ledger code as the Admin screens.

## 2026-12-26: Refund received (owner)

- A wrong amount paid is fixed with "Refund received" on a payment: parts allowed, Admin and Accountant, direct entry, never edited or deleted. The closed-year lock covers refunds too (same lock as payments; not yet tested in a closed year).
- Money goes into cash or a chosen bank. Paid goes down and balance due goes up. Reports and the cashbook show it as "refund received", not as income.
- A payment under the Petty Cash head cannot be refunded this way (it also topped up the petty fund). OPEN if the owner wants that.

## 2026-12-25: Rebates are deleted, not reversed (owner)

- The rebate reversal is removed. The Admin deletes any rebate (active or an old reversed one) with a confirm click and no reason. The record is erased (Option B), so the old amount is not kept anywhere; the audit log says only that a rebate was deleted and when.
- A rebate is a concession, not a receipt, so no receipt points to it. The closed-year lock still blocks deleting a rebate of a closed year.

## 2026-12-28: Accountant can request a receipt cancellation (owner, P4)

- `receipt.cancel.request` is now Cashier and Accountant. The Admin still approves, rejects or cancels directly; the Accountant cannot decide or cancel.
- The Accountant does not see the Admin's cancellation list (`cancellation.view` stays Admin and Principal). They see the request status on the receipt.
- The reason stays required for every role (existing rule, W7). Owner answered "no" to the question about the Accountant's reason; read as "no change to the rule", flagged in the P4 report for confirmation.

## 2026-12-28: Receipt cancellation is direct and same-day only (owner, P4b)

- The approval step is removed ("too corporate for a local office"). Admin, Cashier and Accountant cancel a receipt directly, with a reason. Principal and Teacher cannot.
- A receipt can be cancelled only on the day it was issued (IST), for every role including the Admin. Checked on the server.
- Safeguard: the Admin sees every cancellation (who, when, why) in the Receipts list ("Cancelled" filter, also reached from the dashboard) and a "Receipts cancelled today" row on the dashboard. The Principal sees the dashboard row.
- Waiting requests are closed by `cancellations:close` (dry run, backup, `--apply --backup-taken`). Old request records stay as history. The earlier P4 decision (Accountant requests) is replaced by this one.
- OPEN: how to correct a wrong receipt found on a later day (no cancel, no reversal). Not built.

## 2026-12-29: Payroll has no approval step (owner, P5)

- The Accountant prepares AND finalises payroll. No "send for approval". Admin can also do everything. Principal and Cashier and Teacher cannot write.
- The Accountant also edits payroll settings and CL opening, and gets the Excel payroll export. Only the Admin reopens a finalised month (reason required), new permission `payroll.reopen`.
- Safeguard: the Admin dashboard shows the latest finalised month, by whom and when.
- Owner: "do not allow payment more than the voucher". Kept as the existing rules (salary voucher not above net pay; payment not above voucher). The old "re-finalise at a lower net" block was only written in the docs, never in code, so nothing was removed. OPEN: whether a re-finalise below an already paid voucher needs its own block.
- Wrong receipt found on a later day (P4b OPEN): owner says keep it wrong, decide later.

## 2026-12-30: Security hardening (owner, P6)

- Hard reset: an Owner-only screen (Owner > Schools > Erase data), off in production by default. All locks stay: server switch, reset key, security answer, the Owner's password, exact phrase, and a backup of that school in the last 15 minutes taken by its Admin.
- Rate limits: 600 requests a minute per signed-in user. A per-IP flood guard of 3000 a minute stays. Sign-in stays at 30 a minute per IP. (Numbers chosen with the owner's yes.)
- The hand-typed protected-route list is removed; with no sign-in set up every /api path answers 503.
- A failed school creation now removes the school and its profile as well as the sign-in account.

## 2026-12-31: UI standard (owner, AKSOFTECH UI Standard v2)

- The standard is adopted for the web app. It names React + MUI; the owner chose to keep Tailwind (no MUI, no new library). Same look, built with Tailwind tokens.
- Brand is purple (#654EA3, dark theme #9B85DE) for TVSM too. The sidebar becomes light. Order: U1 tokens, U2 shell, U3 shared components, U4 screens, U5 QA. Owner's fix list comes after the design work.
- Mobile bottom bar: the first 4 items of the role's own sidebar plus "More". Nothing is invented; each role sees only what the permission map allows.
- Dates still go through the date helpers (IST). Only the look of today's date changes (a small pill in the page header).
- Printed receipts and certificates are separate documents and are not restyled.
- U1 note: the "blue" colour scale is now the brand purple scale, so every page that used blue-* follows the brand. Text on the soft brand fill uses its own token (brand-ink) because plain brand text failed contrast in dark mode.

## 2027-01-01: Open items decided (owner)

- Wrong receipt found on a later day: the Admin alone can add a "correction note" to the receipt. The receipt and its numbers do not change; the audit log records what was wrong and why. Not built yet; needs a plan and the owner's "approved".
- Payroll re-finalise below an already paid voucher: blocked with the message "A paid voucher is above the new net pay. Fix the voucher first." Voucher details must be edited first (there are no money reversals). Not built yet; needs a plan and the owner's "approved".
- Second-person check for large payments (audit B7): not needed. The audit log records every payment.
- The Admin Danger zone card is removed from System Settings. The school-side reset route stays and always refuses.
