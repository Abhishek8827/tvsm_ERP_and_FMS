# TVSM School ERP (Aksoftect ERP) - Code Guide

Read this before changing anything. Written for Abhishek, in plain words.
Version 2, updated after owner decisions.

---

## 0. Read first

- **Rules and status live here:**
  - `CLAUDE.md`: working rules for every session
  - `PROGRESS.md`: phases P0 to P12 and what is done
  - `DECISIONS.md`: owner decisions, dated
  - `docs/`: PRD, ROLES, WORKFLOWS, REQUIREMENTS, SECURITY, DATA_MODEL, TEST_PLAN, DEPLOYMENT
- **Known problems and their status:** `docs/AUDIT_STATUS.md`
- **Current phase:** P0 (baseline check and stop-the-line fixes). Nothing new is built until the phase before it is 100% done and you approve.
- **If this guide and DECISIONS.md disagree, DECISIONS.md wins.** Tell Claude so this guide gets fixed.

---

## 1. The big picture

The project is ONE folder with THREE parts (a "monorepo"):

| Part                      | Folder            | What it is                                                                     | Runs where       |
| ------------------------- | ----------------- | ------------------------------------------------------------------------------ | ---------------- |
| Website (what people see) | `apps/web`        | React pages, buttons, forms                                                    | Vercel (browser) |
| Server (the brain)        | `apps/api`        | Express + MongoDB. Checks login, role, rules, saves money data                 | Railway          |
| Shared rules              | `packages/shared` | Plain JavaScript used by BOTH: fee maths, receipt numbers, roles, sidebar list | Inside both      |

Other services:

- **MongoDB Atlas:** the database.
- **Firebase Authentication:** login. Role and school (tenantId) are stored as custom claims and checked on the server for every request.

**Golden rule:** the website only ASKS. The server DECIDES. Every rule that matters (who may do what, how much a fee is, receipt numbers) is checked again on the server.

**Money** is stored as whole PAISE (Rs 10 = 1000). Never use decimals for money.
**Dates** are stored in UTC and shown in IST.
**Financial year** runs April to March. **School session** runs June to March.

---

## 2. What happens when someone clicks "Collect"

1. Page `apps/web/src/pages/CollectFee.jsx` builds the form and calls `api('/api/receipts', {...})`.
2. `apps/web/src/api/client.js` adds the login token and the Idempotency-Key, and retries if the server is waking up.
3. Server `apps/api/src/app.js` receives it. It runs, in order: request id, security headers, rate limit, login check (`middleware/authenticate.js`), then finds the route.
4. Route `apps/api/src/routes/receipts.js` checks the ROLE (`middleware/requireRole.js`), checks the input shape (Zod), and works out what to charge.
5. Service `apps/api/src/services/stores.js` (the receipt store) opens a DATABASE TRANSACTION: takes the next gap-free number, saves the receipt, writes the audit entry. All or nothing.
6. Models in `apps/api/src/models/*.js` describe what is saved in MongoDB (Receipt, Student, ...).
7. The answer goes back; the page shows the receipt.

**To find "where is X done":** look in this order: page → route → service → model.

---

## 3. Folder map

### Server `apps/api/src`

| Folder / file            | Job (in one line)                                                                                                       |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `server.js`              | Starts the server and connects the database                                                                             |
| `app.js`                 | Builds the Express app and lists every route. A NEW route file must be added here                                       |
| `config/env.js`          | Reads and checks environment variables (secrets live only here, never in code)                                          |
| `db.js`                  | MongoDB connection and index setup                                                                                      |
| `auth/`                  | Firebase token checking helpers                                                                                         |
| `middleware/`            | `authenticate` (who are you), `requireRole` (are you allowed), `errorHandler` (clean errors), `requestId`               |
| `plugins/tenantScope.js` | Makes every query carry the school id (`tenantId`) so schools can never mix                                             |
| `routes/*.js`            | ONE file per feature. Defines the URL, the allowed roles, input checks. Thin: calls services                            |
| `services/*.js`          | The real work. Files ending `Store.js` talk to the database (transactions, counters). Other files are pure calculations |
| `models/*.js`            | MongoDB shapes. `Immutable.js` is the lock that stops receipts and ledger rows being edited or deleted                  |
| `scripts/`               | Command-line tools: seed users, reset test data, load test                                                              |
| `*.test.js`              | Automated tests, next to the code they test                                                                             |

### Website `apps/web/src`

