#!/usr/bin/env bash
# Fills the local test copy with test logins and the handover's worked examples (section 14). Local only.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
S=$ROOT/.local-stack
. "$S/keys.env"
PASSWORD=${1:-local-test-password}
psql() { command psql -h localhost -p 54322 -U postgres -q -v ON_ERROR_STOP=1 "$@"; }

for role in owner accounts entry viewer; do
  id=$(curl -s -X POST http://localhost:54321/auth/v1/admin/users -H "Authorization: Bearer $SERVICE_KEY" -H "apikey: $SERVICE_KEY" \
    -H 'content-type: application/json' -d "{\"email\":\"$role@local.test\",\"password\":\"$PASSWORD\",\"email_confirm\":true}" \
    | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).id))")
  psql -c "insert into public.user_profiles (user_id, name, role) values ('$id', 'Test $role', '$role')"
done
psql -f "$ROOT/scripts/local-supabase/seed-examples.sql"
echo "Seeded. Sign in as owner@local.test, accounts@local.test, entry@local.test or viewer@local.test."
