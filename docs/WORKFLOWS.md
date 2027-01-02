# Workflows

Each workflow lists who does it, the steps, and the checks the system must make. OPEN items are unanswered.
Last updated: 2026-12-13

## W1. Aksoftech creates a new school (Owner)

1. Owner logs in to the Owner panel (separate from school logins).
2. Owner creates the school: name, School ID (affiliation number), first Admin's name, email, and password.
3. System creates the school, its profile, and the first Admin login. It refuses a duplicate School ID or email.
4. Owner sets the licence plan, student limit, and expiry date.
5. Owner gives the Admin the School ID, email, and password (by hand, not by chat).

Checks: the Owner account is never changed by school actions. The Owner's school view shows counts and login activity only, never fee or student values.

## W2. First-time school setup (Admin)

1. Log in with School ID, email or username, and password.
2. School profile: name, address, letterhead, receipt format.
3. Create the financial year and the session (June to March).
4. Set up bank accounts (one or more) and which account receives each payment mode.
5. Classes, sections, and streams (11th and 12th).
6. Assign a class teacher to each section on the Classes page (decided 2026-12-24: one section has one class teacher, and one teacher has one section only).
7. Fee heads and fee structure per class (monthly, quarterly, yearly, as the school decides). Save a draft, then Finalize to lock it. Later changes: Admin only, with a preview and a reason.
8. Import students from the Excel template. Check counts and totals against the old records.
9. Import old dues (carry-forward), split into "School fees" and "Transport".
10. Set the receipt start number (Admin setting; value OPEN, item 3). It locks after the first live receipt.
11. Create staff logins (W3).
12. Run the checklist in docs/DEPLOYMENT.md before live use.

## W3. Create a staff login (Admin)

1. Students and Staff > Users > Add user.
2. Enter name, email (unique across the platform), role, and password (minimum per role, see ROLES.md).
3. For a teacher, pick the staff record from a list of active teaching staff (User.employeeId). One staff record, one login (decided 2026-12-24).
4. Save. The system writes an audit entry. The person signs in with School ID, email, and password.
5. To give a second role, create a second account with a second email.

## W4. Admit a student

1. Admin or Cashier opens New Admission and enters it. Admin decides.
2. Enters name, parents, class, section or stream, date of birth, contact, address, category, and photo (photo from P8).
3. System checks duplicate admission number and required fields. The admission number locks once any entry exists; Admin can change it only at zero entries.
4. Admission fee is charged once, as a fee head, only for new admissions.
5. Student is saved as active. Audit entry written.
6. A mid-session joiner is billed June to March; relaxation is a rebate by Admin.
7. A next-year admission (New Admissions session later than the current year, or "Fees start from: next session" on Add Student) is charged nothing this year, is billed from June of that year and is left out of this year's promotion. Admin can change it only while there is no receipt, rebate or old fee.

## W5. Collect a fee (Cashier, Admin)

1. Search the student (name, admission number, or phone).
2. The screen shows dues per month and per head. Previous-session dues show as two heads.
3. Enter the amount the parent pays, and split it into payment lines: cash, UPI, cheque (cheque number and bank), or a mix.
4. The system allocates the payment to the oldest dues first. In the same month, school fee first, then other heads (Admin can reorder).
5. Any amount is accepted until session end. More than the dues becomes advance credit, which is non-refundable. At year close an unused advance (money left after a fee was reduced) is carried to the next year as "Advance adjusted": it pays Old Fees of the same module first, then the oldest dues; school and bus stay apart; it is not money received. There is no late fee.
6. Confirm. The system writes the receipt with the next number for the financial year, in one transaction, with an Idempotency-Key. Repeating the same request does not create a second receipt.
7. Print the receipt. Optionally share a WhatsApp message to the parent (wa.me link now, Cloud API later).
8. The receipt is immutable from here. Any correction is a cancellation or a reversal (W7).

Checks: receipt total equals the sum of payment lines. Receipt numbers have no gaps. Cashier cannot change an issued receipt.