| Folder / file      | Job                                                                                                                        |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `main.jsx`         | Starts React                                                                                                               |
| `App.jsx`          | The route table: which URL opens which page, and which role may see it. Also the start screen                              |
| `api/client.js`    | The ONLY place that talks to the server. Token, retry, error messages                                                      |
| `auth/`            | Firebase login, current user and role, idle logout (10 minutes)                                                            |
| `layout/`          | `AppShell.jsx` = sidebar and top bar. `NavIcon.jsx` = sidebar icons                                                        |
| `pages/`           | One file per screen. `pages/certificates/` = parts of the TC and Bonafide screen                                           |
| `components/ui/`   | Reusable pieces: Button, Card, Table, Dialog, Input, Toast, ErrorState                                                     |
| `lib/`             | Helpers: print HTML (`certificateHtml.js`, `letterhead.js`, `printHtml.js`), rupee formatting (`rupees.js`), WhatsApp link |
| `styles/index.css` | Tailwind and global styles                                                                                                 |

Printing works in the browser (print HTML is built in `lib/`). There is no server-side PDF generator today.

### Shared `packages/shared/src`

| File                                                                                                                | Job                                                        |
| ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `roles.js`                                                                                                          | The roles AND the sidebar list (`NAV_ITEMS`, `NAV_GROUPS`) |
| `fees.js`                                                                                                           | Fee months (June to March), due day, late-fee maths        |
| `collect.js`                                                                                                        | Receipt number format and payment splitting rules          |
| `financialYear.js`                                                                                                  | Financial year April to March, IST dates                   |
| `money.js`                                                                                                          | Paise and rupees                                           |
| `certificates.js`, `classes.js`, `admissions.js`, `expenses.js`, `transport.js`, `rebateCategories.js`, `school.js` | Rules and lists for those features                         |

**Roles today:** the code has three roles: `admin`, `principal`, `cashier` (`roles.js`). Planned: `accountant` and `teacher` (phases P1 and P2). The Owner is a separate platform account. It is not one of the school roles.

---

## 4. Screen → files table ("I want to change ...")

| Screen (sidebar name)                                            | Web page                                                                                        | Server route                                             | Server service                                         |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------ |
| Dashboard                                                        | `pages/Dashboard.jsx`                                                                           | `routes/adminDashboard.js`                               | `services/feeSummary.js`                               |
| Collect Fee                                                      | `pages/CollectFee.jsx`                                                                          | `routes/receipts.js`                                     | `services/stores.js`, `feePlan.js`, `receiptSplits.js` |
| Receipts / print                                                 | `pages/Receipts.jsx`, `ReceiptView.jsx`                                                         | `routes/receipts.js`, `cancellations.js`                 | `stores.js`                                            |
| Approvals                                                        | `pages/Approvals.jsx`, `CertificateApprovals.jsx`                                               | `routes/cancellations.js`, `certificates.js`, `money.js` | `stores.js`, `moneyStore.js`                           |
| Fees Database                                                    | `pages/FeesDatabase.jsx`, `StudentFeeDetails.jsx`                                               | `routes/feesDatabase.js`                                 | `services/feesDatabase.js`                             |
| Rebate and Concession                                            | `pages/Rebates.jsx`                                                                             | `routes/rebates.js`                                      | `services/rebateStore.js`, `rebates.js`                |
| Transport Fees                                                   | `pages/Transport.jsx`                                                                           | `routes/transport.js`                                    | `services/stores.js`                                   |
| Student Directory and profile                                    | `pages/Students.jsx`, `StudentProfile.jsx`, `StudentForm.jsx`                                   | `routes/students.js`                                     | `services/stores.js`                                   |
| New Admissions                                                   | `pages/NewAdmissions.jsx`                                                                       | `routes/admissions.js`                                   | `services/admissionStore.js`                           |
| Certificates (TC and Bonafide)                                   | `pages/TcBonafide.jsx` or `pages/certificates/*` (confirm the name, see section 3 of the reply) | `routes/certificates.js`                                 | `services/certificateStore.js`, `certificates.js`      |
| Cashbook                                                         | `pages/Cashbook.jsx`                                                                            | `routes/cashbook.js`                                     | `services/cashbookStore.js`, `cashbook.js`             |
| Expenses                                                         | `pages/Expenses.jsx`, `ExpenseVoucher.jsx`, `PayVoucherDialog.jsx`                              | `routes/money.js`                                        | `services/moneyStore.js`                               |
| Petty Cash                                                       | `pages/PettyCash.jsx`                                                                           | `routes/money.js`                                        | `services/moneyStore.js`                               |
| Bank and Cash                                                    | `pages/BankCash.jsx`                                                                            | `routes/money.js`                                        | `services/moneyStore.js`                               |
| Reports and Analytics                                            | `pages/Reports.jsx`, `lib/reportsHtml.js`                                                       | `routes/reports.js`                                      | `services/reportsStore.js`, `reports.js`               |
| Audit Trail                                                      | `pages/AuditLog.jsx`                                                                            | `routes/auditLog.js`                                     | `services/audit.js`, `auditRetention.js`               |
| Fee Structure                                                    | `pages/FeeStructure.jsx`                                                                        | `routes/feeStructure.js`                                 | `services/stores.js`                                   |
| Data Import                                                      | `pages/DataImport.jsx`, `ImportStudents.jsx`, `ImportOldFees.jsx`                               | `routes/studentImport.js`, `oldDuesImport.js`            | `services/studentImport.js`, `oldDuesImport.js`        |
| Users and Permissions                                            | `pages/UsersSettings.jsx`                                                                       | `routes/users.js`                                        | (inside the route)                                     |
| System Settings (backup, reset)                                  | `pages/SystemSettings.jsx`                                                                      | `routes/backup.js`, `hardReset.js`                       | `services/backup.js`, `dataReset.js`, `hardReset.js`   |
| Session                                                          | `pages/Session.jsx` (confirm it exists, see section 3 of the reply)                             | `routes/session.js`                                      | `services/sessionClose.js`                             |
| Owner panel (platform only)                                      | Find the file with `git ls-files apps/web/src/pages \| grep -i owner`                           | `routes/owner.js`                                        | (inside the route)                                     |
| Login                                                            | `pages/Login.jsx`                                                                               | `routes/auth.js`                                         | `auth/`                                                |
| Coming soon (marks, admit cards, results, attendance, timetable) | `pages/ComingSoon.jsx`                                                                          | none yet                                                 | none yet                                               |

