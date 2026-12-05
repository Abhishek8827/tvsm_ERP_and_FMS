# TVSM School ERP - Code Guide (read this before changing anything)

Written for you, Abhishek, so you can change the system yourself. Plain words, small steps.

## 1. The big picture

The project is ONE folder with THREE parts (a "monorepo"):

| Part                      | Folder            | What it is                                                                     | Runs where       |
| ------------------------- | ----------------- | ------------------------------------------------------------------------------ | ---------------- |
| Website (what people see) | `apps/web`        | React pages, buttons, forms                                                    | Vercel (browser) |
| Server (the brain)        | `apps/api`        | Express + MongoDB. Checks login, role, rules, saves money data                 | Railway          |
| Shared rules              | `packages/shared` | Plain JavaScript used by BOTH: fee maths, receipt numbers, roles, sidebar list | inside both      |

Golden rule: the website only ASKS. The server DECIDES. Every rule that matters (who may do
what, how much a fee is, receipt numbers) is checked again on the server.
Money is stored as whole PAISE (Rs 10 = 1000). Never use decimals for money.

## 2. What happens when someone clicks "Collect"

Follow one click from the screen to the database:

1. Page `apps/web/src/pages/CollectFee.jsx` builds the form and calls `api('/api/receipts', {...})`.
2. `apps/web/src/api/client.js` adds the login token and the Idempotency-Key, and retries if the
   server is waking up.
3. Server `apps/api/src/app.js` receives it. It runs, in order: request id, security headers,
   rate limit, login check (`middleware/authenticate.js`), then finds the route.
4. Route `apps/api/src/routes/receipts.js` checks the ROLE (`middleware/requireRole.js`), checks the
   input shape (Zod), and works out what to charge.
5. Service `apps/api/src/services/stores.js` (the receipt store) opens a DATABASE TRANSACTION:
   takes the next gap-free number, saves the receipt, writes the audit entry. All or nothing.
6. Models in `apps/api/src/models/*.js` describe what is saved in MongoDB (Receipt, Student, ...).
7. The answer goes back; the page shows the receipt.

So, to find "where is X done", look in this order: page -> route -> service -> model.

## 3. Folder map

### Server `apps/api/src`

| Folder / file            | Job (in one line)                                                                                                       |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `server.js`              | Starts the server and connects the database                                                                             |
| `app.js`                 | Builds the Express app and lists every route (`app.use('/api/...')`). A NEW route file must be added here               |
| `config/env.js`          | Reads and checks environment variables (secrets live only here, never in code)                                          |
| `db.js`                  | MongoDB connection and index setup                                                                                      |
| `auth/`                  | Firebase token checking helpers                                                                                         |
| `middleware/`            | `authenticate` (who are you), `requireRole` (are you allowed), `errorHandler` (clean errors), `requestId`               |
| `plugins/tenantScope.js` | Makes every query carry the school id (`tenantId`) so schools can never mix                                             |
| `routes/*.js`            | ONE file per feature. Defines the URL, the allowed roles, input checks. Thin: calls services                            |
| `services/*.js`          | The real work. Files ending `Store.js` talk to the database (transactions, counters). Other files are pure calculations |
| `models/*.js`            | MongoDB shapes. `Immutable.js` is the lock that stops receipts/ledger rows being edited or deleted                      |
| `scripts/`               | Command-line tools: seed users, reset test data, load test                                                              |
| `*.test.js`              | Automated tests, next to the code they test                                                                             |

### Website `apps/web/src`

| Folder / file      | Job                                                                                                                        |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `main.jsx`         | Starts React                                                                                                               |
| `App.jsx`          | The route table: which URL opens which page, and which role may see it. Also the welcome and start screens                 |
| `api/client.js`    | The ONLY place that talks to the server. Token, retry, error messages                                                      |
| `auth/`            | Firebase login, current user and role, idle logout (10 minutes)                                                            |
| `layout/`          | `AppShell.jsx` = sidebar + top bar. `NavIcon.jsx` = sidebar icons                                                          |
| `pages/`           | One file per screen. `pages/certificates/` = parts of the TC and Bonafide screen                                           |
| `components/ui/`   | Reusable pieces: Button, Card, Table, Dialog, Input, Toast, ErrorState                                                     |
| `lib/`             | Helpers: print HTML (`certificateHtml.js`, `letterhead.js`, `printHtml.js`), rupee formatting (`rupees.js`), WhatsApp link |
| `styles/index.css` | Tailwind and global styles                                                                                                 |

