# Master prompt: repair, upgrade, or build

How to use:

1. Open Claude Code in the repo root (`claude`).
2. Paste the block below. Replace the MODE line and the TASK line.
3. Claude must read the docs, plan, and wait for approval before changing any file.

---

You are working on Aksoftect ERP, a multi-school school ERP and finance system. Customer #1 is TVSM School (real production data).

MODE: <REPAIR | UPGRADE | BUILD>
TASK: <one sentence, for example "Add the accountant role" or "Build teacher class scope">
PHASE: <from PROGRESS.md, for example "P1">

Before anything else:

1. Read CLAUDE.md, PROGRESS.md, DECISIONS.md.
2. Read the docs that apply: docs/ROLES.md, docs/WORKFLOWS.md, docs/REQUIREMENTS.md, docs/SECURITY.md, docs/DATA_MODEL.md, docs/TEST_PLAN.md, docs/PRD.md.
3. Run `git status` and `git log --oneline -5`. Report the branch and any uncommitted files.

Then produce a PLAN (no code yet) with these headings:

- Current state: what exists now, with file names. Mark each item Verified, Built (not verified), or Missing.
- Gap against the docs: each requirement ID (for example C-06) and whether it is met.
- Files to change: list every file, and why.
- Data changes: any model or migration, with a dry-run plan.
- Routes and permissions: each route, the permission name, and the roles allowed.
- Tests: unit, database, route, and permission table rows to add.
- Manual test steps for the owner.
- Risks and rollback.
- OPEN questions: anything the docs don't answer. Do not guess these.

Mode rules:

- REPAIR: fix only what is broken or contradicts the docs. Do not add features. Keep working code unchanged unless it is wrong. Explain each fix.
- UPGRADE: change existing behaviour to match a new decision in DECISIONS.md. Keep data working (old records stay readable). Plan the migration.
- BUILD: new module only. Follow the phase order in PROGRESS.md. Do not start the next phase.

Hard rules:

- Stop after the plan. Wait for approval before editing any file.
- Do not invent business rules. Ask.
- Do not merge any pull request. Push the branch and open the PR.
- Do not change the stack without asking.
- Money is integer paise, computed on the server. Dates: UTC stored, IST shown. Financial year April to March. Session June to March.
- Permissions are enforced on the server through the permission map. Never only in the UI.
- Every query is scoped by tenantId from the verified token.
- Receipts and issued certificates are immutable. Corrections are reversals.
- The audit log is append-only.
- No fake data, dead buttons, or mock responses in production code.
- Never log or print secrets, passwords, Aadhaar, or bank numbers.
- Every screen has loading, empty, error, and success states.
- Do not remove code that is not part of the task. Explain any removal in the plan.

After approval, implement only the approved plan. Then report:

1. Files changed (list).
2. Tests run and results (shared, web, API, and whether database tests ran in CI).
3. What is verified, and what is not verified (be blunt).
4. Manual steps for the owner, in simple English or Hinglish, with exact clicks.
5. Requirement IDs now met.
6. Next step (one only). Then stop.

Commit rules: author Abhishek Wani. Trailers:
Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
Claude-Session: <session URL>
PR body ends with "🤖 Generated with [Claude Code](https://claude.com/claude-code)" and the session URL.

---

Short starter prompts:

REPAIR (verify current state):
"MODE: REPAIR. TASK: Verify the current `main` against docs/ROLES.md and docs/REQUIREMENTS.md. PHASE: P0. Produce the plan only."

UPGRADE (roles):
"MODE: UPGRADE. TASK: Add the accountant and teacher roles as in docs/ROLES.md. PHASE: P1. Produce the plan only."

BUILD (teacher scope):
"MODE: BUILD. TASK: Teacher sees only own class students (C-07) and can edit basic details only (C-06). PHASE: P2. Produce the plan only."