---

## 5. Recipes (how to do common changes)

### Change a label, colour or text

Search the text in `apps/web/src` (VS Code: Ctrl+Shift+F). Edit it. Sidebar names live in `packages/shared/src/roles.js`.

### Add or hide a sidebar item

Edit `packages/shared/src/roles.js`:

- `NAV_ITEMS`: add `{ key, group, label, path, roles }`. `roles` = who sees it.
- `NAV_GROUPS`: the category headings, in order.
- Icon: add the same `key` in `apps/web/src/layout/NavIcon.jsx`.
- Until the real page exists, the item opens "Coming soon" automatically.
- **Hiding the link is NOT security.** The server route must also check the role.

### Build a real page for a sidebar item

1. Create `apps/web/src/pages/MyPage.jsx`.
2. In `apps/web/src/App.jsx` add `<Route path="/my-path" element={<MyPage />} />` and take the item out of the "coming soon" list.
3. Fetch data with `useQuery({ queryKey: [...], queryFn: () => api('/api/my-thing') })`.
4. Show 4 states every time: loading, empty, error, success.

### Add a new server feature (route)

1. Model (if new data): `apps/api/src/models/MyThing.js`. Always include `tenantId`. Register it in `services/dataReset.js` (`PLAN`). A test fails until you do.
2. Service: `apps/api/src/services/myThingStore.js` (database work).
3. Route: `apps/api/src/routes/myThing.js` with `requireRole(...)` on every URL.
4. Mount it in `apps/api/src/app.js`.
5. Write a test next to it (`myThing.test.js`): who is allowed, who gets 403, bad input gets 400.

### Add a new role (planned in P1)

Every place below must change together, and each change needs a test:

1. `packages/shared/src/roles.js`: add the role to `ROLES`.
2. `apps/api/src/routes/owner.js`: the user body schema (`z.enum(ROLES)`).
3. `packages/shared/src/passwords.js`: an explicit password rule for the role. An unknown role must fail, never fall back.
4. Route checks: `requireRole(...)` on each route the role may use.
5. Permission test table: one row per route per role.

### Change a fee rule (due day, months)

`packages/shared/src/fees.js`. Both server and website use it. Run all tests after. The due day is a setting: System Settings → Fee due date (not code).

### Change the receipt number format

`packages/shared/src/collect.js` → `receiptNumber()`. Old receipts keep their old numbers. **Do not change the start number** until the owner answers the receipt-number question (audit W13).

### Change a printed certificate or receipt

- `apps/web/src/lib/certificateHtml.js` (TC, Bonafide)
- `lib/letterhead.js` (school heading)
- `pages/ReceiptView.jsx` (receipt)
- The school logo file is `apps/web/public/logo.jpg`.

---

## 6. Rules you must not break