### Shared `packages/shared/src`

| File                                                                                                                | Job                                                                  |
| ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `roles.js`                                                                                                          | The three roles AND the sidebar list (`NAV_ITEMS`, `NAV_GROUPS`)     |
| `fees.js`                                                                                                           | Fee months (June to March), due day, late fee maths                  |
| `collect.js`                                                                                                        | Receipt number format (`2026-27/S-0001`) and payment splitting rules |
| `financialYear.js`                                                                                                  | Financial year April to March, IST dates                             |
| `money.js`                                                                                                          | Paise <-> rupees                                                     |
| `certificates.js`, `classes.js`, `admissions.js`, `expenses.js`, `transport.js`, `rebateCategories.js`, `school.js` | Rules and lists for those features                                   |

## 4. Screen -> files table ("I want to change ...")

| Screen (sidebar name)                           | Web page                                                           | Server route                                             | Server service                                         |
| ----------------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------- | ------------------------------------------------------ |
| Dashboard                                       | `pages/Dashboard.jsx`                                              | `routes/adminDashboard.js`                               | `services/feeSummary.js`                               |
| Collect Fee                                     | `pages/CollectFee.jsx`                                             | `routes/receipts.js`                                     | `services/stores.js`, `feePlan.js`, `receiptSplits.js` |
| Receipts / print                                | `pages/Receipts.jsx`, `ReceiptView.jsx`                            | `routes/receipts.js`, `cancellations.js`                 | `stores.js`                                            |
| Approvals                                       | `pages/Approvals.jsx`, `CertificateApprovals.jsx`                  | `routes/cancellations.js`, `certificates.js`, `money.js` | `stores.js`, `moneyStore.js`                           |
| Fees Database                                   | `pages/FeesDatabase.jsx`, `StudentFeeDetails.jsx`                  | `routes/feesDatabase.js`                                 | `services/feesDatabase.js`                             |
| Rebate & Concession                             | `pages/Rebates.jsx`                                                | `routes/rebates.js`                                      | `services/rebateStore.js`, `rebates.js`                |
| Transport Fees                                  | `pages/Transport.jsx`                                              | `routes/transport.js`                                    | `services/stores.js`                                   |
| Student Directory / profile                     | `pages/Students.jsx`, `StudentProfile.jsx`, `StudentForm.jsx`      | `routes/students.js`                                     | `services/stores.js`                                   |
| New Admissions                                  | `pages/NewAdmissions.jsx`                                          | `routes/admissions.js`                                   | `services/admissionStore.js`                           |
| Certificates & TC / Bonafide                    | `pages/TcBonafide.jsx` + `pages/certificates/*`                    | `routes/certificates.js`                                 | `services/certificateStore.js`, `certificates.js`      |
| Cashbook                                        | `pages/Cashbook.jsx`                                               | `routes/cashbook.js`                                     | `services/cashbookStore.js`, `cashbook.js`             |
| Expenses                                        | `pages/Expenses.jsx`, `ExpenseVoucher.jsx`, `PayVoucherDialog.jsx` | `routes/money.js`                                        | `services/moneyStore.js`                               |
| Petty Cash                                      | `pages/PettyCash.jsx`                                              | `routes/money.js`                                        | `services/moneyStore.js`                               |
| Bank & Cash                                     | `pages/BankCash.jsx`                                               | `routes/money.js`                                        | `services/moneyStore.js`                               |
| Reports & Analytics                             | `pages/Reports.jsx`, `lib/reportsHtml.js`                          | `routes/reports.js`                                      | `services/reportsStore.js`, `reports.js`               |
| Audit Trail                                     | `pages/AuditLog.jsx`                                               | `routes/auditLog.js`                                     | `services/audit.js`, `auditRetention.js`               |
| Fee Structure                                   | `pages/FeeStructure.jsx`                                           | `routes/feeStructure.js`                                 | `services/stores.js`                                   |
| Data Import                                     | `pages/DataImport.jsx`, `ImportStudents.jsx`, `ImportOldFees.jsx`  | `routes/studentImport.js`, `oldDuesImport.js`            | `services/studentImport.js`, `oldDuesImport.js`        |
| Users & Permissions                             | `pages/UsersSettings.jsx`                                          | `routes/users.js`                                        | (inside the route)                                     |
| System Settings (backup, reset)                 | `pages/SystemSettings.jsx`                                         | `routes/backup.js`, `hardReset.js`                       | `services/backup.js`, `dataReset.js`, `hardReset.js`   |
| Login                                           | `pages/Login.jsx`                                                  | `routes/auth.js`                                         | `auth/`                                                |
| Coming soon pages (Session, Examination Module) | `pages/ComingSoon.jsx`                                             | none yet                                                 | none yet                                               |

