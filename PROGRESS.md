# Progress

Status values: Not started / In progress / Built (not verified) / Verified / Done.
Only "Done" means the phase is finished. A phase is Done when its Definition of Done is met (CLAUDE.md) and the owner approves.
Last updated: 2026-12-22

## Current phase: P1 (roles and permission map)

On `feat/p1-roles-permissions`. Built, not verified in a browser.
Done: one permission map in `packages/shared/src/permissions.js`; every school route uses `requirePermission(name)` (only `routes/owner.js` keeps `requireRole("owner")`); Accountant role is assignable (read-only for now); Teacher exists in the map with `school.view` only and is hidden from the role lists until P2; the Cashier no longer sees the Cashbook; an unknown role fails password checks.
Not done (later phases): Accountant writes (P3 expenses, cash, deposit; P4 cancellation requests; P5 payroll prepare); Teacher scope (P2).
B8, advance carry-forward, forgot password and the Owners screen are merged on main.

## Earlier: B9 (year change and dues)

B9 merged (#54); B10 merged (#53).
Not verified: a browser click-through on the live site. Not handled: a credit left after a fee is reduced does not seem to carry over at year close (found by reading the code, not tested).
Next, on the owner's command: P1.

## Earlier: B10 (next-year admissions)

P0 is merged (#52). B10 is built on `fix/b10-joining-month`, waiting for the owner to check and merge.
Mid-session joiners stay billed June to March (owner, 2026-12-13); only next-year admissions changed.
Not verified: a browser click-through on the live site. Children admitted for next year before this change must be corrected by hand on Edit student.

## Phases

| Phase                                | Scope                                                                                                                                               | Status               |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| P0. Verify baseline                  | Stop-the-line fixes (audit B1 to B5, W15, U1, U3, U4, U5, U10, U11), warnings, second-school isolation test.                                        | Built (not verified) |
| P1. Roles and permission map         | Add `accountant` and `teacher` roles. Build the permission map. Explicit password minimums. Remove Cashbook from Cashier. Permission test table.    | Not started          |
| P2. Teacher scope                    | Class teacher per section. User to Employee link. Own-class list and detail. Basic edit with locked fields.                                         | Not started          |
| P3. Accountant screens               | Expenses, reversal, deposit to bank, receipts (all), accounts reports. Confirm direct entry rules.                                                  | Not started          |
| P4. Cancellation requests            | Cashier and Accountant request. Admin approve or reject. Admin direct cancel. Verify existing code (kept from main).                                | Not started          |
| P5. Payroll approval                 | Accountant prepares and sends. Admin approves. Payment only after approval.                                                                         | Not started          |
| P6. Security hardening               | Known weak points (SECURITY.md section 8). Per-user rate limits. Import size limit. Hard reset decision and change. Generated protected-route list. | Not started          |
| P7. Licence and limits               | Plan, student limit, expiry, read-only when expired.                                                                                                | Not started          |
| P8. Photos and documents             | Storage decision. Student photo.                                                                                                                    | Not started          |
| P9. WhatsApp sharing                 | Mechanism decided. Receipt share. Due reminders.                                                                                                    | Not started          |
| P10. Examination                     | Marks (MP Board, percentage, grades by class and exam), admit cards, results, time table.                                                           | Not started          |
| P11. Attendance API                  | Connect the attendance website (students and staff). Remove eTime PDF import after it is live.                                                      | Not started          |
| P12. Certificates, ID cards, reports | TC and Bonafide refinements, ID cards, remaining reports.                                                                                           | Not started          |

## Existing work (from repo review, 2026-12-12)

| Item                                     | Status                                                                                    | Note                            |
| ---------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------- |
| Fee collection, receipts, mixed payments | Built (not verified in browser)                                                           |                                 |
| Rebates, concessions                     | Built (not verified)                                                                      |                                 |
| Receipt cancellation request flow        | On `main`                                                                                 | Keep. PR #49 must not remove it |
| Expenses, petty cash, bank and cash      | Built (not verified)                                                                      |                                 |
| Payroll                                  | Built (approval to change)                                                                |                                 |
| Students, import, promotion              | Built (not verified)                                                                      |                                 |
| Owner panel, school users, Owners screen | Built. "Separate login" removed 2026-12-20. Owners screen: PR open (not browser-verified) |                                 |
| Hard reset                               | School roles refused (P0)                                                                 | Owner screen in P6              |
| TC and Bonafide                          | Built (not verified)                                                                      |                                 |
| Field encryption                         | Built. Key setup and data encryption run status unknown                                   | Check Railway                   |
| Dependency audit                         | PR #45 on `main`                                                                          |                                 |
| Attendance                               | Not built                                                                                 | Via API later                   |
| Exams                                    | Not built                                                                                 | Later                           |

## Open pull requests and branches

| PR  | Status             | Action                                                                          |
| --- | ------------------ | ------------------------------------------------------------------------------- |
| #45 | Closed             | Dependency fix is on `main`                                                     |
| #46 | Closed, not merged | The "Separate login" repair was on `main` and is removed on 2026-12-20          |
| #49 | Closed, not merged | Owner asked to close it on 2026-12-13. It removed receipt cancellation requests |

## Blocked or waiting

- Owner answers to OPEN items in docs/PRD.md, docs/ROLES.md, docs/WORKFLOWS.md.
- Owner approval of each phase.

## Definition of Done (per phase)

- Scope done as written in docs. Requirement IDs covered.
- Tests pass in CI, including permission table for changed routes.
- Manual checklist (TEST_PLAN.md) passed on staging.
- Docs and this file updated.
- Owner approved in writing.