- **Money** = integer paise. Never decimals.
- **Never edit or delete** a receipt, ledger row or issued certificate. Corrections = new reversal entries.
- **Every write that creates something** needs an Idempotency-Key (double-click safe).
- **Numbers** (receipt, TC, voucher) come from counters inside a transaction. Never compute "last + 1" by hand.
- **The audit log is append-only.** It records what and when, never the values.
- **Permissions are checked on the server.** The website hiding a button is only for looks.
- **Every model has `tenantId`** (the school). Queries without it are refused.
- **Owner and school logins stay separate.** Never merge them.
- **Hard reset** is Owner only and off in production. Never reset receipt counters.
- **Principal** is view and download only. Principal approves nothing.
- **Concessions:** Cashier requests, Admin approves (planned P4).
- **Admission number change:** Admin only, and only when the student has no entries.
- **Rebate:** given only after all of that session's dues are paid. Not applied if the session changes first.
- **Never commit** `files.txt`, `log.txt`, `status.txt`, `.env` files, backups or repomix output.
- **Never change TVSM's numbers.**
- **Never write business rules** into code without the owner's answer. If it's not in DECISIONS.md, it's OPEN.
- **Secrets** only in `.env` files, Railway or Vercel settings. Never in code, never in chat.

---

## 7. Daily commands (run in the project folder)

| Command                              | What it does                                               |
| ------------------------------------ | ---------------------------------------------------------- |
| `pnpm install`                       | Installs packages (after pulling new code)                 |
| `pnpm dev` (or the two dev commands) | Starts server (port 4000) and website (port 5173)          |
| `pnpm test`                          | Runs ALL tests (needs internet once for the test database) |
| `pnpm lint`                          | Finds code mistakes                                        |
| `pnpm format:check` / `pnpm format`  | Checks or fixes code style (Prettier)                      |
| `pnpm --filter @erp/web build`       | Builds the website like Vercel does                        |

**Important:** GitHub CI does NOT run `format:check` yet (audit B5). It is being fixed in P0. Until then, run all three checks yourself before every commit:

```
pnpm lint
pnpm format:check
pnpm test
```

Also note: local runs skip the database tests if MongoDB can't be downloaded. A green local run does not prove database behaviour. Check the CI result.

---

## 8. Where things are deployed

- **Website:** Vercel. Needs `VITE_API_BASE_URL` and the Firebase web settings. No private keys here.
- **Server:** Railway. Needs the variables listed in `apps/api/.env.example`. Names only are in the repo. Values are only in Railway.
- **Database:** MongoDB Atlas. Turn on continuous (point-in-time) backup, then do one restore test.
- **Login:** Firebase. Turn off self sign-up in the Firebase console.

### Variables to know (names only)

| Name                          | Where   | Rule                                                                                                              |
| ----------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                    | Railway | `production` on the live server                                                                                   |
| `MONGODB_URI`                 | Railway | Atlas connection. Secret.                                                                                         |
| `CORS_ORIGIN`                 | Railway | The live website address only. Never `localhost` in production.                                                   |
| `DEFAULT_TENANT_ID`           | Railway | Set for the first school                                                                                          |
| `FIELD_ENCRYPTION_KEY`        | Railway | Encrypts Aadhaar and bank fields. **If lost, that data is lost.** Keep a copy in a password manager, not in chat. |
| Firebase admin settings       | Railway | Required in production                                                                                            |
| `FIREBASE_AUTH_EMULATOR_HOST` | Railway | **Must NOT be set in production.** It can switch off login checks (audit B4).                                     |
| Hard reset switch             | Railway | Keep it OFF in production (see `docs/DEPLOYMENT.md`)                                                              |

---

## 9. How a change reaches the live app

1. Start from an up-to-date `main`.
2. Create a branch for one phase or one fix (for example `feat/p1-roles-permissions` or `fix/cors-school-id`).
3. Build, test, push the branch, open a PR.
4. CI must be green (including the database tests).
5. Check the Vercel preview with the clicks in the test plan.
6. **Owner merges.** Claude never merges.
7. Vercel and Railway deploy automatically after merge.
8. Check sign-in on the live site.
9. Update `PROGRESS.md` in the same PR.

Never push directly to `main`. Never force-push `main`.

---

## 10. Known problems right now

The full list with status and phase is in `docs/AUDIT_STATUS.md`. The most important:

- **B1:** sign-in can be blocked by CORS. Fix first (P0).
- **B2:** one school can see another school's student names on the dashboard (P0).
- **B3:** editing a student can revert an earlier edit (P0).
- **B5:** CI is red, and database tests can skip silently (P0).
- **B7:** one Admin can raise, approve, pay and reverse an expense. Owner decision needed.
- **B8:** a new year's fee structure needs a developer command. Needed before 1 April 2027.

---

## 11. Who decides

- **The owner decides business rules.** Claude asks, never assumes.
- **Claude builds only the approved plan,** one phase at a time, then stops for approval.
- **The owner merges pull requests.**

---

## 12. Case-sensitive file names

File names are case-sensitive on GitHub and Railway (Linux), but NOT on Windows. `Immutable.js` and `immutable.js` are different files on Linux. Always write imports with the exact file name.
