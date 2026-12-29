# Test plan

Last updated: 2026-12-13

## 1. Levels

| Level      | Tool                         | What it proves                              | Where it runs                           |
| ---------- | ---------------------------- | ------------------------------------------- | --------------------------------------- |
| Unit       | vitest                       | Pure logic: money, dates, allocation, rules | Local and CI                            |
| Database   | vitest + MongoMemoryReplSet  | Store behaviour, transactions, counters     | CI only (local mongod may not download) |
| Route      | vitest + supertest           | Each route, each role, each status code     | Local and CI                            |
| Permission | vitest (table-driven)        | Every route against every role              | Local and CI                            |
| Browser    | Manual, then automated later | Real screens, real sign-in                  | Staging on live URLs                    |
| Load       | scripts/loadTest.js          | 50 concurrent staff, fee-day peak           | Staging before release                  |

A green local run does not prove database behaviour. Check CI.

Run each package alone and report counts, failures and skips:

```
pnpm --filter @erp/shared test
pnpm --filter @erp/api test
pnpm --filter @erp/web test
```

## 2. Permission test table (required)

For every route, one row per role:

| Route                             | Owner | Admin | Cashier | Accountant | Teacher | Principal |
| --------------------------------- | ----- | ----- | ------- | ---------- | ------- | --------- |
| POST /receipts                    | 403   | 201   | 201     | 403        | 403     | 403       |
| POST /receipts/:id/cancel         | 403   | 200   | 200     | 200        | 403     | 403       |
| POST /receipts/:id/cancel-request | 404   | 404   | 404     | 404        | 404     | 404       |
| ...                               |       |       |         |            |         |           |

Fill the table from docs/ROLES.md. A route not in the table fails the build. (Target: add this check to CI.)

Teacher scope tests:

- Teacher reads a student in own class: 200.
- Teacher reads a student in another class: 404 (not 403, so the existence of the student is not revealed).
- Teacher PATCH with a locked field: 400 or 403, with a clear message. Database unchanged.
- Teacher PATCH with allowed fields: 200, audit entry with what and when, no values.

Money tests (must pass before release):

- Allocation: oldest first, across months and carry-forward heads.
- Mixed payment: lines sum to amount.
- Receipt numbers: 50 parallel receipts, no gaps, no duplicates.
- Idempotency: same key twice, one receipt.
- Cancellation: same day only (an earlier day is refused for every role), the receipt number stays, totals stop counting it, a failed audit rolls it back, cancelledOn counts it.
- Teacher fee list: own class only (query class ignored), head-wise figures, class totals, empty for no class, 403 for other roles.
- Refund received: money back into cash or bank, paid down and balance due up, parts allowed, never more than the payment (also when two run at once), same key replays, failing audit rolls back, another school gets 404.
- Rebate delete: Admin only, no reason, 204, 404 for an unknown or other school rebate, audit without values, DB test that the concession stops counting.
- Voucher edit: details change, amount locked after a payment, staff vouchers keep payee and amount, a failing audit rolls back. No reversal route exists (404).
- Payroll: Accountant finalises and exports; only the Admin reopens; Principal, Cashier and Teacher are refused on every write route; salary voucher cannot exceed net pay.

Built in P1: `packages/shared/src/permissions.test.js` (map rules, nav follows the map) and `apps/api/src/middleware/requirePermission.test.js` (unknown role and Owner refused everywhere; Principal refused on every write permission; Teacher only `school.view`; a static check that only `routes/owner.js` uses `requireRole`). Route-by-route Accountant tests come with P3.

Built in P1b: `apps/api/src/routes/accessRules.test.js` (only the Admin changes switches; on lets the Cashier edit, off refuses again; a switch gives only its own right; the Principal is refused with every switch on; bulk delete never switchable), `apps/api/src/services/accessStore.db.test.js` (real database, runs in CI), and the shared `canWith` tests.

Built in P2: `apps/api/src/routes/teacher.test.js` (own class only, 404 outside, locked fields refused, fees readable, Teacher refused on every other route), `classTeachers.test.js`, teacher-link cases in `users.test.js`, and `services/teacherScope.db.test.js` (real database: scope filter, one-teacher-one-section, one login per staff record; runs in CI).

## 3. Manual test checklist (per release)

Run on staging with fake school data. Mark each step pass or fail.

Sign-in and roles

- [ ] Admin signs in with School ID. Sees all menus.
- [ ] Cashier sees no Cashbook, Expenses, Petty Cash, Bank & Cash.
- [ ] Accountant sees Receipts (all), Expenses, Bank & Cash, Cashbook, Payroll (prepare only).
- [ ] Teacher sees only own class students; no admissions, no transport.
- [ ] Principal: no buttons that write; can download reports.
- [ ] Owner panel not visible to school users.

Fees

- [ ] Collect a fee, mixed cash and UPI. Receipt printed. WhatsApp share works (once built).
- [ ] Cashier cancels a receipt made today, with a reason. It shows CANCELLED at once.
- [ ] A receipt of an earlier day has no cancel button (Admin too).
- [ ] Admin dashboard shows "Receipts cancelled today"; clicking opens the Cancelled list with who, when and why.
- [ ] Cashier requests a concession. Admin approves. It applies only after approval.

Accounts

- [ ] Accountant creates an expense, pays it, edits its details.
- [ ] Deposit cash to bank. Cash in hand and bank balances move.
- [ ] Cashbook totals match receipts and payments.

Payroll

- [ ] Accountant uploads attendance, finalises the month and downloads Excel. No Reopen button for the Accountant. Admin sees Reopen and the dashboard line "Payroll ... finalised by ...".

Certificates

- [ ] Issue TC. Number appears. Print. Reprint keeps the number.

Sessions

- [ ] Close a session. Writes to it are refused.

## 4. Release gate

A release goes to a school only when:

1. All automated tests pass in CI.
2. Permission table is complete.
3. Manual checklist passed on staging.
4. Backup and restore tested.
5. Owner approved in writing.
