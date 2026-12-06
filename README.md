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

## Layout

- `supabase/migrations/`: database changes, applied in order. Never edit one that has been applied; add a new one.
- `app/`: screens. `app/(app)/` holds everything behind sign-in.
- `lib/`: Supabase clients, session and roles, date formatting (business time zone Asia/Karachi).
- `tests/db/`: database tests.
- `docs/paid-features.md`: what to switch on when Supabase moves off the free plan.

## Logins and roles

Roles: Owner, Accounts, Entry, Viewer. A login with no role, or one switched off, can see nothing.
The owner manages logins in Settings, Users and roles. There must always be at least one active owner.
Adding logins and setting passwords from the app needs `SUPABASE_SECRET_KEY` on the server.
