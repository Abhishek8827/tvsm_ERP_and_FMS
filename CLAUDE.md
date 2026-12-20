# Aksoftech ERP: working rules

Read this file first, then the docs it lists. If a request in chat conflicts with a rule here, stop and ask.

Last updated: 2026-12-13

## Product

- Aksoftech ERP: a multi-school SaaS school ERP and finance system (FMS).
- Customer #1: TVSM School, Nepanagar, MP (about 1,500 students, 50+ staff). This is real production data.
- Owner: Abhishek Wani.
- Never change TVSM numbers, receipts or records without owner approval.

## Read before any change

- docs/PRD.md: what the product is
- docs/ROLES.md: who can do what (the permission map)
- docs/WORKFLOWS.md: how each business process works
- docs/REQUIREMENTS.md: what each feature must do
- docs/SECURITY.md: security rules
- docs/DATA_MODEL.md: entities and fields
- docs/TEST_PLAN.md: how work is tested
- docs/DEPLOYMENT.md: environments and new-school setup
- PROGRESS.md: current phase and status
- DECISIONS.md: decisions already made, and why

## Stack (fixed; ask before changing)

- pnpm monorepo. Shared code in packages/shared.
- API (apps/api): Express 5, Mongoose 9, Zod 4, plain JavaScript.
- Web (apps/web): React 19, Vite, TanStack Query, Tailwind 4, plain JSX.
- Tests: vitest. Database tests run in CI (MongoMemoryReplSet).
- Database: MongoDB Atlas.
- Auth: Firebase Authentication. Custom claims {role, tenantId} are verified on the server.
- Hosting: Vercel (web), Railway (API).
- Other services: WhatsApp (wa.me links now, Cloud API later). No Razorpay, no Puppeteer, no TypeScript. No new library or framework change without owner approval.

## Working rules

1. One phase at a time, in the order in PROGRESS.md. Stop after each phase for approval.
2. Plan before code. For any phase, list the files, changes, tests, risks and open questions. Do not edit any file until the owner writes "approved".
3. Ask, don't assume. Never invent a business rule. If the docs don't say, mark it OPEN and ask.
4. Push back on weak ideas. Report bluntly and honestly, including what is not verified.
5. Do not add or remove important code without saying why in the plan.
6. Never merge. Never force-push main. The owner merges.
7. Explain in simple English or Hinglish, with short steps and exact clicks to verify.
8. Add files by explicit path, never `git add .`. Do not commit log files (log.txt, status.txt, files.txt), .env files, backups, repomix output or screenshots.
9. Run every test yourself, one package at a time: `pnpm --filter @erp/shared test`, `pnpm --filter @erp/api test`, `pnpm --filter @erp/web test`. Report exact counts, failures and skips. Never delete or weaken a test to make it pass.
10. After every edit, re-read the file and confirm the new text is there. Money and security logic need real store or database tests; mocks are not proof.
11. Migrations: script with a dry run first, then a backup, then --apply. Never run against TVSM production without the owner's go-ahead.

## Engineering rules

- Money is integer paise, calculated on the server only.
- Dates are stored in UTC and shown in IST.
- Financial year: April to March (accounts, receipt numbers, reports).
- School session: June to March (classes, students, fee structures).
- Receipt numbers: per school, per financial year, gap-free, from an atomic counter inside a transaction. Restart at 1 each financial year.
- Every payment and certificate request takes an Idempotency-Key. The same key with a different body is refused (409), never replayed.
- Receipts and issued certificates are immutable. Corrections are recorded reversals.
- The audit log is append-only. It records what and when, never values. Never log passwords, Aadhaar, PAN, bank account or IFSC values.
- Permissions are enforced on the server through the permission map (docs/ROLES.md), never only in the UI.
- Every query is scoped by tenantId. The tenant comes from the verified token, never from the request body.
- No school-specific rules in code. Settings come from the school profile.
- No fake data, dead buttons, or mock responses in production code.
- Every screen has loading, empty, error, and success states.
- Lists are paginated and indexed.
- Show dates through the date helpers, never as raw ISO text. No silent catches on money, security or audit paths.
- Teacher queries are scoped in the database; an out-of-scope record returns 404. Principal is refused on every write route. Unknown role is refused.
- Secrets live only in environment variables.

## Definition of Done (every change)

- Tests pass: shared, web, API unit tests, and database tests in CI.
- Permission tests updated for every route touched (see docs/TEST_PLAN.md).
- Lint, format check, and build pass.
- Docs updated where behaviour changed. PROGRESS.md updated.
- Manual test steps written for the owner.

## Commits and pull requests

- Commit author: Abhishek Wani.
- Commit trailers:
  - Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
  - Claude-Session: <session URL>
- PR body ends with: "🤖 Generated with [Claude Code](https://claude.com/claude-code)" and the session URL.
- Use `git --no-pager` and redirect long output to a file.
- If `gh pr create` is blocked, open the PR through the GitHub REST API.
- Branch names: `feat/...`, `fix/...`, `docs/...`, `chore/...`.

## Report at the end of every phase

1. Files changed, and why (explain each important code line added or removed).
2. Test counts per package, failures, skips.
3. What really works.
4. What is partly done, not done, or not verified.
5. Owner click check (at most 5 steps).
6. Open questions.

Then stop and wait.

## Session start checklist

1. Read CLAUDE.md, PROGRESS.md, DECISIONS.md, docs/*.md, CODE_GUIDE.md, AUDIT_REPORT.md, UI_AUDIT_REPORT.md. If one is missing, stop and tell the owner; never invent its content.
2. Run `git status` and `git log --oneline -5`.
3. Say what is done, what is not verified, and what is next. Then wait.

# CLAUDE.md

Behavioral guidelines to reduce common LLM coding mistakes. Merge with project-specific instructions as needed.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:

- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:

- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:

- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:

- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:

```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

---

**These guidelines are working if:** fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, and clarifying questions come before implementation rather than after mistakes.
