# UI / UX, Accessibility & Responsiveness Audit

> **Status:** Findings describe commit `cceda3d`. Owner decisions and phase plan are tracked in `docs/AUDIT_STATUS.md`.

**Product:** Aksoftect ERP (TVSM School ERP & Fee Management). **Commit audited:** `cceda3d`. **Date:** 2 December 2026
**Companion report:** `AUDIT_REPORT.md` covers code, security and operations. Shared IDs (B8, W15) refer to it.
**Evidence:** 15 screenshots in `audit-screenshots/`, each named after the finding it supports.

**Method:**

- **What was rendered:** the **real web app**, built from this commit's source with the project's Vite and Tailwind setup, in headless Chromium 158.
- **Data:** every API call was answered with realistic school data, in the exact shapes the API returns (copied from the route `shape…` functions and the page tests).
- **Coverage:** 35 scenarios:
  - roles: Admin, Principal, Cashier, Owner;
  - widths: **375 px** (phone), **768 px** (tablet), **1280 px** and **1366 px** (laptops);
  - light and dark mode;
  - empty, error and API-down states.
- **Accessibility:**
  - **axe-core 4.14.1** (WCAG 2.0/2.1/2.2 A and AA plus best practice) on the 12 key screens;
  - keyboard tests on dialogs;
  - automatic measurement of overflow, clipped text, tap-target sizes and font sizes.
- **No app code was changed.** The harness lived outside the repo.

---

## 1. Executive Summary

### UI readiness score: **6.5 / 10**

**Verdict: looks professional and consistent on a desktop. It needs one focused pass before it is sold: phones, accessibility and white-labelling.**

**What already works well:**

- This is better UI work than most AI-built apps. There is one real design system: colour tokens, one Card, StatCard and Table set, and the Inter font.
- Money is formatted the Indian way everywhere (₹17,61,420.50) with aligned digits.
- Dark mode works on every screen.
- Error and empty states are clear.
- In all 35 scenarios, **no page scrolled sideways**.
- On phones, tables turn into cards and the menu becomes a drawer.

**The problems found are specific and cheap to fix, but several are visible to customers:**

- money amounts are cut off on the Dashboard;
- three colour values fail contrast on every page;
- dialogs leak keyboard focus;
- TVSM's crest and name appear for every school;
- a developer command is shown to the school Admin.

| Area                           | Score | Why                                                                                                                                                                                                                    |
| ------------------------------ | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Visual design & consistency    | 8/10  | One token-based design system, consistent cards and spacing, Indian number format, `tabular-nums`. Some money tables show raw `2026-11-10` dates, and the Collect Fee form uses 10–11 px text                          |
| Desktop & tablet layout        | 6/10  | No page-level overflow. But Dashboard amounts are **clipped at 768 px and at 1366 px**, and the Expense Vouchers table hides its Status column at 1280 px                                                              |
| Phone (375 px)                 | 5/10  | Card tables, drawer menu and stacked forms work. But Students cards lose 7 of 10 labels, the Collect Fee header overlaps, and 91% of tap targets on Students are under 24 px                                           |
| Accessibility (WCAG 2.2 AA)    | 5/10  | Labels, roles, `aria-live` and alt text are mostly present. **Contrast fails on every page**, dialogs have no focus trap or focus return, the page title never changes, and there is no skip link                      |
| Loading / empty / error states | 7/10  | Clear errors with "Try again", friendly empty states, a calm slow-start message. But two loading states never end (W15), there is no offline indicator, and no way out when the API is down                            |
| White-label (many schools)     | 4/10  | TVSM's crest and name appear on the start screen and in the installed app for **every** school. The developer's personal phone and Gmail are on the login page. A terminal command appears on the Fee Structure screen |

### Automated accessibility results (axe-core, 12 screens)

| Rule                         | Count    | Where                                                                                                                             |
| ---------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `color-contrast` (serious)   | 24 nodes | Breadcrumbs and captions on **every** page; green "Paid" amounts and 10 px labels in Collect Fee; white text on blue in dark mode |
| `empty-table-header` (minor) | 3        | Students (select column), Users (actions column)                                                                                  |
| `target-size` (serious)      | 2        | Login page contact links (17 px tall)                                                                                             |

Only two screens had zero violations: the Cashier Dashboard and Expense Vouchers.

---

## 2. Critical Blockers (Fix Immediately)

