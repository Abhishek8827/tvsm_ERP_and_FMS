# Aksoftect ERP: working rules

Read this file first, then the docs it lists. If a request in chat conflicts with a rule here, stop and ask.

Last updated: 2026-12-12

## Product

- Aksoftect ERP: a multi-school SaaS school ERP and finance system (FMS).
- Customer #1: TVSM School, Nepanagar, MP (about 1,500 students, 50+ staff). This is real production data.
- Never change TVSM numbers (receipt, TC, admission numbers) without written approval from the owner.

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
- Other services: WhatsApp (receipt sharing), Puppeteer (PDFs). Razorpay: purpose still open (see PRD).

## Working rules

1. One phase at a time, in the order in PROGRESS.md. Stop after each phase for approval.
2. Plan before code. For any change, list the files, data changes, routes, permissions, tests, and risks. Wait for approval.
3. Ask, don't assume. Never invent a business rule. If the docs don't say, mark it OPEN and ask.
4. Push back on weak ideas. Report bluntly and honestly, including what is not verified.
5. Do not add or remove important code without saying why in the plan.
6. Do not merge pull requests. Push the branch, open the PR, and let the owner merge. Only merge when he says "merge it for me".
7. Explain in simple English or Hinglish, with short steps and exact clicks to verify.
8. Do not commit log files, .env files, backups, or repomix output.

## Engineering rules

- Money is integer paise, calculated on the server only.
- Dates are stored in UTC and shown in IST.
- Financial year: April to March (accounts, receipt numbers, reports).
- School session: June to March (classes, students, fee structures).
- Receipt numbers: per school, per financial year, gap-free, from an atomic counter inside a transaction. Restart at 1 each financial year.
- Every payment and certificate write requires an Idempotency-Key header.
- Receipts and issued certificates are immutable. Corrections are recorded reversals.
- The audit log is append-only. Record who, what, when, and old and new values. Never record secrets.
- Permissions are enforced on the server through the permission map (docs/ROLES.md), never only in the UI.
- Every query is scoped by tenantId. The tenant comes from the verified token, never from the request body.
- No school-specific rules in code. Settings come from the school profile.
- No fake data, dead buttons, or mock responses in production code.
- Every screen has loading, empty, error, and success states.
- Lists are paginated and indexed.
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
- If `gh pr create` is blocked, open the PR through the GitHub REST API.
- Branch names: `feat/...`, `fix/...`, `docs/...`, `chore/...`.

## Session start checklist

1. Read PROGRESS.md and state the current phase.
2. Run `git status` and `git log --oneline -5`.
3. Say what is done, what is not verified, and what is next. Then wait.