## 5. Recipes (how to do common changes)

### Change a label, colour or text

Search the text in `apps/web/src` (VS Code: Ctrl+Shift+F). Edit it. Sidebar names live in
`packages/shared/src/roles.js`.

### Add or hide a sidebar item

Edit `packages/shared/src/roles.js`:

- `NAV_ITEMS`: add `{ key, group, label, path, roles }`. `roles` = who sees it.
- `NAV_GROUPS`: the category headings, in order.
- Icon: add the same `key` in `apps/web/src/layout/NavIcon.jsx`.
- Until the real page exists, the item opens "Coming soon" automatically.
- Hiding the link is NOT security. The server route must also check the role.

### Build a real page for a sidebar item

1. Create `apps/web/src/pages/MyPage.jsx`.
2. In `apps/web/src/App.jsx` add `<Route path="/my-path" element={<MyPage />} />` and add the
   item key to the "not coming soon" list just above it.
3. Fetch data with `useQuery({ queryKey: [...], queryFn: () => api('/api/my-thing') })`.
4. Show 4 states every time: loading, empty, error, success.

### Add a new server feature (route)

1. Model (if new data): `apps/api/src/models/MyThing.js`. Always include `tenantId`.
   Register it in `services/dataReset.js` (`PLAN`) - a test fails until you do.
2. Service: `apps/api/src/services/myThingStore.js` (database work).
3. Route: `apps/api/src/routes/myThing.js` with `requireRole(...)` on every URL.
4. Mount it in `apps/api/src/app.js`.
5. Write a test next to it (`myThing.test.js`): who is allowed, who gets 403, bad input gets 400.

### Change a fee rule (due day, late fee, months)

`packages/shared/src/fees.js`. Both server and website use it. Run all tests after.
Due day itself is a setting: System Settings > Fee due date (not code).

### Change the receipt number format

`packages/shared/src/collect.js` -> `receiptNumber()`. Old receipts keep their old numbers.

### Change a printed certificate or receipt

`apps/web/src/lib/certificateHtml.js` (TC, Bonafide), `lib/letterhead.js` (school heading),
`pages/ReceiptView.jsx` (receipt). The school logo file is `apps/web/public/logo.jpg`.

## 6. Rules you must not break

- Money = integer paise. Never decimals.
- Never edit or delete a receipt, ledger row or issued certificate. Corrections = new reversal entries.
- Every write that creates something needs an Idempotency-Key (double-click safe).
- Numbers (receipt, TC, voucher) come from counters inside a transaction. Never compute "last + 1" by hand.
- The audit log is append-only.
- Secrets only in `.env` files / Railway / Vercel settings. Never in code, never in chat.
- Permissions are checked on the server. The website hiding a button is only for looks.
- Every model has `tenantId` (the school). Queries without it are refused.

## 7. Daily commands (run in the project folder)

| Command                             | What it does                                                               |
| ----------------------------------- | -------------------------------------------------------------------------- |
| `pnpm install`                      | Installs packages (after pulling new code)                                 |
| `pnpm dev` or the two dev commands  | Starts server (port 4000) and website (port 5173)                          |
| `pnpm test`                         | Runs ALL tests (needs internet once for the test database)                 |
| `pnpm lint`                         | Finds code mistakes                                                        |
| `pnpm format:check` / `pnpm format` | Checks / fixes code style (Prettier). GitHub CI fails if this is not clean |
| `pnpm --filter @erp/web build`      | Builds the website like Vercel does                                        |

Before every commit: `pnpm lint`, `pnpm format:check`, `pnpm test`. If all three pass, GitHub CI passes.

## 8. Where things are deployed

- Website: Vercel. Needs `VITE_API_BASE_URL` and the Firebase web settings.
- Server: Railway. Needs the variables listed in `apps/api/.env.example`.
- Database: MongoDB Atlas. Login: Firebase. Both only through environment variables.
- File names are case-sensitive on GitHub and Railway (Linux) but NOT on Windows. `Immutable.js` and
  `immutable.js` are different files there. Always write imports with the exact file name.
