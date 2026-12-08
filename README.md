# Retro Fuels

Fuel trading ledgers (loads, payments, customer and vendor ledgers, bank and cash), replacing the Excel files.
The full specification is the handover document kept by the owner. Build steps follow its section 17.

## Stack

- Next.js (App Router, TypeScript), deployed on Vercel from this repository.
- Supabase: Postgres, Auth (email and password, no public sign-up), Row Level Security on every table.

## Run locally

```bash
npm install
```

```bash
cp .env.example .env.local
```

Fill in `.env.local`, then:

```bash
npm run dev
```

## Tests

Database tests start a throwaway Postgres (needs Postgres server binaries installed), load `supabase/migrations`, and check the rules.

```bash
npm test
```

## Testing the screens without touching the live system

`scripts/local-supabase/start.sh` runs a private copy of Supabase on this machine (Postgres with every migration,
Supabase Auth and PostgREST, at most 1,000 rows per request as on Supabase) at http://localhost:54321.
`scripts/local-supabase/seed.sh <password>` adds test logins (owner@local.test and so on) and the handover's worked
examples. Build and start the app with the settings in `.local-stack/app.env`. Stop it with `scripts/local-supabase/stop.sh`.

## Layout

- `supabase/migrations/`: database changes, applied in order. Never edit one that has been applied; add a new one.
- `app/`: screens. `app/(app)/` holds everything behind sign-in.
- `lib/`: Supabase clients, session and roles, date formatting (business time zone Asia/Karachi).
- `tests/db/`: database tests. `tests/money.test.ts`: the live totals' arithmetic.
- `lib/reports.ts`: every report; the screen, the Excel export and the printed PDF share it.
- `scripts/local-supabase/`: the private test copy of Supabase.
- `docs/paid-features.md`: what to switch on when Supabase moves off the free plan.
- `lib/import/`: the Excel importer (Settings, Import from Excel). The browser reads the .xlsx file itself
  (`xlsx.ts`, without loading the whole file), classifies each row and recalculates every balance from what was typed
  (`sheets.ts`, because Excel saved its totals as display text), then saves rows to a holding area in batches of 1,000
  (`stage.ts`). Reading the same files again carries on where it stopped. Nothing reaches the books at this stage.

## Logins and roles

Roles: Owner, Accounts, Entry, Viewer. A login with no role, or one switched off, can see nothing.
The owner manages logins in Settings, Users and roles. There must always be at least one active owner.
Adding logins and setting passwords from the app needs `SUPABASE_SECRET_KEY` on the server.
