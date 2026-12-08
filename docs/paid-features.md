# Paid features: plan for later

Supabase is on the **free plan** for now (owner's decision, 6 December 2026). Vercel is already on **Pro**.

Facts below are from the handover (vendor pages checked 5 December 2026). Re-check the Supabase pricing page before upgrading.

## What the free plan lacks

- **Database limited to 500 MB**, after which it becomes read-only. A full import of about a million ledger rows
  needs more than that while the rows sit in the import holding area, so the full import is done on Pro (agreed 8 December 2026).

- **No automatic backups.** If data is lost, it cannot be restored.
- **Pauses after a week with no activity.** The system stops answering until the project is restored in the Supabase dashboard.

## When to upgrade

Before any real business data is entered or imported (build step 3 or step 8, whichever comes first). The handover's rule: use Pro at minimum for real data.

## What to switch on at that point

| Item | What it gives | Cost (as listed) |
|---|---|---|
| Supabase Pro | Daily backups kept 7 days; no pausing | $25 a month |
| Point-in-Time Recovery (optional add-on) | Restore to any moment, not only the last daily backup | Separate paid add-on |

## Go-live check (build step 9)

Restore a backup into a test project and check the balances match. This cannot be done on the free plan.
