# Security

Money, student data, and legal documents are in the system. Security is not optional.
Last updated: 2026-12-13

## 1. Authentication

- Firebase Authentication. The server verifies the token and reads custom claims {role, tenantId}.
- The tenant comes from the verified token only. Never trust a tenant ID sent in the body or URL.
- Owner and school logins are separate accounts. Never merge them.
- Passwords: minimum per role (ROLES.md section 5). Hashed by Firebase. Never logged, audited, or returned.
- Token revocation on password reset, role change, or deactivation.

## 2. Authorisation

- Permission map on the server (ROLES.md section 4). Every route declares its permission.
- Teacher scope applied in the database query.
- Principal: no write routes.
- Unknown role: refused.
- UI hiding is not security.

## 3. Data protection

- Aadhaar, bank account, PAN: encrypted at rest (field encryption). Key in FIELD_ENCRYPTION_KEY only.
- Masked values for Principal. Full values for Admin only.
- Key backup: store the key outside the code and outside chat (password manager, sealed envelope). If the key is lost, the encrypted data is lost.
- Before running `data:encrypt` in production: set the key in Railway, take a backup, check the backup restores.
- Responses never include stack traces or internal details.
- Request body size limit (100 KB default). Import routes have their own tested limit (see K-04).

## 4. Input and injection

- Validate every input with Zod.
- Use Mongoose queries with typed values. Never build queries from raw strings.
- Escape output in printed HTML and PDFs.
- Uploaded photos: check type and size, store outside the code.

## 5. Dangerous actions

- Hard reset (erases school data): Owner only, off in production by default. Since P0 no school role can run it (the server answers 403 `OWNER_ONLY`). The Owner runs it for one school from Owner > Schools > Erase data (P6). Locks: switched on in the server settings, reset key, security answer, the Owner's own password, the exact phrase, and a backup of that school made in the last 15 minutes by its Admin. Written to the Owner audit before the erase.
- Receipt cancellation: direct, same IST day only, for Admin, Cashier and Accountant (ROLES.md). Every cancel is audited with who, when and the reason, and the Admin dashboard shows the day's cancellations. There is no approval, so this is the control.
- One email, one account: an Owner and a school login never share a sign-in account. The "Separate login" repair was **removed on 2026-12-20** (owner decision): it let an email be swapped on a person who already has history. Never change the Owner's account from a school action; a school action on a shared account is refused.
- Bulk student delete: Admin only, audited before the delete.
- Session close and promotion: Admin retypes own password. No settings PIN.
- Accepted risk (audit B7): one person (Admin or Accountant) can enter and pay an expense with no second approval. The owner accepts this; the audit log is the only check.
- Encrypted backups use a passphrase the owner keeps outside the system.
- Owner MFA: later.

## 6. Rate limits

- Per signed-in user: 600 requests a minute (owner decision, P6). It runs after sign-in, so a made-up token cannot choose a bucket.
- Per IP: 3000 a minute, only as a flood guard, so a school behind one IP is not locked out. Sign-in has its own strict limit (30 a minute per IP).
- Strict limits on sign-in, password reset, and money routes.

## 7. Audit and logs

- Audit log is append-only. It records who, what and when, never values.
- Owner sees what and when for school users, never the values inside.
- Application logs must not contain tokens, passwords, Aadhaar, or bank numbers.

## 8. Known weak points (from the code review, 2026-12-12)

1. Password minimum falls back to Admin's length for unknown roles. FIXED (P0): explicit list, fails on unknown (tested).
2. School creation: if the database fails halfway, the sign-in account is removed, but the school record may stay. FIXED (P6): the school and its profile made by that request are removed too (real DB test).
3. User edit: the sign-in email changes before the database record. FIXED: the email can never be edited after creation (an email in an edit is refused), so the two cannot differ. Roles and on/off are saved in the database first and are re-read from it on every request.
4. The list of protected URL prefixes in the app was typed by hand and incomplete. FIXED (P6): the list is gone. When sign-in is not set up, every /api path answers 503 (tested with routes the old list missed).
5. Hard reset: school roles are refused since P0. FIXED (P6): the Owner's screen and route are built and tested; off by default.
6. Rate limit per IP. FIXED (P6): per signed-in user, see section 6.

## 9. Before selling (pre-sale checklist)

- [ ] All routes have a permission and a test for each role (TEST_PLAN.md).
- [ ] Teacher scope tested with a student outside the class (must return 404).
- [ ] Principal write attempts refused on every write route.
- [ ] Known weak points in section 8 fixed or accepted in writing.
- [x] Hard reset: Owner's screen built (school roles already refused). Still to do: test in staging.
- [ ] `FIELD_ENCRYPTION_KEY` set, key backed up outside the system, restore tested.
- [ ] Daily backup on, restore tested on a copy.
- [ ] No secrets in the repo (run a secret scan).
- [ ] Dependency audit clean in CI.
- [ ] Browser sign-in tested on the live Vercel and Railway URLs.
- [ ] No school login shares a sign-in account with an Owner (Owner > Owners > Delete is refused while one does).
- [ ] Expired licence tested: school read-only.