## W6. Concessions and rebates

Concession (admission, exam, school and transport heads):

1. Cashier enters the request with the printed form, signed by the parent and the admin office. The rule text is written by the owner. Each form has a version number.
2. Admin approves or rejects. It applies only after approval.

Rebate (sibling and every rebate type):

1. The March rebate applies only if each month June to February is fully paid.
2. If not, the rebate is cancelled and the remaining fees move to next year's old dues.
3. Rebate timing and the bill line that carries it: OPEN.

Deleting a rebate (owner 2026-12-25): the Admin clicks Delete on the Rebates screen and confirms. No reason is asked. The rebate stops counting at once (the student owes the amount again) and its record is erased for good, whatever its status. There is no rebate reversal any more. The audit log records that a rebate was deleted and when, never the amount.

## W7. Cancel a receipt (Admin, Cashier or Accountant)

Owner decision 2026-12-28: no approval step.

1. Open the receipt. Click "Cancel receipt". Enter the reason (required) and confirm.
2. The receipt is cancelled at once. The number stays in the sequence, marked CANCELLED. Its payments stop counting, so those fees become payable again.
3. Only on the day the receipt was issued (IST), for every role including the Admin. On a later day the button is hidden and the server refuses.
4. Who cancelled, when and why is saved and written to the audit log.
5. The Admin watches: "Receipts cancelled today" on the dashboard, and the Receipts list with the Cancelled filter.

W8 (approve or reject a cancellation) and W9 (Admin direct cancel) were removed. A mistake found on a later day: the Admin adds a correction note to the receipt (permission `receipt.note`, Admin only, any day, 3 to 500 characters). The receipt, its numbers and its print do not change. Notes are insert-only (no edit, no delete), shown under the receipt to everyone who can open it, and the audit log records that a note was added, never its text.

## W10. Record an expense (Admin or Accountant)

1. Expenses > New voucher. Pick the head, payee, amount, date, and mode (cash, bank, cheque).
2. Save. The voucher is recorded directly. No approval.
3. Pay it: choose the bank account or cash, and for a cheque, the cheque number. Payment is one transaction.
4. The voucher and the payment are immutable. Corrections use W11.

## W11. Fix an expense voucher (no reversal exists; owner 2026-12-24)

1. Open the voucher. Click "Edit details". Admin or Accountant can change date, payee and particulars (a staff voucher keeps its payee).
2. The amount can be changed only by the Admin, and only while nothing is paid and no adjustment exists. After that, use "Add adjustment".
3. A wrong payment cannot be undone. A payment from the wrong bank is fixed with a transfer between the two accounts. A wrong amount paid is fixed with "Refund received" (W11b).
4. The audit entry names the fields changed, never the values.

## W11b. Refund received (owner 2026-12-25)

1. The payee gives back money from a payment (paid twice, too much). Open the voucher. On the payment click "Refund received".
2. Enter date, amount (up to what is left of that payment, in parts if needed), where the money came back (cash or a bank), why, and optionally who returned it.
3. Cash or bank goes up. The voucher's paid figure goes down and its balance due goes up again. The cashbook shows "refund received".
4. A refund cannot be edited or deleted. A payment under the Petty Cash head cannot be refunded this way. Admin or Accountant, direct entry, one Idempotency-Key per refund.

## W12. Deposit cash to bank (Admin or Accountant)

1. Cash & Bank > Deposit to bank.
2. Enter the date, amount, bank account, and deposit details (slip number, reference).
3. System moves the amount from cash in hand to the bank. Cash-in-hand must not go negative (OPEN: allowed or blocked?).
4. Audit entry written.

## W13. Payroll: prepare and finalise

Owner decision 2026-12-28: no approval step.

