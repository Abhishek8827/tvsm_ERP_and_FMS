# Aksoftect ERP: School ERP and Financial Management System

Built for schools; TVSM School is customer #1. MERN app in plain JavaScript: `apps/api` (Express + Mongoose), `apps/web` (React + Vite + Tailwind), `packages/shared` (money, financial year, roles). Read `DECISIONS.md` for every confirmed business rule.

## One-time setup

You need Node 22.9 or newer, pnpm (`npm i -g pnpm`), a MongoDB Atlas cluster and a Firebase project.

### 1. MongoDB Atlas

1. Atlas > Database > Connect > Drivers > copy the connection string.
2. Atlas > Network Access > add your current IP address.
3. Put the string in `apps/api/.env` as `MONGODB_URI` (copy `apps/api/.env.example` to `apps/api/.env`).

### 2. Firebase (free Spark plan is enough)

1. console.firebase.google.com > Add project.
2. Build > Authentication > Get started > Sign-in method > enable **Email/Password**.
3. Project settings (gear) > General > Your apps > add a **Web app** > copy the config values into `apps/web/.env.local` (copy `apps/web/.env.example` first; the file does not exist until you create it).
4. Project settings > Service accounts > **Generate new private key**. Keep the downloaded JSON file OUT of the repo.
5. Convert it to base64 and put the result in `apps/api/.env` as `FIREBASE_ADMIN_SA_JSON_B64`, and set `FIREBASE_PROJECT_ID`:
   - Windows PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\path\key.json"))`
   - Mac/Linux: `base64 -w0 key.json`

### 3. Create the logins

Every person signs in with **School ID + email + password**. The School ID is the school's affiliation number (TVSM: 572078). The platform Owner uses the reserved School ID `00001`.
One email is one login in the whole system, so every person needs their own email (an Owner email cannot also be a school Admin).

```bash
pnpm install                          # run again after every git pull
# Owner (you, the platform owner): fill OWNER_NAME / OWNER_EMAIL / OWNER_PASSWORD in apps/api/.env, then
pnpm --filter @erp/api owner:seed
# First school's Admin, Principal and Cashiers: fill the SEED_* values in apps/api/.env, then
pnpm --filter @erp/api users:seed
```

New schools and their people are added later from the Owner panel (Owner login > Schools > Users), with no terminal needed.

## Run

```bash
pnpm dev          # API on http://localhost:4000, web on http://localhost:5173
```

Open http://localhost:5173 and sign in with School ID, email and password. After 10 minutes without activity you are signed out automatically.

## Checks

```bash
pnpm lint && pnpm format:check && pnpm test && pnpm build
```

Never commit `.env` files or the Firebase JSON key. Never paste secrets in chat.
