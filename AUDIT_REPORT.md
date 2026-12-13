# System Health & Production Readiness Report

> **Status:** Findings describe commit `cceda3d`. Owner decisions and phase plan are tracked in `docs/AUDIT_STATUS.md`.

**Product:** Aksoftect ERP (TVSM School ERP & Fee Management System). Repo: `Abhishek8827/tvsm_ERP_and_FMS`
**Commit audited:** `cceda3d` (`main`). **Audit date:** 2 December 2026
**Scope:** the whole monorepo:

- `apps/api` (Express + MongoDB, 185 endpoints, about 45 models)
- `apps/web` (React 19 + Vite, about 50 screens)
- `packages/shared` (business rules)

**Method:** I read the high-risk code line by line, ran the automated checks, and ran live probes against the real code (see §8). **No application code was changed.** Line numbers in §1 to §9 refer to commit `cceda3d`. §10 (Part 3) was re-checked against commit `1f27dbd` on 11 December 2026, and its line numbers refer to that commit.

> **Updated 2 Dec 2026, Part 2.** A second, deeper pass added two more High blockers (**B7**, **B8**) and new findings W12–W15, S14, S15 and P7. See **§9 Part 2: Deep-Dive Addendum**. The UI, accessibility and responsiveness audit is a separate report, **`UI_AUDIT_REPORT.md`**. It is based on the real app rendered in a headless browser, with screenshots in **`audit-screenshots/`**.