### U1 (High). The Dashboard cuts off money amounts: ₹31,200 shows as "₹31,20"

**Evidence:**

- On a 768 px tablet, the Fee Collection tiles show **"₹31,20"**, "₹11,50" and "₹42,700" (the last one overflowing its tile). See `audit-screenshots/04-dashboard-amounts-clipped-768.png`.
- On a **1366 px laptop** (India's most common laptop screen) with a busy day's totals, "₹2,45,600.50" shows as **"₹2,45,600.5"**. I measured it: the text needs 157 px but the tile is 111 px. See `audit-screenshots/03-dashboard-amounts-clipped-1366.png`.

**Why it matters:** this is the first screen the owner and Admin see. A clipped "₹31,20" can be read as ₹3,120. On a money dashboard, a misread number is worse than no number.

**Where:**

- `apps/web/src/pages/Dashboard.jsx` L158–166: `CashOnlineTotal` puts three `StatCard`s in `grid grid-cols-3`.
- L189: two of those groups sit side by side from `md` up, so there are six amount tiles across.
- `components/ui/Card.jsx` L40: the value is a fixed `text-2xl`.

**Fix (about 1 hour):**

- Let the groups stack until `xl` (`xl:grid-cols-2`).
- Make the value size responsive (`text-xl 2xl:text-2xl`) and add `min-w-0 break-words`.
- Never clip a number. If space really runs out, wrap it.

### U2 (High). The Fee Structure screen tells the school to "Run … pnpm --filter @erp/api fees:seed"

**Evidence:** `audit-screenshots/10-fee-structure-developer-command.png`.

**Where:** `apps/web/src/pages/FeeStructure.jsx` L51–58.

**What it means:** the screen offers no form, no button and no year picker (L27). This is the UI side of blocker **B8**: from 1 April 2027, and for every new school, fees can't be set up without a developer.

**Fix:** offer "Create fee structure" (blank, or "Copy from last year") and a year picker. Remove the command from all user-facing text.

### U3 (High, quick fix). Three colour values fail contrast on every page, and dark-mode buttons fail

| Token (file:line)                        | Value     | Used for                                                                  | Measured     | Needed  |
| ---------------------------------------- | --------- | ------------------------------------------------------------------------- | ------------ | ------- |
| `--text-muted` (`styles/tokens.css` L13) | `#64748b` | Breadcrumbs, subtitles and captions on the grey page background `#f1f5f9` | **4.34 : 1** | 4.5 : 1 |
| `--success` (`styles/tokens.css` L8)     | `#16a34a` | "Paid ₹…" amounts, "Received" text                                        | **3.29 : 1** | 4.5 : 1 |
| Dark `--brand` (`styles/index.css` L89)  | `#3b82f6` | **Every primary button in dark mode**, with white text                    | **3.67 : 1** | 4.5 : 1 |

`tokens.css` L13's own comment says "slate-600", but `#64748b` is actually slate-500. Using the intended slate-600 (`#475569`) fixes most of the 24 contrast failures in one line.

**Fix:**

- Light mode: `--text-muted` → `#475569` and `--success` → `#15803d`.
- Dark mode: keep `#3b82f6` for accents, but give buttons `#2563eb`, or use dark text on light-blue buttons.
- Then re-run axe.

### U4 (High before a second school). TVSM's branding is shown to every school

**Where:**

- **The start screen**, which every user of every school sees on each visit: it is hard-coded to TVSM's crest with `alt="TVSM logo"` (`apps/web/src/App.jsx` L213–216). See `audit-screenshots/11-start-screen-tvsm-logo.png`.
- **The installed app (PWA)** is named "TVSM School ERP" / "TVSM ERP" for everyone: `public/manifest.webmanifest` L2–3 and `index.html` L14.
- **The developer's personal mobile number and Gmail** appear on the login page (`pages/Login.jsx` L105–110) and in the footer of every page (`layout/Footer.jsx` L8–9).

**Why it matters:** a second school will see another school's crest every morning. For a product sold to many schools, this looks like a data mix-up even though it is not one.

**Fix:**

- Start screen: show the product logo (AK), or the school's own logo once it is known.
- Use a neutral PWA name ("Aksoftect ERP").
- Use a support email on the company domain.

---

## 3. Sync & Wiring Issues (what the screen shows vs. the real state)

| ID  | Severity | What the user sees                                                                                                                                                                                                                                                                                                                                                                        | Where                                                                                                                                                        | Fix                                                                                                                       |
| --- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| U1  | High     | Money amounts clipped on the Dashboard (see §2)                                                                                                                                                                                                                                                                                                                                           | `pages/Dashboard.jsx` L158–166, L189; `components/ui/Card.jsx` L40                                                                                           | Responsive grid and font size                                                                                             |
| U5  | Medium   | **"Loading banks…" when nothing is loading.** It appears whenever UPI is unticked, on every Collect Fee screen (`audit-screenshots/07-collect-fee-1280.png`). Cashbook spins forever if the date box is cleared. (W15)                                                                                                                                                                    | `pages/CollectFee.jsx` L559–563, L779; `pages/Cashbook.jsx` L158–162, L229                                                                                   | Use `isLoading`, not `isPending`, for disabled queries                                                                    |
| U6  | Medium   | **On phones, Student cards show "2101 / Play Group / A / Ward 1, Bhedaghat" with no labels.** 7 of the 10 columns lose their label, because the shared table drops any header that isn't plain text (`audit-screenshots/05-students-phone-missing-labels-375.png`)                                                                                                                        | `components/ui/Table.jsx` L42 (`typeof c.header === 'string'`); `pages/Students.jsx` L158–203 (`<SortHeader>` headers)                                       | Add a `label` field to columns and use it for `data-label`                                                                |
| U7  | Medium   | **The Expense Vouchers table hides its Status column at 1280 px.** "Awaiting approval" and "Approved" are cut off at the right, behind a sideways scroll with no visual hint (`audit-screenshots/09-expenses-status-column-clipped-1280.png`)                                                                                                                                             | `pages/Expenses.jsx` L326–380 (11 columns) inside `components/ui/Table.jsx` L17 (`overflow-x-auto`)                                                          | Put Status and actions first or make them sticky; merge Paid, Adjustment and Balance into one column; add a scroll shadow |
| U8  | Medium   | **Raw dates "2026-11-10" in money tables**, but "02 Dec 2026" everywhere else. The helper already exists (`lib/dates.js` L23 `dateText`)                                                                                                                                                                                                                                                  | `pages/Approvals.jsx` L193, `BankCash.jsx` L226, `ExpenseVoucher.jsx` L193, `Expenses.jsx` L339 and L571, `PettyCash.jsx` L189, `StudentFeeDetails.jsx` L375 | `render: (r) => dateText(r.date)`                                                                                         |
| U9  | Low      | Unknown links and links to pages the role can't use go **silently to the Dashboard**, with no "Page not found" or "You don't have access" message. A Cashier opening an Admin link from WhatsApp just lands on the Dashboard                                                                                                                                                              | `App.jsx` L466 (`<Navigate to="/" replace />`), and the role-gated routes at L356–464                                                                        | A small "Not found / No access" page with a Home button                                                                   |
| U10 | Low      | While the API is unreachable, users see **"Getting things ready… We'll keep trying" forever, with no button**: no Sign out, no Retry, no help contact (checked at 5, 15 and 40 seconds). If blocker **B1** (CORS) isn't fixed, this is very likely what every user will see. There is also no offline indicator anywhere (no `navigator.onLine` listener), which matters at a fee counter | `App.jsx` L206–244 (StartScreen)                                                                                                                             | After about 30 s, show "Can't reach the server", with Retry, Sign out and a support contact. Add a global offline banner  |

---

## 4. Findings by Area

### 4.1 Accessibility (keyboard and screen reader)

| ID  | Severity | Finding                                                                                                                                                                                                                                                                                                                                                     | Where                                                                                                 | Fix                                                                                                                                                            |
| --- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U11 | Medium   | **Dialogs don't trap focus and don't return it.** In "Add user", 6 Tab presses moved focus _behind_ the open dialog onto page controls. After Escape, focus fell to `<body>` instead of the "Add user" button. All **50 dialogs in 28 files** use this component, including money confirmations, so a keyboard user can press buttons behind a confirmation | `components/ui/Dialog.jsx` L14–20 (focuses the panel, but no trap, no restore, no background `inert`) | Keep focus inside while open, restore it to the opener on close, and set `inert` on the app root. Or use a tested primitive such as Radix Dialog or React Aria |
| U12 | Medium   | **The browser tab always says "Aksoftect ERP".** No code sets `document.title`, so tabs, history and screen readers can't tell pages apart, and route changes are not announced                                                                                                                                                                             | No `document.title` anywhere in `apps/web/src`                                                        | Set the title per route ("Collect Fee · TVSM"), and move focus to the page `h1` on navigation                                                                  |
| U13 | Low      | No "Skip to content" link. On phones there are two `h1`s (school name and page title)                                                                                                                                                                                                                                                                       | `layout/AppShell.jsx` L285 (school name `h1`), L344 (`<main>`)                                        | Add a skip link to `<main>`; make the school name a `p` or `div`                                                                                               |
| U14 | Low      | Table header cells with no text (the select column, the actions column)                                                                                                                                                                                                                                                                                     | Students select column (`pages/Students.jsx` L140); Users actions column                              | Add `<span class="sr-only">Actions</span>`                                                                                                                     |

**Already right:**

- The login form has real labels.
- Status regions use `role="status"` and `aria-live`.
- Icons have `aria-label`s ("Open menu", "Sort by Class", "Select all students on this page").
- Images have alt text.
- Escape closes dialogs.
- The Login page always uses light mode, a deliberate and consistent choice.

### 4.2 Phone and touch (375 px)

| ID  | Severity | Finding                                                                                                                                                                                                                                   | Where                                                                                                           | Fix                                                                                                                                |
| --- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| U15 | Medium   | **Collect Fee header overlaps on phones:** "Collect & Pay" runs into "Receipt No. 2026-27/S-2077" (`audit-screenshots/06-collect-fee-phone-overlap-375.png`). The fee schedule table is cut off at the right with no hint that it scrolls | `pages/CollectFee.jsx` L959–963 (`min-w-0 flex-1` plus `whitespace-nowrap` lets the title spill over), L858–859 | Drop `whitespace-nowrap` or let the block wrap (`basis-full sm:basis-auto`); add a scroll shadow, or hide "Payment date" on phones |
| U16 | Medium   | **Tap targets are too small.** On Students (phone), **133 of 146** interactive elements are under 24 × 24 px (WCAG 2.2 minimum), including the Fees, Collect and Edit text links on every card. On Receipts: 47 of 59                     | `pages/Students.jsx` row actions and checkboxes; `components/ui/Table.jsx`                                      | On phones, give row actions `min-h-11 px-3` (44 px) and use bigger checkboxes                                                      |
| U17 | Low      | **Tiny text on the busiest screen.** On a phone, 22 of 131 text elements in Collect Fee are 10–11 px, including **error messages** (`text-[10px] text-danger`)                                                                            | `pages/CollectFee.jsx` L768, L968, L974, L1058, among others                                                    | Minimum 12 px, and 14 px for errors                                                                                                |
| U18 | Low      | **Receipts on phones:** four large stat cards (about 450 px) come before the filters and the list; 23 receipts make an 8,000 px page                                                                                                      | `pages/Receipts.jsx` L203–214                                                                                   | Put the stat cards in a 2×2 grid on phones, or collapse them into one summary line                                                 |

**Already right:**

- No page scrolls sideways at 375 px.
- The drawer menu works (`audit-screenshots/14-mobile-menu-375.png`).
- Filters stack vertically.
- Tables become label/value cards.
- The Receipts cards read well (`audit-screenshots/13-receipts-phone-375.png`).

### 4.3 Visual design and consistency

**Strong:**

- One design system: CSS-variable tokens (`styles/tokens.css`) mapped into Tailwind (`tailwind.config.js`).
- Consistent 16 px card radius and shadows.
- Inter font.
- Clear page headers with breadcrumbs.
- Indian digit grouping, and `tabular-nums` so columns of money line up.
- The Collect Fee desktop layout is a good piece of work: the schedule on the left, payment on the right, the receipt number shown before saving, and "Dues after payment" (`audit-screenshots/07-collect-fee-1280.png`).
- Dark mode is complete and calm (`audit-screenshots/08-collect-fee-dark-1280.png`).

**To polish:**

- the raw ISO dates (U8);
- the 10–11 px text (U17);
- "Coming soon" modules in the menu (W11 in `AUDIT_REPORT.md`);
- the empty states could offer the next step. For example, Students → buttons for "Add student" and "Import from Excel" (`pages/Students.jsx` L307–311).

### 4.4 States: loading, empty, error, offline

| State                  | Result                                                                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server error on a list | ✅ Clear message plus **Try again**; filters stay usable (`audit-screenshots/12-error-state-good.png`)                                                        |
| Empty list             | ✅ Friendly message (could add action buttons)                                                                                                                |
| Slow start             | ✅ After 15 s: "This is taking longer than usual… We'll keep trying"                                                                                          |
| API down for good      | ⚠️ That message forever, with no button (U10)                                                                                                                 |
| Disabled queries       | ⚠️ Endless "Loading…" (U5)                                                                                                                                    |
| Offline                | ⚠️ No indicator. Each request shows its own error. Money forms are protected by idempotency keys, so a retry can't double-charge (see `AUDIT_REPORT.md` §9.5) |

---

## 5. Improvement Roadmap (UI)

**Step 1: before launch (1 to 2 days)**

1. **U1:** responsive amount tiles. Check at 768, 1280, 1366 and 1536 px with large numbers.
2. **U3:** change the three colour tokens, then re-run axe until there are zero contrast violations.
3. **U2 / B8:** "Create or copy fee structure" plus a year picker.
4. **U4:** neutral start screen, PWA name and support contact.
5. **U5:** fix the two endless loading states.

**Step 2: first week after launch (2 to 3 days)** 6. **U11:** focus trap and focus return in `Dialog.jsx` (one component fixes all 50 dialogs). 7. **U6, U15, U16:** labelled phone cards, the Collect Fee header, 44 px row actions. 8. **U7, U8:** Expense table priority columns, one date format. 9. **U10:** "Can't reach the server" screen with Retry and Sign out; offline banner.

**Step 3: polish (ongoing)** 10. **U12, U13, U14:** page titles, skip link, header text. 11. **U17, U18:** minimum font sizes; a compact Receipts summary on phones. 12. **Guard against regressions:** add Playwright visual snapshots at 375, 768 and 1366 px, and `@axe-core/playwright` to CI, so these problems can't quietly return. The harness used for this audit is a ready template.

---

## 6. Severity Index (UI)

| Severity   | Items                                      |
| ---------- | ------------------------------------------ |
| **High**   | U1, U2 (= B8), U3, U4                      |
| **Medium** | U5 (= W15), U6, U7, U8, U11, U12, U15, U16 |
| **Low**    | U9, U10, U13, U14, U17, U18                |

## 7. Screenshot Index (`audit-screenshots/`)

| File                                         | Shows                                                     |
| -------------------------------------------- | --------------------------------------------------------- |
| `01-login-1280.png`                          | Login (good layout; developer contact visible)            |
| `02-admin-dashboard-1280.png`                | Admin Dashboard, desktop                                  |
| `03-dashboard-amounts-clipped-1366.png`      | **U1** at 1366 px with realistic totals                   |
| `04-dashboard-amounts-clipped-768.png`       | **U1** at tablet width ("₹31,20")                         |
| `05-students-phone-missing-labels-375.png`   | **U6**, unlabeled values on phone cards                   |
| `06-collect-fee-phone-overlap-375.png`       | **U15**, header overlap and clipped schedule              |
| `07-collect-fee-1280.png`                    | Collect Fee desktop (strong), and **U5** "Loading banks…" |
| `08-collect-fee-dark-1280.png`               | Dark mode (complete; button contrast is **U3**)           |
| `09-expenses-status-column-clipped-1280.png` | **U7** and **U8**                                         |
| `10-fee-structure-developer-command.png`     | **U2 / B8**                                               |
| `11-start-screen-tvsm-logo.png`              | **U4** and **U10**                                        |
| `12-error-state-good.png`                    | A good error state                                        |
| `13-receipts-phone-375.png`                  | Phone cards (good), **U18**                               |
| `14-mobile-menu-375.png`                     | Mobile drawer (good)                                      |
| `15-owner-schools-1280.png`                  | Owner panel (clean)                                       |

## 8. Limits

- **Not real devices or a live backend.** Rendering used headless Chromium with stand-in API data. Fonts, the date picker and scrolling feel can differ slightly on real Android and iOS phones. Test on one low-end Android phone before launch.
- **Not every screen.** About 12 of the ~50 screens were rendered (all four dashboards, Students, Receipts, Collect Fee, Expenses, Users, Owner, Fee Structure, Login, and the error, empty and down states). The rest were reviewed from code. Their layouts reuse the same components, so U3, U6, U7, U11 and U16 very likely apply to them too.
- **Automated checks have limits.** axe-core finds about a third to a half of accessibility problems; a short manual screen-reader pass (NVDA or TalkBack) is still worth doing.