1. Admin or Accountant opens Payroll, sets the month's settings and uploads the attendance (eTime PDF until the API is ready).
2. They enter leave, advances and extras, review the pay and click "Finalise month". The month is frozen and who and when are saved and audited.
3. Excel and salary slips are available after finalising. The Principal can download Excel.
4. Only the Admin can reopen a finalised month, with a reason. The old snapshot stays as history.
5. The product records the run only. Payroll payment is not recorded in the product. A salary voucher cannot be more than the month's net pay, and a payment cannot be more than its voucher.
6. The Admin dashboard shows the latest finalised month, by whom and when.

## W14. Teacher edits a student's basic details

1. Teacher opens My Class. The list shows only the section where they are class teacher. The class comes from the server (login, staff record, class teacher), never from the browser.
2. Opens a student. Edits name, parents' names, phone or address (photo comes with P8). Fee amounts are shown read-only.
3. Clicks Save. Server checks the teacher's class and the field list. Locked fields are refused.
4. Audit entry: what changed and when. Never the values.

## W15. Issue a Transfer Certificate or Bonafide (Admin)

1. Open Transfer Certificate (or Bonafide). Pick the student.
2. Missing data is asked once and saved to the student (for example, nationality, first admission date).
3. All dues due till today must be clear (there is no override). An amount that cannot be collected is rebated first. If an older year is unpaid and not closed, close it first.
4. Issue: the TC number is taken from its counter. The certificate is immutable after issue.
5. Print. Reprint does not change the number.
6. Student with a TC is marked inactive with the reason.

## W16. Promotion and session close (Admin)

1. Session > Promotion. Review each class. Promote, hold back, or leave. Admin retypes own password to run it (typed year: OPEN, item 4). There is no settings PIN.
2. Unpaid dues carry forward as the two heads (W2 step 9 rules).
3. Close the session: no further writes to that session's financial records (read-only).
4. The Admin closes by hand, on or after 31 March. Until then, a student who owes for the old year cannot pay or get a TC, and the dashboard warns. Closing on 31 March stops money entries for the rest of that day.

## W16b. Manage Owners (Owner)

1. Owner > Owners lists every Owner with status and last sign-in, and the recent Owner actions.
2. Add Owner: name, a NEW email, password of 12 or more characters. An email that already has any login (Owner or school) is refused.
3. Edit: name only. The email is never changed (to use another email: add a new Owner, then delete the old one).
4. Reset password: 12 or more characters; the person is signed out everywhere.
5. Switch off: the person is locked out at once (record, Firebase account and open sessions). Switch on reverses it.
6. Delete: erases the sign-in account. Refused for yourself, for the last active Owner, and while any school login uses the same sign-in account. Past Owner actions keep the name as plain text.
7. Every action is written to the Owner audit (what and when, never a password).

## W17. Reset a password

- School staff: Admin > Users > Reset password. The person signs in with the new password. Old sessions are signed out.
- Admin of a school: Owner > school > Users > Reset password.
- Anyone who forgot their own password (every role, and the Owner): on the sign-in screen press "Forgot password?", enter the email, and open the link Firebase emails. The screen shows the same message whether or not the email has an account. The link works once and for a short time. OTP by SMS or email is OPEN (needs a paid service; not built).
- Shared login (same account as the Owner): not allowed. The system refuses to create one and refuses to change one; contact support. ("Separate login" was removed on 2026-12-20.)

## W18. Renew or upgrade a licence (Owner)

1. Owner records the new plan and expiry date.
2. Mid-year upgrade charge = the remaining part of the higher package + ₹500. Invoice is issued outside the product.
3. When the licence expires, the school is read-only.

## W19. Hard reset

Owner only. Off in production by default (server setting). See docs/SECURITY.md section 5.

1. The school's Admin downloads a backup (Backup page).
2. Within 15 minutes the Owner opens Owner > Schools, clicks "Erase data" on that school, and fills in: own password, reset key, security answer, the reason, and the exact phrase.
3. The server checks every lock, writes the Owner audit, then erases the school's students, fees, receipts, vouchers, certificates, admissions and numbers. Users, Fee Structure, settings and audit log stay.
4. A refused try (wrong key, answer or password) is written to the Owner audit, never the secret.
