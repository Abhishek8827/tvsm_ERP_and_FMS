# Deployment and new-school setup

Last updated: 2026-12-13

## 1. Environments

| Environment | Where                                             | Data                          |
| ----------- | ------------------------------------------------- | ----------------------------- |
| Local       | Your computer                                     | Fake data                     |
| Staging     | Railway (API), Vercel (web), separate database    | Fake data, never real schools |
| Production  | Railway (API), Vercel (web), MongoDB Atlas (live) | Real schools                  |

## 2. Environment variables

Names below are from the code and the `.env.example` files. Check `apps/api/.env.example` and `apps/web/.env.example` for the full list.

API (Railway):

| Name                    | Purpose                             | Notes                              |
| ----------------------- | ----------------------------------- | ---------------------------------- |
| NODE_ENV                | production or development           |                                    |
| MONGODB_URI             | Atlas connection                    | Secret                             |
| CORS_ORIGIN             | Allowed web addresses               | Vercel URL only                    |
| DEFAULT_TENANT_ID       | Default tenant for sign-in fallback | Check it is needed                 |
| FIELD_ENCRYPTION_KEY    | Encrypts Aadhaar, PAN, bank         | Secret. Back up outside the system |
| Firebase admin settings | Verifies tokens and manages logins  | Secret. Check .env.example         |
| Hard reset settings     | Off by default                      | Keep off in production. Owner only |

Web (Vercel): Firebase web settings and API URL. Check `apps/web/.env.example`.

Rules:

- Never put secrets in code, chat, or screenshots.
- Rotate a key if it was ever shared in chat.

## 3. Release steps (production)

1. Merge the approved PR (owner merges).
2. Confirm CI is green on `main`.
3. Take a backup from Admin > Backup. Confirm the file opens.
4. Deploy API (Railway) and web (Vercel).
5. Smoke test: sign in as Admin, open dashboard, open a receipt, open Students.
6. Watch logs for 30 minutes.
7. Note the release in PROGRESS.md and DECISIONS.md if a decision changed.

Rollback: redeploy the previous version. Do not run data scripts backwards. Restore from backup only with the owner's approval.

## 4. Data scripts (run only with a backup and a dry run first)

- `approvals:settle`: not on `main` (it belongs to the open PR #49). Do not run it unless that work is merged.
- `data:encrypt`: encrypts existing fields. Only after `FIELD_ENCRYPTION_KEY` is set and backed up.
- Any migration: dry run, backup, apply, check, log in audit.

## 5. New school setup (product checklist)

Owner:

- [ ] Create school (School ID, name, first Admin).
- [ ] Set plan, student limit, expiry.
- [ ] Give login details by hand (not by chat).

Admin (first day):

- [ ] Sign in. Change the password.
- [ ] School profile and letterhead.
- [ ] Session (June to March) and financial year (April to March).
- [ ] Bank accounts and payment-mode mapping.
- [ ] Classes, sections, streams. Class teacher per section.
- [ ] Fee heads and structure per class.
- [ ] Import students (template). Check counts and totals with the old Excel.
- [ ] Import old dues (carry-forward).
- [ ] Set receipt start number for the financial year.
- [ ] Create staff logins (cashier, accountant, teacher, principal).
- [ ] Test one receipt, one expense, one deposit, one TC on a test student. Delete nothing; reverse or cancel.

Go-live:

- [ ] Run the old Excel and the new system in parallel for one week (decide with the school).
- [ ] Training: Cashier (fees), Accountant (accounts), Admin (setup), Teacher (basic edits).
- [ ] Backup schedule confirmed. Support contact given.

## 6. Support

- Contact shown to schools (temporary): 8827587252, 01abhishekwani@gmail.com. Do not show the GitHub link.
- Who answers school calls: OPEN.
- Hours: OPEN.
- Response targets: OPEN.