> **Updated 11 Dec 2026, Part 3.** A third pass went through the core fee, receipt, year-end and payroll logic and fuzz-tested the fee engine. It was then re-checked against the latest code (`1f27dbd`, after PRs #33 to #44). The arithmetic held up (0 errors in 31,929 random receipts and rebates in normal use). But new students are billed from June whenever they join (**B10**, Critical), and every money screen switches year on 1 April before the old year is closed (**B9**, Critical). Cancelling an old receipt rewrites past cashbooks (**B11**), and RTE children are billed like everyone else (**B12**). A fee cut on months already paid makes the extra money disappear (**W23**, new). **Blockers B1 to B6 are now fixed** (verified in the code); B7 and B8 are still open. New findings W16 to W23, S16 and P8 are added. **Current score: 5.5/10** (4.5/10 before the fixes). See **§10 Part 3: Core Logic Deep-Dive**, and **§10.8** for the status of every blocker.

---

## 1. Executive Summary

### Production-readiness score: **5 / 10**

**Verdict: not ready for commercial launch yet, but much closer than most AI-built apps.**

The core is engineered with real care, and 1,317 automated tests pass. That covers:

- money handling (receipts, ledgers, closed financial years);
- permissions on every endpoint;
- keeping each school's data separate.

A short list of **specific, verified defects** blocks a launch today:

- one can stop users signing in at all on the documented hosting setup;
- one shows one school's student names on another school's dashboard;
- one silently undoes edits to student records.

The operations side (monitoring, CI, backups, deploy docs) is still at prototype level.

**Part 2 adds two business-level blockers:**

- one Admin login can create, approve, pay and reverse expenses with no second person (B7);
- a new financial year, or a new school, can't set up fees without a developer running a command (B8).

The score stays at 5/10, because the money engine itself proved even more careful than v1 credited (§9.5).

None of this needs a rewrite. Most blockers take hours, not weeks. After Phases 0 to 2 of the roadmap (about 2 to 3 weeks of focused work), I would expect about **8/10**.

| Area                                      | Score | Why                                                                                                                                                                                    |
| ----------------------------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Security (auth, roles, school separation) | 7/10  | Role checks on all 185 endpoints and a strong tenant plugin. Against that: one cross-school leak, an emulator setting that bypasses auth, weak passwords, Aadhaar stored in plain text |
| Money / data integrity                    | 8/10  | Receipts are transactional, idempotent, gap-free and immutable. The edit-form bug can revert student data                                                                              |
| Wiring & data sync                        | 5/10  | CORS blocks the sign-in header; edit forms go stale; the wrong school letterhead can appear on prints                                                                                  |
| Error handling & performance              | 5/10  | Safe retry design. No crash screen (ErrorBoundary). 200 MB uploads are parsed in memory. Search won't scale                                                                            |
| Production operations                     | 3/10  | CI is red. No error monitoring, no deploy runbook. Rate limits are in memory. Jobs run on every instance                                                                               |
| Maintainability                           | 5/10  | Clear layers and good comments. Several files of 700 to 1,700 lines. 235 files unformatted. Docs have drifted from the code                                                            |

### Automated checks (run during this audit)

| Check                           | Result                                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `pnpm lint`                     | ✅ Pass (0 problems)                                                                                    |
| `pnpm build`                    | ✅ Pass (main bundle 414 kB, 126 kB gzipped)                                                            |
| Tests: `packages/shared`        | ✅ 153 / 153                                                                                            |
| Tests: `apps/web`               | ✅ 470 / 470                                                                                            |
| Tests: `apps/api`               | ⚠️ 694 passed, **98 skipped**. All 13 database test files skip silently when MongoDB is unavailable     |
| `pnpm format:check`             | ❌ **Fails**: 235 files not formatted. CI does not run this check                                       |
| `pnpm audit --audit-level=high` | ❌ **Fails**: 15 advisories (2 critical, 7 high, 6 moderate). CI runs this step, so **CI is red today** |

---

## 2. Critical Blockers (Fix Immediately)

### B1. Sign-in is blocked by the API's CORS rules on the documented hosting setup

**Severity: Critical. Verified with a live probe.**

**What happens:**

- The School ID is mandatory at login: `apps/web/src/pages/Login.jsx` L59-60.
- It is sent as an `X-School-Id` header on the first `/api/auth/me` call: `apps/web/src/auth/AuthContext.jsx` L108-111 and `apps/web/src/api/client.js` L73.
- The API allows only `Authorization, Content-Type, Idempotency-Key, X-Request-Id`: `apps/api/src/app.js` L115-120.
- `CODE_GUIDE.md` L174 puts the website on Vercel, with `VITE_API_BASE_URL` pointing at Railway. That is a **different origin**, so the browser first sends a CORS "preflight" check.

**The probe:** I sent exactly that preflight to the real Express app. It replied `access-control-allow-headers: Authorization,Content-Type,Idempotency-Key,X-Request-Id`, which does not include `x-school-id`. **The browser will refuse to send the sign-in request.**

**What the user sees:** an endless "Getting things ready…" screen.

- The fetch fails, and `client.js` L86-90 turns that into a "network error" with status 0.
- `AuthContext.jsx` L129-136 treats status 0 as "the server is still starting".
- It retries every 4 seconds, **forever**.

**Why the tests didn't catch it:**

- Local dev goes through the Vite proxy (same origin, so no preflight).
- API tests use supertest, which doesn't enforce browser CORS.

> If people can sign in on your live site today, the web app and API must already share one origin (for example through a proxy). In that case this drops to Low. Please check.

**Fix (about 30 minutes):**

1. Add `"X-School-Id"` to `allowedHeaders`.
2. Add a test that sends a preflight requesting `x-school-id`.
3. Limit the reconnect loop: after about 5 failures, show an error with a "Try again" button.

### B2. One school can see another school's student names on the Admin dashboard

**Severity: High. Verified by running the real code.**

**What happens:**

- `apps/api/src/services/monthlyPlan.js` L8 declares `let lastRun = null`. That is one global value for the whole server, shared by every school.
- The background job loops over all schools (L84-87) and overwrites it each time (L46-50).
- `apps/api/src/routes/adminDashboard.js` L124 returns `lastPlanRun()` to whichever Admin or Principal opens the dashboard.

**The probe:** I ran the real `runMonthlyPlan` for two schools. TVSM's dashboard payload then contained `"77 Priya Verma (OTHER SCHOOL)"`. Whenever the last school processed has fee-chart problems, every school's dashboard shows that school's student names, scholar numbers and counts.

**Fix (about 1 hour):**

- Keep results in a `Map` keyed by `tenantId`, or in a small collection.
- Call `lastPlanRun(req.user.tenantId)`.
- Add a two-school test.

### B3. "Edit student" can silently undo an earlier edit

**Severity: High. Reproduced with the app's real query client.**

**Root cause:**

- `apps/web/src/pages/StudentForm.jsx` saves with a direct `api()` call (L125-128). The app's global "refresh everything after a change" rule (`lib/queryClient.js` L16-19) only runs for `useMutation`, so it never fires.
- The form invalidates only `["students"]` (L129). It does not invalidate the `["student", id]` record it loads itself (L72-76).
- The form fills itself once from whatever is cached (L78-90). It ignores fresher data that arrives later.

**Reproduction:**

1. Change the address and click Save. The server now has the new address.
2. Go back to Students and click **Edit** on the same student. The form shows the **old** address.
3. Change only the name and click Save.
4. The PATCH sends `"address":"Old Address"`, and the first edit is **silently reverted**. No error appears.

**Fix (about 2 hours):**

- Use `useMutation`, or invalidate `["student", id]`.
- Re-initialise the form when fresh data arrives.
- Send only changed fields. This also fixes W3 and W4.

### B4. One environment variable can switch off login-token checking in production

**Severity: High. Depends on configuration.**

`apps/api/src/auth/firebase.js` L19-24 and `apps/api/src/config/env.js` L35 accept `FIREBASE_AUTH_EMULATOR_HOST` in any environment. When it is set, the Firebase Admin SDK accepts **unsigned tokens**, so anyone could forge an Admin or Owner login. One copy-paste mistake in Railway settings is enough.

**Fix (about 15 minutes):**

- Refuse to start when `NODE_ENV=production` and this variable is set.
- Make Firebase credentials **required** in production (`env.js` L33-34). Today the API boots and every protected route returns 503.
- Reject `localhost` in `CORS_ORIGIN` in production.

### B5. The quality gates are red, or give false confidence

**Severity: High (process).**

**1. Dependency audit (the CI step fails today).** There are 15 advisories. The real runtime risk is lower than the labels suggest:

- `websocket-driver` (critical/high), `minimatch`, `glob` and `fast-xml-parser` arrive through Firebase Admin's Realtime-Database, Firestore and Storage modules. This app never uses those.
- `cross-spawn` (critical) is a dev-only, Windows-only issue via ESLint.
- `react-router` 7.18.4 has two real advisories, fixed in 7.18.5.

Fix: run `pnpm update react-router-dom`, upgrade `firebase-admin` and `eslint`, and add `pnpm.overrides` for the remaining transitive packages.

**2. Formatting.** `pnpm format:check` fails on 235 files. `CODE_GUIDE.md` L167 says "GitHub CI fails if this is not clean", but `.github/workflows/ci.yml` has no format step.

Fix: run `pnpm format` once in its own commit, then add `format:check` to CI.

**3. Silent test skips.** All 13 database test files use `describe.skipIf(!haveDb)` or `it.skipIf(!haveDb)` (for example `apps/api/src/plugins/tenantScope.test.js` L41). They only print a warning. These are the tests for **school separation, receipts, the session lock, data reset and backups**. If the MongoDB download fails in CI, CI still goes green.

Fix: set `REQUIRE_DB_TESTS=1` in CI and make missing MongoDB a failure, not a skip.

### B6. Aadhaar and bank numbers are stored and exported in plain text

**Severity: High for a commercial product (compliance).**

What is done well: the API masks these fields correctly per role (`routes/students.js` L93-132, `routes/employees.js` L91-126).

What is not:

- Full Aadhaar, bank account and IFSC are stored as plain strings (`apps/api/src/models/Student.js` L38-40, `models/Employee.js` L32-35).
- The **backup file** contains everything in clear text. `services/backup.js` L13 says "not encrypted or password-protected (owner's decision)", and the file is downloaded to the Admin's PC.

For software sold to Indian schools, this is a real DPDP Act 2023 risk: it is children's personal data, and a breach carries liability. UIDAI guidance also expects stored Aadhaar numbers to be encrypted.

**Fix:**

- Encrypt Aadhaar and bank fields, either with MongoDB CSFLE / Queryable Encryption or with app-level AES-GCM using a key held in the host's secret store.
- Protect backup files with a passphrase.
- Store only the last 4 Aadhaar digits unless the full number is truly needed.

---

## 3. Sync & Wiring Issues

| #   | Issue                                          | Where                                                                                                                                                                                                                                                                                                                        | What goes wrong                                                                                                                                                                                                                                                                                                        | Fix                                                                                                                     |
| --- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| W1  | CORS doesn't allow the sign-in header          | `api/src/app.js` L115-120 ↔ `web/src/api/client.js` L73                                                                                                                                                                                                                                                                      | Endless loading screen at login (B1)                                                                                                                                                                                                                                                                                   | Allow `X-School-Id`                                                                                                     |
| W2  | Edit form reads a stale cache                  | `web/src/pages/StudentForm.jsx` L72-90, L129                                                                                                                                                                                                                                                                                 | A second edit reverts the first (B3)                                                                                                                                                                                                                                                                                   | `useMutation`, or invalidate `["student", id]`                                                                          |
| W3  | Clearing a field never clears it               | `StudentForm.jsx` L49-58 (`toPayload` drops `""`); `EmployeeForm.jsx` L131-134                                                                                                                                                                                                                                               | Admin erases a wrong phone or Aadhaar number. The screen says "Student updated", but the server keeps the old value                                                                                                                                                                                                    | Send `null` for cleared fields; let the API accept `null` to unset                                                      |
| W4  | PATCH silently resets fields it wasn't sent    | `api/src/routes/students.js` L71-73 + L271 (`.partial()` keeps `.default()`); `routes/employees.js` L48 + L72-78 (`esicApplies`)                                                                                                                                                                                             | **Verified:** a PATCH body `{name}` becomes `{name, isNewAdmission:false, isRTE:false, status:"active"}`. That would re-activate a student who left and remove RTE (fee-exempt) status. Latent today because the web form always sends these fields, but any script, import tool or future mobile app would trigger it | Separate PATCH schemas with no defaults                                                                                 |
| W5  | Wrong school identity on printed documents     | `web/src/lib/school.js` L10-29 (`BUILT_IN` = TVSM's name, address, phones, logo); `pages/ReceiptView.jsx` L321 (auto-print waits only for the receipt); `lib/queryClient.js` L23 (`retry:false`)                                                                                                                             | For any school other than TVSM: if `/api/school` is slow, or fails once, receipts, TCs and certificates print **TVSM's letterhead**. `resetSchool()` (`school.js` L73) is never called on sign-out                                                                                                                     | Start with a blank identity; block printing until the school profile has loaded; call `resetSchool()` on sign-out       |
| W6  | TVSM branding hard-coded for every school      | `App.jsx` L214-215 (start-screen logo "TVSM logo"); `index.html` L14 and `public/manifest.webmanifest` L3 ("TVSM ERP"); backup file name `tvsm-erp-backup` (`api/src/routes/backup.js` L87); `packages/shared/src/school.js` (TVSM details plus the developer's personal phone and email, shown in `layout/Footer.jsx` L8-9) | Other schools see TVSM's logo and name. Personal contact details ship in every bundle                                                                                                                                                                                                                                  | Per-school branding from the profile; an Aksoftect support contact instead                                              |
| W7  | Another school's data in the dashboard warning | `services/monthlyPlan.js` L8 → `routes/adminDashboard.js` L124                                                                                                                                                                                                                                                               | B2                                                                                                                                                                                                                                                                                                                     | Key by school                                                                                                           |
| W8  | Writes that skip the global refresh rule       | `StudentForm.jsx` L125 and `EmployeeForm.jsx` L146 (each refreshes only 1 to 2 keys)                                                                                                                                                                                                                                         | Fees database, dashboard and payroll screens can show old data until they refetch                                                                                                                                                                                                                                      | Use `useMutation` everywhere (91 of the app's 97 writes already do)                                                     |
| W9  | Hand-maintained lists that must stay in sync   | `web/src/App.jsx` L326-351 (26-key exclusion list) and role checks L356-466, vs `shared/src/roles.js` `NAV_ITEMS`; `api/src/app.js` L48-87 `PROTECTED_PREFIXES` vs router mounts; `services/sessionLock.js` L236-250 `GUARDED_PREFIXES`                                                                                      | Forget one entry and a finished page shows "Coming soon", or a new money route misses the early session check (the database-level lock still protects the data)                                                                                                                                                        | One route registry in `shared` (path, roles, page, guarded) that the web nav, API protection and session guard all read |
| W10 | Open tabs break after each deploy              | `public/sw.js` L8 (static `VERSION='v1'`), `pwa/pwa.js` L26-33, lazy-loaded pages in `App.jsx`, and no ErrorBoundary anywhere                                                                                                                                                                                                | A deploy doesn't change `sw.js`, so the "new version ready" prompt never appears. An old tab opening a not-yet-loaded page asks for a deleted file. Vercel's SPA rewrite returns HTML instead, the module fails to load, and the user gets a blank white screen                                                        | Put a build hash into `sw.js`; add ErrorBoundaries that reload once on chunk-load errors                                |
| W11 | Unfinished modules visible in the menu         | `shared/src/roles.js` `soon:true` items (marks entry, admit cards, results, attendance, timetable) open `pages/ComingSoon.jsx`                                                                                                                                                                                               | Paying customers see unfinished features                                                                                                                                                                                                                                                                               | Put them behind a feature flag                                                                                          |

**Checked and fine:**

- There is one HTTP client (`api/client.js`); no stray `fetch` calls were found.
- Every create sends an `Idempotency-Key`.
- Dashboard figures are computed on the server from real records. **No hard-coded dummy data was found in any screen.**
- The service worker never caches `/api` responses (`sw.js` L32-35).
- There is only one silent `.catch(() => {})`: a best-effort sign-in audit call (`AuthContext.jsx` L72).

---

## 4. Findings by Area

### 4.1 Security

| ID  | Sev.   | Finding                                                                                                                                                                                                                                                                                                                    | Location                                                                          | Recommendation                                                                                                                                     |
| --- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | High   | Cross-school data exposure through the global `lastRun`                                                                                                                                                                                                                                                                    | `services/monthlyPlan.js` L8, L46-50; `routes/adminDashboard.js` L124             | See B2                                                                                                                                             |
| S2  | High   | An environment variable turns off token verification                                                                                                                                                                                                                                                                       | `auth/firebase.js` L19-24; `config/env.js` L35                                    | See B4                                                                                                                                             |
| S3  | High   | Aadhaar and bank numbers in plain text, in the database and in backups                                                                                                                                                                                                                                                     | `models/Student.js` L38-40; `models/Employee.js` L32-35; `services/backup.js` L13 | See B6                                                                                                                                             |
| S4  | Medium | Weak password policy (8 characters, no other checks) although `.env.example` L18 asks for 10+ and the Owner seed requires 12. No MFA for Admin or Owner. An Admin can reset another Admin's password without re-entering their own                                                                                         | `routes/users.js` L16, L250-271; `routes/owner.js` L10                            | Require 12+ characters plus a breached-password check; re-authenticate for admin-on-admin actions; turn on Firebase MFA (TOTP) for Admin and Owner |
| S5  | Medium | No security headers on the web app: no CSP, no clickjacking protection, no Referrer-Policy or Permissions-Policy. Helmet only protects the API                                                                                                                                                                             | `apps/web/vercel.json`                                                            | Add `Content-Security-Policy` (including `frame-ancestors 'none'`), `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`              |
| S6  | Medium | The Settings PIN protects only the **screen**. The server checks it only for session close and promotion (`routes/promotion.js` L218, `routes/session.js` L164); other settings APIs work without it. The wrong-try counter is read-then-write (`services/settingsLock.js` L37-60), so parallel guesses can exceed 5 tries | as listed                                                                         | Either describe it as a convenience lock, or require a short-lived "unlocked" token on settings writes; use an atomic `$inc` for the try counter   |
| S7  | Medium | Firebase is optional in production: the API boots, and every protected route returns 503. `CORS_ORIGIN` is not checked                                                                                                                                                                                                     | `config/env.js` L33-34; `app.js` L186-196                                         | Fail at boot                                                                                                                                       |
| S8  | Medium | The Admin-screen hard reset wipes receipts, ledgers and **receipt counters**. Numbering restarts at 1, which duplicates receipt numbers already given to parents. It also bypasses the "a closed session is read-only forever" rule, because it deletes from raw collections                                               | `services/hardReset.js` L17-25; `services/dataReset.js` L56+                      | Remove it from production builds and keep only the CLI script; or archive instead of delete, and never reset counters                              |
| S9  | Low    | The School ID at login is only a UX check, and it is skipped when the header is missing                                                                                                                                                                                                                                    | `routes/auth.js` L42-54                                                           | Fine as UX, but not a security factor. Disable self-sign-up in the Firebase console                                                                |
| S10 | Low    | The token cache allows up to 60 s of revocation lag, and grows until it passes 500 entries, then prunes only expired ones                                                                                                                                                                                                  | `auth/tokenVerifier.js` L15-29                                                    | Use an LRU cache with a hard cap                                                                                                                   |
| S11 | Low    | A client-supplied `X-Request-Id` is trusted (log forging). Session-event audit rows are asserted by the client. Log redaction is shallow                                                                                                                                                                                   | `middleware/requestId.js` L4-6; `routes/auth.js` L96-114; `utils/logger.js` L9-21 | Validate the ID's format and length; add deep redaction paths                                                                                      |
| S12 | Low    | Idempotent replay doesn't compare the payload: the same key with a different amount returns the first receipt silently                                                                                                                                                                                                     | `services/stores.js` L775-788                                                     | Store a payload hash and return 409 on a mismatch                                                                                                  |
| S13 | Low    | A token without a school claim falls back to the default school                                                                                                                                                                                                                                                            | `middleware/authenticate.js` L63                                                  | Remove once every account has claims                                                                                                               |

#### Answers to your specific security questions

- **Exposed keys or secrets in the frontend?** **No.**
  - I scanned the repo for Google API keys, Mongo connection strings, private keys and tokens. None were found.
  - The browser only receives the Firebase _web_ config, which is public by design.
  - Git history has a single commit, so past leaks couldn't be checked. Rotate any key that was ever committed elsewhere.
- **Can a normal user open Admin routes?** **No.**
  - I extracted all 185 API endpoints automatically.
  - Every one has an explicit server-side `requireRole(...)`, except `/api/health` and the three self-service `/api/auth/*` routes.
  - Hiding menu items in React is cosmetic, and the code says so (`App.jsx` L255).
- **Can someone see another user's or school's data?** **Mostly no. One leak was found (B2).**
  - A database plugin forces a school filter onto every query, update, aggregate and bulk write, and blocks changing `tenantId` (`plugins/tenantScope.js`).
  - The raw deletes used by reset and backup are scoped by school.
  - A user's database role must match the role in their _signed_ token (`authenticate.js` L95-98).
  - The Owner is confined to `/api/owner` (L46-48).
  - I also checked whether an Admin could restore a crafted backup to make themselves Owner. That isn't possible, for the same reason.
- **Input validation?** **Strong.**
  - Zod schemas on every body and query.
  - Database IDs are validated.
  - Money is integer paise with upper limits.
  - Uploads have size limits, and the logo upload checks the actual image bytes, not just the file name (`routes/school.js` L137-170).
- **XSS (code injection in pages)?** **No issues found.**
  - There is no `dangerouslySetInnerHTML`, and React escapes output.
  - All six print-HTML builders escape every value (`lib/printHtml.js` L1-5, `lib/letterhead.js` L52-53, `lib/certificateHtml.js` L101, `lib/reportsHtml.js` L23-37).
- **CSRF?** **Not applicable, by design.** Login uses a Bearer token in a header (not cookies), with a CORS allow-list and `credentials:false`.
- **SQL / NoSQL injection?** **No issues found.**
  - There is no SQL.
  - Search text goes through `escapeRegex`.
  - Zod types every input, so `$` operators can't be smuggled in.
  - There is no `$where` or `mapReduce`.
- **Uploaded files?** PDF parsing disables `eval` (`services/etimePdf.js` L202-207), which blocks the known pdf.js exploit, and caps the page count.

### 4.2 Architecture & Code Quality

- **Good structure:**
  - Code is layered `routes → services/stores → models`.
  - Business rules (fees, receipt planning, payroll maths) live in `packages/shared`, with 153 unit tests.
  - There is one error type (`AppError`), and stores are injected, which makes testing easy.
  - Comments explain _why_, in plain English.
- **God files** (too large to maintain safely):

  | Part | File                                        | Lines |
  | ---- | ------------------------------------------- | ----- |
  | API  | `services/stores.js` (6 stores in one file) | 1,318 |
  | API  | `services/moneyStore.js`                    | 1,164 |
  | API  | `routes/money.js`                           | 844   |
  | API  | `routes/certificates.js`                    | 770   |
  | API  | `routes/payroll.js`                         | 740   |
  | API  | `routes/receipts.js`                        | 691   |
  | Web  | `pages/CollectFee.jsx`                      | 1,675 |
  | Web  | `Rebates.jsx`                               | 964   |
  | Web  | `Expenses.jsx`                              | 914   |
  | Web  | `FeesDatabase.jsx`                          | 820   |
  | Web  | `NewAdmissions.jsx`                         | 768   |
  | Web  | `certificates/Tc.jsx`                       | 655   |

  Split them by feature: for example `features/receipts/{routes,service,store}.js`, and each page into hooks plus components.

- **Duplication:**
  - There are 6 copies of the same HTML-escape helper in `apps/web/src/lib/*Html.js`.
  - There are 3 hand-maintained route lists (W9).
  - Role rules are duplicated between `App.jsx` and `shared/roles.js`.
- **Single-school leftovers in a multi-school product:** TVSM's identity is hard-coded in `shared/school.js`, `web/src/lib/school.js`, `api/src/routes/school.js` L48-60 and `api/src/server.js` L50-54 (W5, W6).
- **Consistency:**
  - 235 files are not Prettier-formatted, and quote styles are mixed.
  - There is no type checking on a money system. Start with `// @ts-check` plus JSDoc on stores and `shared`, then move to TypeScript gradually.
- **Documentation drift:**
  - `CODE_GUIDE.md` names a `TcBonafide.jsx` that doesn't exist.
  - The receipt number format differs: `2026-27/S-0001` in CODE_GUIDE L76 vs `FY2026-27/2054` in DECISIONS.
  - "Session" is listed as coming soon, although `Session.jsx` exists.
  - DECISIONS still lists superseded TS/tsup/Docker/Vite 5 choices.
  - The README covers only local development; there is no deployment section.

### 4.3 Error Handling, Edge Cases & Performance

**Error handling**

- ✅ **Internet drops:** `api/client.js` retries only reads and writes that carry an idempotency key (L48-51, L93-107), with human-readable messages. A dropped connection while saving a receipt cannot double-charge.
- ✅ **Bad or empty input:** forms validate before sending, and the server validates again. Every page I checked has loading and error states (`Spinner`, plus `ErrorState` with a Retry button).
- ❌ **No React ErrorBoundary anywhere.** Any rendering bug, such as an unexpected `null` from the API, blanks the whole app. Add one top-level boundary and one per route, each with "Reload" and the request ID.
- ❌ **Endless reconnect loop at sign-in** when a request fails with status 0 (`AuthContext.jsx` L129-136). It also hides real problems like B1.
- ⚠️ **Server-side gaps:**
  - There are no `unhandledRejection` / `uncaughtException` handlers, and shutdown has no forced-exit timeout (`server.js` L99-108).
  - Duplicate-key errors (E11000) are not mapped in `middleware/errorHandler.js`, so they surface as a generic 500 wherever a route doesn't catch them.
  - Creating a school is not transactional (`routes/owner.js` L154-185). A failure midway leaves an orphan school, and a retry then fails with "duplicate".
  - The last-admin protection is check-then-act, so two requests can race (`routes/users.js` L157-172).

**Performance & scale**

- **P1.** Every write request runs authentication twice, which means duplicate database lookups (`app.js` L145-151).
- **P2.** Student search runs an unanchored, case-insensitive regex across 7 fields (`services/stores.js` L196-212), so each search scans the whole collection. That's fine at 2,000 students but slow across many schools. Use a text index or normalised prefix fields.
- **P3.** Three heavy query patterns:
  - The student list costs 5 queries per page view (`stores.js` L227-297).
  - `forFees` is not paginated (L351+).
  - The Admin dashboard builds fee rows for **every** active student on each load (`routes/adminDashboard.js` L83-104).
- **P4.** Uploads are parsed in memory and on the main thread:
  - Backup restore accepts 200 MB and parses it entirely in memory (`routes/backup.js` L97; `services/backup.js` L55, L86-88). That can crash a small Railway instance for every school.
  - PDF and Excel parsing also runs on the main thread (`services/etimePdf.js` L198-232; 10 MB uploads at `routes/payroll.js` L635), which freezes the API for everyone while it runs.
  - Fix: stream or limit the input, and move parsing to a worker thread or job queue.
- **P5.** `hasHistory` queries every collection one after another (`stores.js` L62-86).
- **P6.** The service-worker asset cache never deletes old files (`public/sw.js` L8-11, L45-58), so device storage grows with every deploy.
- ✅ **No front-end memory leaks found.** Intervals and listeners are cleaned up (`auth/useIdleTimeout.js` L45-50, `layout/Clock.jsx`), and polling (10 to 60 s) pauses in hidden tabs.
- ✅ **Indexes exist for the hot paths.**
  - Receipt: unique `{tenantId, idempotencyKey}`, `{tenantId, number}` and `{tenantId, kind, fy, seq}`.
  - Student: `{tenantId, admissionNo}` and others.

### 4.4 Production Readiness

| Item                        | Status | Notes                                                                                                                                                                                                                                                                                |
| --------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Environment config          | ⚠️     | Validated by Zod at boot (good). Missing production guards (B4, S7). `.env.example` lists unused `WHATSAPP_*` settings                                                                                                                                                               |
| Rate limiting               | ⚠️     | Limits exist: 300/min global, 30/min for sign-in and owner routes, 60/min receipts, 10/min backup, 5/hour hard reset. `trust proxy`=1 is correct behind Railway. They are kept in memory per instance, so the limits multiply when you add servers. Use a Redis or Mongo store       |
| Logging & monitoring        | ⚠️     | Structured pino logs with request IDs (good). No error tracking (e.g. Sentry), no alerts, no log-retention plan                                                                                                                                                                      |
| Background jobs             | ⚠️     | Run inside every API instance with no lock (`server.js` L93-98). Monthly fee posting is idempotent, so this is safe, but it multiplies database load. Boot also auto-drops conflicting indexes (`db.js` L39-51)                                                                      |
| Backups / disaster recovery | ⚠️     | Manual JSON download with a 7-day reminder. Turn on MongoDB Atlas continuous backup (point-in-time restore) and rehearse a restore                                                                                                                                                   |
| CI/CD                       | ❌     | CI is red (audit). Formatting is not checked. DB tests can skip silently (B5)                                                                                                                                                                                                        |
| Deployment docs             | ❌     | No runbook for Vercel, Railway, Firebase or Atlas setup, CORS, secret rotation or rollback                                                                                                                                                                                           |
| Mobile responsiveness       | ⚠️     | Tables scroll sideways (`components/ui/Table.jsx` L17). About 190 responsive Tailwind classes overall, but 21 page files have none (e.g. `Students.jsx`, `AuditLog.jsx`, `Approvals.jsx`, `ReceiptView.jsx`). Probably usable but cramped on phones. **Not tested on a real device** |
| SEO / metadata              | ⚠️     | A private ERP should **not** be indexed. Add `<meta name="robots" content="noindex,nofollow">` and a `robots.txt` (`public/` has none). The app name reads "TVSM ERP" for every school (`index.html` L14, manifest L3)                                                               |
| Web security headers        | ❌     | None configured (S5)                                                                                                                                                                                                                                                                 |

---

## 5. What Is Already Good (keep it)

1. **Permissions are checked on the server for every endpoint** (all 185 checked), and sensitive fields are masked per role.
2. **School separation is built into the database layer:** the tenant plugin, the signed-claim vs database-role check, and Owner confinement.
3. **Receipts are done right.** One transaction does all of the following (`services/stores.js` L765-856):
   - checks the idempotency key;
   - takes a per-student lock;
   - re-reads the student's earlier receipts;
   - assigns a gap-free number;
   - writes the audit row.

   Unique indexes back this up. Receipts are never edited; a cancellation is a separate record.

4. **Closed financial years are locked twice:** by API middleware _and_ by database model hooks (`services/sessionLock.js`).
5. **Money is stored as integer paise everywhere,** and the business rules are centralised in `packages/shared`.
6. **"Critical" audit writes** roll back the business action if the audit entry fails to save.
7. **1,317 passing tests,** clean lint, a clean build, and a CI pipeline that already includes a dependency audit.
8. **Thoughtful UX for weak connections:** safe retries, readable errors, idle sign-out for shared counter PCs, and an offline page.

---

## 6. Improvement Roadmap: from AI Prototype to Production

### Phase 0: Stop the line (1 to 2 days)

1. Allow `X-School-Id` in CORS, add a preflight test, and limit the reconnect loop (B1).
2. Key the fee-plan results by school, and add a two-school test (B2).
3. Fix `StudentForm` (B3, W2, W3, W8):
   - use `useMutation` and invalidate `["student", id]`;
   - re-initialise the form from fresh data;
   - send only changed fields.

   Then check `EmployeeForm` the same way.

4. Add boot guards: no emulator in production, Firebase required, a sane `CORS_ORIGIN` (B4, S7).
5. Make CI honest (B5):
   - fix the advisories (`react-router-dom` ≥ 7.18.5, newer `firebase-admin`, overrides);
   - run `pnpm format` once and add `format:check` to CI;
   - make DB tests fail instead of skip in CI.

**Done when:** CI is green with zero skipped DB tests, and sign-in works on a staging Vercel + Railway pair.

### Phase 1: Data correctness & security hardening (week 1)

6. Use PATCH schemas without defaults (W4), and allow clearing a field with `null` (W3).
7. Remove the TVSM fallbacks from the web app, block printing until the school profile has loaded, call `resetSchool()` on sign-out, and use each school's own name and logo (W5, W6).
8. Add web security headers on Vercel: CSP, `frame-ancestors`, and the others (S5).
9. Require passwords of 12+ characters, re-authentication for admin-on-admin actions, and Firebase MFA for Admin and Owner (S4).
10. Make school creation transactional (or add compensating cleanup), and map E11000 to 409.
11. Decide what to do with hard reset: remove it from the production UI, and never reset receipt counters (S8).

**Done when:** each item has a test, and a second test school prints only its own identity.

### Phase 2: Production operations (weeks 2 to 3)

12. Add Sentry (web + API) linked by request ID, uptime monitoring on `/api/health`, and alerts.
13. Move rate limits to a shared store (Redis or Mongo), and run background jobs in a single scheduler (leader lock or cron service).
14. Add `unhandledRejection` / `uncaughtException` handlers and a forced shutdown timeout.
15. Fix backups:
    - turn on Atlas point-in-time backups, and write down and rehearse a restore drill;
    - encrypt backup downloads;
    - stream restores, or run them as a job with a lower size limit (P4).
16. Encrypt Aadhaar and bank fields, and write a privacy notice and data-retention policy for the DPDP Act (B6).
17. Write `DEPLOYMENT.md`. It should cover:
    - env vars per platform;
    - Firebase settings, including disabling self-sign-up;
    - CORS and secret rotation;
    - rollback.
18. Fix service-worker versioning, and add ErrorBoundaries with a chunk reload (W10).

**Done when:** you can answer "what happens at 2 a.m. if the API crashes?" with an alert, a log, and a runbook.

### Phase 3: Maintainability & scale (weeks 3 to 6)

19. Split the god files by feature, keep one shared escape helper, and use one route registry for the web nav, API protection and session guard (W9).
20. Add type safety: `// @ts-check` plus JSDoc first, then TypeScript for `shared` and the stores.
21. Fix the performance hot spots: a text index for search, pagination for `forFees`, a per-school cached dashboard overview, a single authentication pass per request, and PDF/Excel parsing in a worker.
22. Add end-to-end tests (Playwright) for the five money-critical flows, in a real browser against the real API: sign in, collect a fee, cancel a receipt, close a session, backup/restore. These would have caught B1.
23. Do a mobile pass on real phones for the cashier and principal screens.
24. Bring the docs (CODE_GUIDE, DECISIONS, README) back in line with the code.

### Phase 4: Before selling to many schools (ongoing)

25. Commission an external penetration test and a DPDP compliance review (consent, children's data, breach process).
26. Load-test with production-like data: run `apps/api/src/scripts/loadTest.js` against staging with 10+ schools.
27. Put unfinished modules behind feature flags (W11), and add per-school white-label branding.

---

## 7. Severity Index

| Severity                                    | Items                                                                                                                                               |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Critical**                                | **B9, B10** (Part 3)                                                                                                                                |
| **High**                                    | **B7, B8** (Part 2); **B11, B12, W18, W23** (Part 3)                                                                                                |
| **Medium**                                  | W3 to W6, W8 to W10; S4 to S8; P1 to P4; server error handling; ops items in §4.4; **W12 to W14, S14, S15, P7** (Part 2); **W19, W21, P8** (Part 3) |
| **Low**                                     | S9 to S13; P5, P6; documentation drift; **W15** (Part 2); **W16, W17, W20, W22, S16** (Part 3)                                                      |
| **Fixed** (verified 11 Dec 2026, `1f27dbd`) | B1 (was Critical) and W1; B2 to B6 (were High), including S1 to S3. See §10.8                                                                       |
| **UI**                                      | U1 to U18, in `UI_AUDIT_REPORT.md`                                                                                                                  |

---

## 8. How This Audit Was Done, and Its Limits

**What I read:**

- All API routes: 185 endpoints, with role guards extracted automatically.
- The auth middleware and the tenant plugin.
- The stores and the high-risk services: backup/restore, hard reset, imports, receipts, session lock, background jobs.
- In the web app: routing, auth, the API client, the print builders, the service worker and the key pages.
- The docs and the CI config.

**What I ran:** lint, build, format check, the dependency audit, and all three test suites.

**Live probes** (temporary files deleted afterwards, no app code changed):

1. A CORS preflight against the real Express app.
2. The real `runMonthlyPlan` for two schools.
3. A React test using the app's real query client, to reproduce the stale edit form.
4. A Zod parse of a PATCH body.

**Limits:**

- The 98 database-backed tests couldn't run here, because the sandbox blocks the MongoDB binary download. Those code paths were reviewed by reading only. CI should run them; see B5.
- No live deployment was tested.
- Mobile layout was reviewed from code in v1. Part 2 rendered the real screens in headless Chromium at 375, 768, 1280 and 1366 px (see `UI_AUDIT_REPORT.md`), but not on physical phones.
- Git history has a single commit, so earlier secret leaks couldn't be checked.

---

## 9. Part 2: Deep-Dive Addendum

After v1 you asked me to audit more. This pass went line by line through the modules v1 only skimmed:

- money: expense vouchers, payments, reversals, petty cash, transfers, opening balances;
- payroll finalise and reopen;
- session close and promotion;
- certificates numbering and admissions;
- all four Excel imports;
- backup and restore, and the exports;
- the school's own signed-off rules in `DECISIONS.md`, checked one by one against the code.

Each finding was verified in the code, and run where possible. Line numbers refer to commit `cceda3d`.

### 9.1 Effect on the verdict

- **The score stays 5/10.**
  - The bad news: two new **High** launch blockers (B7, B8) and five Medium issues.
  - The good news: the money engine is more careful than v1 gave it credit for (§9.5).
- **Launch blockers are now:** B1 (Critical), and B2 to B8 (High).

### 9.2 New Critical Blockers

#### B7. One Admin login can create, approve, pay and reverse any expense, with no second person involved

**Where:**

- `apps/api/src/routes/money.js` L212 defines `adminOnly = [authenticate, requireRole('admin')]`. It guards:
  - create voucher (L521);
  - **approve (L548)** and reject (L569);
  - pay (L616);
  - the reversal decision (L702).
- `packages/shared/src/roles.js` L12 says: _"Principal: read-only (no approvals since 2026-10-31)"_.
- `apps/web/src/pages/ExpenseVoucher.jsx` L131–145 says: _"The Admin asks for a reversal and approves it in one go"_.
- Nothing checks that the approver is a different person from the creator. I searched every route and service for a `createdBy` comparison and found none.

**What it means:** the "approval" step records the same person twice. One Admin password is enough to:

1. raise a fake voucher;
2. approve it;
3. pay it out of cash or the bank;
4. later reverse the payment.

`DECISIONS.md` still says _"Principal is the only approver"_ (L18) and _"Expenses entered and paid by Admin, approved by Principal"_ (L41). The documented control and the real control are different.

**Why it blocks a commercial launch:** schools, trustees and auditors expect two people (maker and checker) on money going out. It is also the first thing any fraud inquiry asks about.

**Fix (about 1 day):**

1. Add a server rule: refuse approve, reject and reversal decisions when `createdBy === req.user.id`. Allow it only when the school has explicitly switched on an audited "single-person mode" in Settings, for schools with only one Admin.
2. Make the approver a school setting (the Principal or a second Admin), optionally above an amount threshold. `DECISIONS.md` L41 already lists this threshold as "open".
3. Record the decision in `DECISIONS.md` with its date.

#### B8. A new financial year, and every new school, needs a developer to run a terminal command

**Where:**

- `apps/web/src/pages/FeeStructure.jsx` L27 always uses the current year: `getFinancialYear(new Date())`. There is no year picker.
- When no structure exists (L51–58), the screen tells the school Admin: **"Run the fee seed once (pnpm --filter @erp/api fees:seed) to load the school's fee chart, then reload this page."** It shows no form. See `audit-screenshots/10-fee-structure-developer-command.png`.
- The API can already create a structure: `PUT /fee-structure/:fy` (`routes/feeStructure.js` L71) records a `create` when none exists. The UI never offers this.
- `apps/api/src/services/sessionClose.js` L136–139: closing a year requires _"The fee structure for {next year} is ready"_.
- `apps/api/src/scripts/seedFeeStructure.js` L13–14 and L62: the seed loads **TVSM's** fee chart and village bus fees, for `DEFAULT_TENANT_ID` only.
- Adding a school in the Owner panel (`routes/owner.js`) creates no fee structure.

**What it means:**

- From **1 April 2027**, the Fee Structure screen will show the developer command, even for TVSM.
- Closing 2026-27 can't pass its own checklist from the UI.
- A second school added through the Owner panel can't set any fees, so it can't collect fees.

**Fix (1 to 2 days):**

- In the empty state, add "Create fee structure", either blank or "Copy from {previous year}".
- Add a year picker so next year's chart can be prepared before closing the current year.
- Remove the developer command from all user-facing text.

### 9.3 New Sync & Wiring Issues

| ID  | Severity | Problem                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Where                                                                                                                                                                                                                                                                                                                | Fix                                                                                                                                                                 |
| --- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W12 | Medium   | Payroll can be reopened and finalised again with a **lower** net salary after salary vouchers were already paid. Nothing blocks this or warns, so a staff member can end up paid more than the final payroll says. The salary cap is checked only when a voucher is created.                                                                                                                                                                                                                                                                                                                                                                       | `routes/payroll.js` L517–546 (reopen has no voucher check). The finalise blockers (L452–457) only check for missing records and salary lines. The review row already carries `salaryVoucheredPaise` (L439) but doesn't use it as a blocker. The cap check runs only at voucher creation (`routes/money.js` L199–208) | Block finalising, or require a reason plus a red warning, when `salaryVoucheredPaise > netPaise` for any employee. Show "already paid" amounts in the reopen dialog |
| W13 | Medium   | Receipt numbers don't continue the agreed series. `DECISIONS.md` L86 says _"The next receipt is 2054"_, but no setting or script can start the counter there, so the first live receipt will be `2026-27/S-0001`. The school's paper receipts 1–2053 and the system's receipts 0001–2053 will then share numbers within the same financial year. Imported old receipts are safely renamed `IMP-S-…`, but the paper copies parents hold are not.                                                                                                                                                                                                    | Format: `packages/shared/src/collect.js` L58–61. Counter: `services/stores.js` L816. Import numbers: `services/receiptImport.js` L267–268. No start-number setting exists anywhere                                                                                                                                   | Ask the school. If they need continuity, add an Admin-only, audited "first receipt number for this year" that works only before the first live receipt              |
| W14 | Medium   | **`DECISIONS.md` hasn't been updated since 18 Oct 2026.** Several of its rules are missing from the code, or the code quietly changed them: **Day Close** (cashier counts, Admin verifies; L40); **cheques** marked cleared or bounced (L30); **refunds** (L30); **Principal approval** (L18, L41; see B7); and the receipt format `FY2026-27/2054` (L86). The code uses `2026-27/S-2054`, changed on 2026-11-08 according to `models/Receipt.js` L45. Payment modes are cash and UPI only (`services/receiptSplits.js` L14, L21). Comments still describe a Day Close that doesn't exist (`routes/admissions.js` L154, `services/stores.js` L859) | `DECISIONS.md` and the files listed                                                                                                                                                                                                                                                                                  | Walk through `DECISIONS.md` with the school. Mark each rule as built, changed (with date) or dropped. The result doubles as your acceptance checklist               |
| W15 | Low      | Two "loading" states never finish: (1) Collect Fee's bank picker reads **"Loading banks…"** whenever UPI isn't ticked (visible in `audit-screenshots/07-collect-fee-1280.png`); (2) Cashbook shows an endless spinner if the date box is cleared. The cause: in TanStack Query v5, a _disabled_ query reports `isPending = true`                                                                                                                                                                                                                                                                                                                   | `pages/CollectFee.jsx` L559–563 and L779; `pages/Cashbook.jsx` L158–162 and L229                                                                                                                                                                                                                                     | Show spinners on `isLoading` (pending **and** actually fetching), or show a "Pick a date" message                                                                   |

### 9.4 New Security Findings

#### S14 (Medium). One spreadsheet upload can freeze the server for every school

**Proof (run during this audit):**

- I fed a crafted **97 KB** `.xlsx` file (it unpacks to 96 MB of XML) to the exact call the import routes use, `readSheet(new Blob([req.body]))`. It kept Node.js busy for **51.7 seconds**, then failed with "Maximum call stack size exceeded".
- A 385 KB variant took **58 seconds**.
- Node.js runs JavaScript on a single thread, so every request from every school waits during that time.
- An ordinary **200,000-row** file (2.9 MB, under the 5 MB limit) parsed in about 1 second and used **+189 MB** of memory before the 5,000-row limit rejected it. The row limit is applied only after the whole sheet has been parsed.

**Where:**

| Route file                | Upload limit | Parse | Row cap (after parse) |
| ------------------------- | ------------ | ----- | --------------------- |
| `routes/studentImport.js` | L61          | L73   | L81                   |
| `routes/receiptImport.js` | L77          | L36   | L88                   |
| `routes/rebates.js`       | L383         | L394  | L402                  |
| `routes/oldDuesImport.js` | L43          | L51   | L55                   |

**Who can trigger it:** only a signed-in Admin. In practice that means an insider, a stolen Admin password, or an innocent but unusual file. Because one server is shared by all schools, every school is affected.

**Fix:**

- Parse uploads in a `worker_threads` worker with `resourceLimits` and a 10 to 15 second timeout.
- Check the unpacked size of the sheet before parsing; fflate, already a dependency, can stop early.
- Allow one import per school at a time.

#### S15 (Medium). Backup restore trusts whatever is in the file

**Where:**

- `services/backup.js` L79–106.
- The file is plain, unsigned JSON. `backup.js` L13 says it is _"not encrypted or password-protected (owner's decision)"_.
- Records are written with the raw MongoDB driver (`col.insertMany`, L106). This skips:
  - Mongoose validation;
  - the "immutable" protection on receipts, ledger and audit entries;
  - the counters.

**What is already right:**

- Records belonging to another school are filtered out (L88: `d.tenantId === tenantId`).
- Existing records are never overwritten.
- The Owner role can't be forged. It needs a Firebase claim set by the server plus a `PlatformUser` record, and `PlatformUser` records are never in a backup (`middleware/authenticate.js` L38–57).

**The remaining risk:** an Admin who edits a backup file can **add** fake receipts, ledger entries (which change cash and bank balances) or audit-log lines to their own school. They will look genuine.

**Fix:**

- Sign backups (HMAC with a server secret) and refuse unsigned or edited files.
- Validate each record through its Mongoose model.
- Mark restored audit entries `restored: true`.
- Audit each restore with counts per collection.

### 9.4a New Performance Finding

#### P7 (Medium). The bell icon runs the heaviest report in the app every minute, on every Admin page

**Where:**

- `apps/web/src/layout/NotificationBell.jsx` L14–17 polls `GET /api/dashboard/overview` every 60 seconds. The bell sits in the top bar, so this happens on every Admin page.
- It only reads `pending` (L29) to show a count on the bell.
- On the server, that endpoint (`routes/adminDashboard.js` L84–104) runs `buildFeeRows`. That loads every active student, then every charge, receipt line and rebate for the year (`services/feesDatabase.js` L26–33), and on top of that computes every fund balance.
- I confirmed it in the browser: every Admin screen I opened made this call.
- A light endpoint already exists for most of this: `GET /money/pending` (`routes/money.js` L238).

**Effect:** each open Admin tab recalculates the whole school's fees every minute just to show a red dot. The load grows with student numbers times open tabs, and it shares the server with every other school.

**Fix:** add a small `/api/notifications/counts` endpoint that returns pending vouchers, reversals, cancellations and certificates using `countDocuments` only, and point the bell at it.

### 9.5 Verified Good in This Pass (keep it)

- **Money lock and transactions.** Every expense, payment, petty-cash entry and transfer runs in one MongoDB transaction behind a per-school lock (`services/moneyStore.js` L40–68). Two payments at the same moment can't both spend the same balance.
- **Decisions happen once.** A voucher can be approved or rejected only while it is `pending`, using one atomic `findOneAndUpdate` (`moneyStore.js` L541–560).
- **The salary cap is checked again inside the transaction** (`moneyStore.js` L492–510). Two salary vouchers saved together can't exceed net pay.
- **Every money form is idempotent.** Collect Fee keeps one key per open form and renews it only after success (`pages/CollectFee.jsx` L459, L703); the admission flow keeps two keys (L1324–1325). Retrying after a network drop can't create a second receipt.
- **Exports are safe.** The audit-log CSV blocks spreadsheet-formula injection (`routes/auditLog.js` L23–28), and the Excel exports never write formula cells.
- **Receipt numbers can't collide.** Imported receipts use an `IMP-` number space (`services/receiptImport.js` L267–268), and unique indexes back every number (`models/Receipt.js` L96–98).
- **The audit trail survives.** Hard reset keeps it (`services/hardReset.js` L18–22). Retention only trims routine sign-in, sign-out and export entries after 14 days (`services/auditRetention.js` L5–12).
- **One-way actions are double-locked.** Session close and promotion each need the typed year **and** the Settings PIN, and both resume safely if interrupted (`routes/session.js` L153–200, `routes/promotion.js` L208–237).
- **Rate limiting is set up correctly** behind one proxy hop (`app.js` L96, L125–134). Screen polling is modest (every 10 to 60 seconds).

### 9.6 Roadmap Additions

| Phase                   | Add                                                                                                                                 |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Phase 0 (stop the line) | B8: a "Create / copy fee structure" screen. B7: the server rule against self-approval                                               |
| Phase 1 (week 1)        | S14 (parse in a worker with a timeout), S15 (signed backups), W12 (payroll warning), W15 (loading states), P7 (light bell endpoint) |
| Phase 2 (weeks 2 to 3)  | W13 and W14: a one-hour session with the school to re-sign `DECISIONS.md` and agree receipt numbering                               |
| UI                      | See `UI_AUDIT_REPORT.md`, roadmap section                                                                                           |

### 9.7 How Part 2 Was Done

**Read line by line:**

- money: `routes/money.js`, `services/moneyStore.js`;
- payroll: `routes/payroll.js` (review, finalise, reopen);
- year-end: `routes/session.js`, `services/sessionClose.js`, `routes/promotion.js`;
- other flows: `services/certificateStore.js` (numbering), `routes/admissions.js`, all four import routes;
- data safety: `services/backup.js`, `services/hardReset.js`, `services/auditRetention.js`, `routes/auditLog.js`;
- auth: `middleware/authenticate.js`;
- the rules: `DECISIONS.md`, rule by rule against the code.

**Ran:** the spreadsheet-parser stress tests described in S14, using temporary files that were deleted afterwards.

**Still a limit:** database-backed behaviour couldn't run (the MongoDB binary download is blocked in the sandbox), so transaction behaviour was verified by reading the code, not by executing it.

## 10. Part 3: Core Logic Deep-Dive

You asked for more core auditing. Parts 1 and 2 covered security, wiring, money going out (expenses), imports and backups. This pass went line by line through the **core of the product: how fees are billed, collected, cancelled, carried into the next year and reported**, plus the payroll maths:

- the fee engine in `packages/shared` (dues, receipt and rebate rules, the school's own fee heads, mid-year fee changes);
- who gets billed, and for which months: fee posting, new admissions, re-activation, the bus module;
- receipts, cancellations, rebates and old-fee corrections, including their locks and transactions;
- the year switch on 1 April, Session Close, and the TC dues check;
- the cashbook, the balance sheet and fee receivables;
- payroll deductions;
- school separation (the tenant guard) at the database layer.

I also **fuzz-tested the fee engine**. That means 31,929 random receipts and rebates were run through the real code and checked against nine money rules (§10.5). I reproduced every finding below with the app's own functions.

**Re-checked on 11 December 2026 against commit `1f27dbd`** (the latest `main`, after PRs #33 to #44). All line numbers in this part refer to that commit. In the meantime the school removed late fees from the whole system (PR #39). So the late-fee parts of B9, B10, B12, W16, W17 and W20 no longer apply, and those findings are rewritten below. Everything else was confirmed on the new code. §10.8 lists what changed.

### 10.1 Effect on the verdict

- **Current score: 5.5/10** (an estimate, not a full re-audit). It was 4.5/10 when this part was first drafted on 2 December.
  - Up: blockers B1 to B6 from Part 1 are now fixed and verified in the code (§10.8). CI now checks lint, formatting, tests, the build and a dependency audit.
  - Still down: _who_ is billed, _for which months_ and _in which year_ is wrong in common situations. A cancellation rewrites past cashbooks, and a fee cut can make money already paid disappear (B9 to B12, W23). Money and data integrity stays at 6/10.
  - The good news: the fee arithmetic is excellent. In normal use the fuzz test found **zero** errors.
- **Launch blockers are now:** B9 and B10 (Critical); B7, B8, B11 and B12 (High).
- **Verdict: still not ready for commercial launch,** but closer than on 2 December.
- **Two dates matter:**
  - next-session admissions (usually January to March) for B10;
  - **1 April 2027**, the first year-end, for B9 and B11.
- The fixes are still small: about 8 to 10 extra working days in total. About 8/10 is still reachable.

### 10.2 New Critical Blockers

#### B9 (Critical). On 1 April every money screen jumps to the new year, before the old year is closed

**Where:**

- The app takes "this year" from the calendar, `getFinancialYear(new Date())`, in 33 places across 16 route and service files. The ones that matter most:
  - Collect Fee: `routes/receipts.js` L145;
  - the TC dues check: `routes/certificates.js` L178–179 (request) and L332 (draft), which read only that year (`services/certificates.js` L16–36);
  - the Admin dashboard (`routes/adminDashboard.js` L82), rebates (`routes/rebates.js` L413), and bus start and stop (`routes/transport.js` L133, L206).
- The old year is carried forward only when someone runs Session Close. Its checklist opens on 31 March (`services/sessionClose.js` L104–109). It also needs a fresh backup, no pending approvals and next year's fee structure (L110–148; see B8). So there is always a gap of days or weeks.

**What happens in the gap:**

1. **Last year's unpaid fees can't be collected.** Collect Fee shows only the new year, where nothing is due until June apart from one-time fees.
2. **The TC check is blind.** Reproduced with the real dues code on `1f27dbd`: a student who owes **Rs 3,600** for January to March 2027 asks for a TC on 5 April 2027. The check looks at 2027-28, sees Rs 0 and lets the TC through. The TC then marks the student inactive (`routes/certificates.js` L619–624), and at close the debt is carried forward for a student who has already left (`services/sessionClose.js` L32–78).
3. Advance payments for the new year are accepted from families who still owe for last year. This breaks the oldest-first rule (`DECISIONS.md` L28).
4. The dashboard's "pending" figure drops to almost zero on 1 April.

**Why it blocks a launch:** it hits the first year-end (1 April 2027, under four months away) and every year after. April, right after the annual exams, is when most families ask for TCs.

**Fix (2 to 3 days):**

1. Make every dues check (TC, Collect Fee, dashboard) look at **every open year**, not only the calendar year. These are read-only changes.
2. While an older year is still open, refuse new-year collections from a student who owes in it, with the message "Close 2026-27 first".
3. Let the close checklist be completed in March (backup, approvals, next year's chart), so the close can run on the morning of 1 April. Later, consider carrying forward automatically on 1 April and locking the year after the audit.

#### B10 (Critical). New students are billed from June, whatever day they join, including students admitted for next year

**Where:**

- `services/feePlan.js` L27–114 builds a student's charges from the first billing month of the current year (June by default). For tuition, the only date it looks at is today (L104–107). The bus fee already has a start month (L108–112); tuition has none.
- The joining date, `firstAdmissionDate` (`models/Student.js` L33), is stored but never read by the fee code.
- Add Student posts the plan straight away (`routes/students.js` L323–328).
- "Admit" in New Admissions creates an **active** student (`services/admissionStore.js` L292–303). The monthly job then bills every active student for the current calendar year (`services/monthlyPlan.js` L41–47).
- New Admissions has its own session setting (`routes/admissions.js` L170–172), so admitting in January to March for next year is the designed workflow. The Admit route (L499–544) never checks the session.

**Reproduced with the real billing code on `1f27dbd`:**

- **Joined 20 November 2026** (Rs 1,200 a month): on the first visit the family owes **Rs 7,200 of tuition for June to November**, all from before the child joined. Admission and form fees (Rs 3,100) come on top.
- **Admitted on 15 March 2027 for 2027-28** (Rs 1,000 a month): billed all ten months of 2026-27, which is **Rs 10,000**. Session Close then carries the Rs 10,000 into the child's first real year as an "Old Fee" (`services/sessionClose.js` L32–78).

**Why it blocks a launch:** every family affected gets a wrong bill on day one. Next-session admissions usually run from January to March, so this starts within weeks.

**Fix (1 to 2 days):**

1. Store the month a student's fees start from, defaulting to the joining month, and have `chargesForStudent` skip earlier months. If the school wants to charge the whole session anyway, make that an explicit setting.
2. Never bill a student admitted for a future session in the current year. Start their fees from that session's first month, or keep them "upcoming" until 1 April.

#### B11 (High). Cancelling an old receipt silently rewrites past cashbooks and acts as a refund with no record

**Where:**

- A receipt of **any age** in an open year can be cancelled:
  - by the Admin directly (`routes/receipts.js` L649–650; `services/stores.js` L1343);
  - by a Cashier's request plus the Admin's approval (`routes/receipts.js` L596–597; `routes/cancellations.js` L112–116; `services/stores.js` L1236, L1312).
- A 3-letter reason is enough (`routes/receipts.js` L80–82). Neither the API nor the screen (`pages/ReceiptView.jsx` L368–388) limits how old the receipt can be.
- The cashbook removes cancelled receipts from **every** day: the receipt's own day and every opening balance since (`services/cashbookStore.js` L17–22, L90–113). The day the cancellation is approved shows only a count, with no amount (L114–118; `services/cashbook.js` L34). The balance sheet does the same (`services/reportsStore.js` L24–31).
- No file in the API records a refund, although `DECISIONS.md` L30 says refunds are Admin-only. Day Close (L40) isn't built (W14), so no day is ever frozen.

**What it means:**

- A cancellation is treated as if the receipt never existed, back-dated to its original day. Every printed cashbook since then stops matching the system.
- The cash disappears from the books, with no record of who got it back. One Admin login can cancel a genuine cash receipt from weeks ago and take the same amount from the drawer. The cash count still balances.
- The parent's payment also stops counting, so the family is asked to pay again.

**Why it blocks a launch:** in accounting software a past day must never change; a correction is a new, dated entry. This is one of the first things an auditor checks.

**Fix (2 to 3 days):**

1. Let Cashiers cancel only same-day receipts.
2. Turn any later cancellation into a **dated reversal**. It appears, with its amount, in the cashbook of the day it is approved, and past days stay as they were.
3. When money goes back to the parent, record the refund (who received it, how much, cash or bank), as `DECISIONS.md` L30 requires.
4. Build Day Close (L40), so a day that has been counted can't change.

#### B12 (High). The RTE flag does nothing: RTE children are billed like everyone else

**Where:**

- `isRTE` is set from the Excel REMARK column (`services/studentImport.js` L233). It can be edited (`routes/students.js` L86) and shows as a badge (`pages/Students.jsx` L258, `pages/StudentProfile.jsx` L122).
- No fee code reads it. Apart from those places, it appears only in the Fees Database rows and a student-list filter (`services/feesDatabase.js` L145, `services/stores.js` L382).
- An "RTE" concession category exists (`packages/shared/src/rebateCategories.js` L10), but someone has to add it by hand for each child, every year.

**Reproduced on `1f27dbd`:** an RTE child with no manual concession owes Rs 7,200 in tuition by 25 November 2026. That balance blocks the child's TC (`DUES_PENDING`) unless the Admin types an override reason, and Session Close carries it into the next year.

**Why it matters:** under the RTE Act 2009 (Section 12(1)(c)), children admitted on the reserved seats must be taught free; the state reimburses the school. Billing them and holding back their TC is a legal and reputational risk. A flag that looks as if it works is worse than no flag.

**Fix (half a day):**

1. When `isRTE` is set, either skip the heads that are free under RTE in the fee plan, or create the RTE concession automatically. Confirm the exact heads with the school; transport is usually still charged.
2. Show "RTE: free" on the dues screen.
3. Add a report of RTE students who have any balance.

### 10.3 New Sync & Wiring Issues

| ID  | Severity | Problem                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Where                                                                                                                                                                                                                                                                                                                                                                                                       | Fix                                                                                                                                                                                                                                                                                                                                                                      |
| --- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| W16 | Low      | **Fees fall due 5 days earlier than the signed-off rule.** `DECISIONS.md` L81 says "due on the 15th", but every default in the code is the 10th. The seed script sets no due day, so a new or re-seeded fee chart gets the 10th. Since late fees were removed (PR #39), this costs nobody money: a month just shows as due from the 10th and overdue from the 21st, instead of the 15th and the 26th. It was High while late fees existed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `packages/shared/src/fees.js` L17–21 (`dueDay: 10` at L19); `models/FeeStructure.js` L94; `routes/feeStructure.js` L36 (`.default(10)`); `scripts/seedFeeStructure.js` (no `dueDay`)                                                                                                                                                                                                                        | Ask the school which day is right. Then change the three defaults or `DECISIONS.md`, and check the live chart in Settings → Due Date                                                                                                                                                                                                                                     |
| W17 | Low      | **Moving the due day earlier makes the current month overdue at once.** The move updates every month whose stored due date is still ahead, setting it to the new day of the same month, even when that day has already passed. Example: changing the due day from 20 to 5 on 18 November moves November to the 5th, so every student who hasn't paid November shows as overdue the same day. With late fees gone, no money is charged; in the first draft this was a Rs 100 late fee                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `services/stores.js` L557–578 (picks `dueDate > today` at L562, writes the new date at L572 without checking that it's still ahead); called from `routes/feeStructure.js` L389–439                                                                                                                                                                                                                          | Move only months whose new due date is still ahead. Before saving, show "N students will show as overdue today"                                                                                                                                                                                                                                                          |
| W18 | High     | **Re-activating a student bills every month they were away.** Re-activation clears the leaving date, and the monthly job (every 6 hours) posts every month from June to today for every active student. It never looks at when they left. Cancelling a TC re-activates the student in the same way. Re-activation is also the only way to collect old dues from a leaver, because Collect Fee and the ledger refuse inactive students. Reproduced on `1f27dbd`: a student who left in August 2026 and is re-activated in January 2027 is billed September to January tuition (5 months, Rs 6,000 at Rs 1,200 a month) within 6 hours                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `routes/students.js` L355–358; `services/certificateStore.js` L226–237; `services/monthlyPlan.js` L41–47; `services/feePlan.js` L104–107; `routes/receipts.js` L317–322; `routes/ledger.js` L59–61                                                                                                                                                                                                          | Let the cashier collect existing dues from an inactive student without re-activating them; no new months get posted. On re-activation, ask "bill from which month?" and store the answer, so the plan skips the gap                                                                                                                                                      |
| W19 | Medium   | **After the first year close, the Balance Sheet counts every carried rupee of fees receivable twice, and the error grows each year.** The close copies each student's unpaid amount into the next year as a new Old Fee, but the original charges stay unpaid. The receivable query adds up the charges of every year. Mid-year fee changes (PR #39) are now added into the same single total                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `services/reportsStore.js` L158–210 (L177 matches the charges of every year); `routes/session.js` L238–246 and `services/stores.js` L627–657 (the copy); shown at `services/reports.js` L178                                                                                                                                                                                                                | Leave out the charges of closed years, or count only the carried copy. Add a test: the receivable just before a close equals the receivable just after it                                                                                                                                                                                                                |
| W20 | Low      | **Two `DECISIONS.md` rules differ from the code** (adds to W14): (1) L27 and L83 still describe a Rs 100 late fee, but the school removed late fees from the whole system on 6 December 2026 (PR #39); (2) L28 says the Admin may skip older dues with a reason, but oldest-first is enforced for everyone. That is stricter than agreed, not risky                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `packages/shared/src/fees.js` L9–10 (no late fee); `packages/shared/src/collect.js` L127–145 (oldest first, for everyone)                                                                                                                                                                                                                                                                                   | Update `DECISIONS.md` (late fee removed, with the date). Confirm the skip rule in the W14 walkthrough                                                                                                                                                                                                                                                                    |
| W21 | Medium   | **The salary cut for late coming (LC) is charged per late arrival, which is much harsher than the table looks.** The table reads "2 to 4 LCs: 0.5 day; 5 to 7 LCs: 1 day", but the code charges each LC its row's price and adds them up. On Rs 30,000 a month (October 2026): 4 late arrivals cost Rs 1,452 (Rs 484 if the table is a monthly total), 7 cost Rs 4,355 (vs Rs 968) and 10 cost Rs 8,710 (vs Rs 1,452). A test pins the per-LC reading as "the owner's table", but the rule book the code cites is missing from the repo. The payroll code changed only in formatting since the first draft, so these figures still hold                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `packages/shared/src/payrollCalc.js` L191–196 (adds `lcDeductionDays(n)` once per LC); `packages/shared/src/payroll.js` L73–87 (the table); `payrollCalc.test.js` L65–70; rule book cited at `payrollCalc.js` L9–10 (`claude/Payroll_Rules_2026-11-12.md`, not in the repo)                                                                                                                                 | Get the owner's written confirmation, using a worked example. Ask the school's CA whether the cut is proportionate under wage law. Commit the rule book                                                                                                                                                                                                                  |
| W22 | Low      | **Three money steps run outside the per-student lock:** (1) a receipt is checked against charges read before its transaction; only receipts and rebates are re-read inside it; (2) stopping the bus checks for payments and then deletes months, in separate unlocked steps; (3) advance months are posted before the receipt's checks and stay posted if the receipt is refused. With (1) or (2), a payment can land on a charge that was just lowered or deleted. The `Math.max` clamp then hides the over-credit, so that money counts nowhere                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | (1) `routes/receipts.js` L315, L352 vs `services/stores.js` L880–892; (2) `routes/transport.js` L229–258; (3) `routes/receipts.js` L326–337, `services/feePlan.js` L162–218; clamp at `packages/shared/src/fees.js` L182                                                                                                                                                                                    | Re-read charges inside `issue()`. Run the bus stop in a transaction under the student lock. Post advance months inside the receipt transaction                                                                                                                                                                                                                           |
| W23 | High     | **New in PR #39: a fee cut on months that are already paid makes the extra money disappear.** When the Admin lowers a fee and applies it to posted months, the engine moves the overpaid part forward as an advance on the student's next month of the same fee. If no later month has room, the advance is shown nowhere. That happens when the family paid the whole year ahead, when it is March, or when the student leaves. It isn't on the student's page, isn't a refund to record, doesn't affect the TC check, and isn't carried by Session Close. The school-wide fee receivable takes it off as one total, so it also hides other families' real dues. Reproduced with the real code: a family pays Rs 10,000 for June to March in June, and in September tuition is cut from Rs 1,000 to Rs 800 for all posted months. Every screen then shows billed Rs 8,000, paid Rs 8,000, due Rs 0, so the extra Rs 2,000 is gone. With one other family owing Rs 2,000, the receivable report shows Rs 0. The fuzz test with random fee cuts found the same in 515 of 4,000 student-years. A rebate bigger than the reduced fee has the same netting effect. The preview tells the Admin only "N months, Rs X lower" | `packages/shared/src/fees.js` L150–181 (the advance is spent only on later months of the same fee; nothing is returned for what is left); `services/feeRevisions.js` L42–89 (the plan ignores payments); `services/sessionClose.js` L32–78 (carries only amounts above 0); `services/reportsStore.js` L158–210 (one total, clamped only at the end); `components/FeeRevisionPanel.jsx` L88–93 (the preview) | Until fixed, don't apply a fee cut after families have paid ahead. Then: in the preview, show "N families have already paid these months; Rs X will become credit". Keep any leftover as a visible student credit, or as a refund to record (`DECISIONS.md` L30). Carry credits at Session Close, and work out the receivable per student, with credits shown separately |

### 10.4 New Security Finding

#### S16 (Low). The tenant guard has two blind spots (no leak found today)

The guard in `plugins/tenantScope.js` is strong (§10.5). Two gaps are worth closing before more schools join:

- **Aggregations are checked only at their first step** (L69–75). A later `$lookup` or `$unionWith` step could read another school's data. The only `$lookup` today (`services/reportsStore.js` L164) joins by record ID, so it is safe.
- **New records must have a school, but not necessarily the right one** (`required: true`, L47). A future bug that took the school from the request body instead of the login would not be caught.

**Fix:** add a test or lint rule that every `$lookup` filters by school. On save, check that `tenantId` matches the signed-in user's school.

### 10.4a New Performance Finding

#### P8 (Medium, grows every year). The cashbook and money reports re-read the school's whole history on every view

**Where:**

- Each cashbook and money report loads the ID of **every cancelled receipt the school has ever had** and sends the whole list back to the database as an exclusion list (`services/cashbookStore.js` L17–22, L90–91; `services/reportsStore.js` L24–31).
- The cashbook's opening balance adds up **every receipt since the first day**, on every view (`services/cashbookStore.js` L110–113). The balance sheet and the year-close snapshot work the same way.

**Effect:** fast in year one, slower every year after. By year three, every cashbook view scans three years of receipts and carries thousands of IDs.

**Fix:** store each day's closing balances when the day is closed (the Day Close in B11), and start from the last stored day. Filter out cancellations with a database join instead of a growing list of IDs.

### 10.5 Verified Good in This Pass (keep it)

- **The fee arithmetic held up under fuzz testing.** The test was re-run on `1f27dbd` with 4,000 random student-years. It used random fees, billing months, the school's own fee heads, bus fees, old dues, partial payments and rebates. That produced 15,450 receipts and 16,479 rebates through the real `planReceipt`, `planRebate` and `computeDues`. **None of nine rules was ever broken:**
  - receipt lines add up to the total;
  - no charge is paid beyond what it owed;
  - the oldest month is paid first;
  - no due goes negative;
  - paid plus concession never exceeds the fee;
  - outstanding = billed − concession − paid;
  - the receipt's old dues plus new dues = total due;
  - rebate lines add up to the rebate;
  - every rupee received is counted as paid somewhere.

  Bad inputs were refused with clear reasons (`OVER_PAYMENT`, `OLD_FEES_PENDING`, `EMPTY`). The only breaks came from mid-year fee **cuts** (W23). Fee **raises** behave as designed: a month that was already paid owes the difference, and the next payment goes to it first.

- **Every money screen sees the same mid-year fee changes.** Every file that calls the fee engine (nine places) passes the revised amounts. The changes are insert-only and audited, and two Apply clicks at the same moment can't both land (`models/FeeRevision.js` L28–30, L40; `services/stores.js` L702, all or nothing).
- **Rebates and old-fee corrections queue behind receipts.** They take the same per-student lock and transaction, and re-read fresh data (`services/rebateStore.js` L86–95, `services/oldFeeStore.js` L38–40). The rebate-against-receipt race I suspected doesn't exist.
- **Receipts can't be back-dated.** The date always comes from the server clock (`models/Receipt.js` L91; `routes/receipts.js` L339), and the number is taken inside the transaction (`services/stores.js` L893–897).
- **Closed years are locked at the database layer** on 12 money collections, now including fee changes (`services/sessionLock.js` L6–17, L33–45). A year freezes as soon as its close starts, so the carried amounts can't go stale.
- **The close can't carry only part of the dues.** It only adds, counts what it wrote, and stops on a mismatch or on hand-entered Old Fees (`routes/session.js` L238–252, `services/stores.js` L663–678).
- **School separation is enforced for every query type**, including aggregations and bulk writes, and no record can be moved to another school (`plugins/tenantScope.js` L13–102). The only bypasses (backup, data reset, the owner panel) filter by school themselves.
- **Cancellation decisions happen once** (`services/stores.js` L1312–1341), and stopping the bus never deletes a paid or rebated month (`routes/transport.js` L229–249).
- **Payroll money is exact.** Amounts are whole paise, rounding goes to the nearest rupee (halves up), and ESIC is 0.75% rounded up (`packages/shared/src/payrollCalc.js` L148–155).

### 10.6 Roadmap Additions

| When                                     | Add                                                                                                                     |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Now, before next-session admissions open | B10 (bill from the joining month; never bill next year's admissions in the current year), B12 (RTE)                     |
| Before the next mid-year fee cut         | W23 (show and keep the families' credit; until then, don't cut a fee after families have paid ahead)                    |
| Before 1 April 2027                      | B9 (dues checks across all open years; close on 1 April), B11 (same-day cancellation, dated reversals, a refund record) |
| Phase 1 (week 1)                         | W17, W18, W19, W22                                                                                                      |
| Phase 2, with the school                 | W16, W20 and W21, in the `DECISIONS.md` walkthrough from W14                                                            |
| Phase 3                                  | P8 (daily balance snapshots through Day Close), S16                                                                     |

### 10.7 How Part 3 Was Done

**Read line by line:**

- the fee engine: `packages/shared/src/fees.js`, `collect.js`, `customHeads.js`, `classes.js` (stream fees), `financialYear.js`;
- billing: `services/feePlan.js`, `services/feeRevisions.js`, `services/monthlyPlan.js`, `routes/students.js`, `routes/admissions.js`, `services/admissionStore.js`, `routes/transport.js`;
- receipts and cancellations: `services/stores.js` (the fee, charge and receipt stores), `routes/receipts.js`, `routes/cancellations.js`, `services/receiptSplits.js`;
- rebates and old fees: `services/rebateStore.js`, `services/oldFeeStore.js`, `routes/oldFeeAdjustments.js`;
- year-end and TC: `services/sessionClose.js`, `routes/session.js`, `services/sessionLock.js`, `routes/certificates.js`, `services/certificates.js`, `services/certificateStore.js`;
- the books: `services/cashbook.js`, `services/cashbookStore.js`, `services/reportsStore.js`, `routes/reports.js`;
- payroll: `packages/shared/src/payrollCalc.js`, `payroll.js` and their tests;
- school separation: `plugins/tenantScope.js` and every raw database call;
- the fee rules in `DECISIONS.md`.

**Ran:** temporary scripts, kept outside the repo, that import the app's real code:

- the fuzz test in §10.5, with and without random fee changes;
- reproductions of B9, B10, B12, W18, W21 and W23. For W17, the two database calls were replaced by an in-memory stand-in.

**Re-check on 11 December 2026:** every file above was compared with its version in PRs #33 to #44. The fuzz test and the reproductions were re-run on `1f27dbd`, and every line number was mapped to the new code.

**Limits:** as before, the database couldn't run in the sandbox, so locks and transactions were checked by reading the code. The RTE and wage-law points are things to check with the school's CA or lawyer, not legal advice.

### 10.8 Status on 11 December 2026 (commit `1f27dbd`)

> **Later on 11 December, `main` moved to `1aadbcf`.** It added a separate Owner-panel login and an attempt to fix the dependency audit (see the `pnpm audit` item below). None of the files cited in Part 3 changed, so every finding and line number above still holds.

**What changed in the repo since 2 December:** nine merged PRs (#33 to #35, #38, #39, #41 to #44), touching about 215 app files (+11,800 / −4,900 lines):

- sign-in across Vercel and Railway, passwords by role, encryption of Aadhaar, PAN and bank numbers, browser security headers, a crash screen;
- the whole repo formatted with Prettier, with CI gates;
- fee rules per school (billing months), mid-year fee changes, and **late fees removed**;
- the school's own fee heads, and renaming or switching off the four standard heads;
- classes and sections per school, streams and stream-wise fees.

**Health check on `1f27dbd`:**

- lint ✅, formatting ✅, build ✅;
- tests: shared 178/178, web 503/503, API 792 passed. The 109 database tests were skipped only because the sandbox can't download MongoDB; CI now fails rather than skipping them.
- `pnpm audit`: **3 new findings (1 critical, 1 high, 1 moderate)**, published 8 to 10 December. All three are in the `mongodb` driver 7.5.0 that comes with the test tool `mongodb-memory-server` 11.3.0. The live app is **not** affected: mongoose 9.13.2 uses the patched driver 7.9.1. Later on 11 December, commit `1ccf395` added an override for this driver to `package.json`, but not the matching `pnpm-lock.yaml` change. **Since then `pnpm install --frozen-lockfile`, the first CI step, fails on `main`** (`ERR_PNPM_LOCKFILE_CONFIG_MISMATCH`, reproduced here). The CI run and the Vercel deployment of `1aadbcf` both failed. PR #45 has the same `package.json` with the matching lockfile, and it passed CI, so committing that lockfile fixes it. An override of `^7.9.0` rather than `^7.8.0` would also rule out the moderate advisory.

**Blockers (verified in the code):**

| ID  | Was      | Now      | Evidence                                                                                                                                                                                                                                                                                                  |
| --- | -------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | Critical | ✅ Fixed | `apps/api/src/app.js` L117–122 allows `X-School-Id`; a test covers the browser preflight. W1, which has the same cause, is fixed with it                                                                                                                                                                  |
| B2  | High     | ✅ Fixed | `services/monthlyPlan.js` keeps one run summary per school; `routes/adminDashboard.js` L124 asks for the signed-in school's                                                                                                                                                                               |
| B3  | High     | ✅ Fixed | `pages/StudentForm.jsx` L182–184 drops the cached record after a save; `StudentForm.test.jsx` L72 covers reopening Edit                                                                                                                                                                                   |
| B4  | High     | ✅ Fixed | `config/env.js` L81–83 refuses the emulator setting in production                                                                                                                                                                                                                                         |
| B5  | High     | ✅ Fixed | `.github/workflows/ci.yml` runs lint, the format check, tests, the build and `pnpm audit`; database tests fail in CI instead of skipping. CI is red on `main` again since `1ccf395`, at the install step, because the lockfile wasn't updated (see the `pnpm audit` item above)                           |
| B6  | High     | ✅ Fixed | AES-256-GCM field encryption (`utils/fieldCrypto.js`, `utils/encryptedFields.js`) on students, admissions and employees; production refuses to start without the key (`config/env.js` L76); backups carry the encrypted values. The backup file itself is still not password-protected (owner's decision) |
| B7  | High     | ❌ Open  | `routes/money.js` L273 (`adminOnly`) guards approve (L631), reject (L657) and reversal decisions (L812); `services/moneyStore.js` L658 (`decideVoucher`) never compares the approver with the creator                                                                                                     |
| B8  | High     | ❌ Open  | `pages/FeeStructure.jsx` L62 still shows the `fees:seed` developer command; there is no year picker, and the Owner panel still creates no fee chart                                                                                                                                                       |
| B9  | Critical | ❌ Open  | §10.2 (still 33 calendar-year lookups in 16 files)                                                                                                                                                                                                                                                        |
| B10 | Critical | ❌ Open  | §10.2 (re-run on `1f27dbd`)                                                                                                                                                                                                                                                                               |
| B11 | High     | ❌ Open  | §10.2 (the cancellation and cashbook logic changed only in formatting)                                                                                                                                                                                                                                    |
| B12 | High     | ❌ Open  | §10.2 (`isRTE` is still read by no fee code)                                                                                                                                                                                                                                                              |

**Part 3 findings:** W16 (High → Low) and W17 (Medium → Low) were downgraded because late fees were removed. W20 is now mostly a `DECISIONS.md` update. W18, W19, W21, W22, S16 and P8 were confirmed unchanged. W23 is new (High).

**Not re-checked in this pass:** W2 to W15, S4 to S15, P1 to P7 and the UI report (U1 to U18). PR #35's description says it also fixes W3, W4, W6, W10 and S5.
