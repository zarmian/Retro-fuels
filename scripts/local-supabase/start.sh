#!/usr/bin/env bash
# A private copy of Supabase for testing: a fresh Postgres with every migration, Supabase Auth (logins),
# PostgREST (data access, at most 1,000 rows per request as on Supabase) and a front door at http://localhost:54321.
# Nothing here touches the live system. Stop it with scripts/local-supabase/stop.sh.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
S=$ROOT/.local-stack
PG=$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)
DB=54322; AUTH=54329; REST=54330; API=54321
SECRET=local-test-only-secret-not-used-anywhere-else
AUTH_VERSION=v2.177.0; PGRST_VERSION=v12.2.3
mkdir -p "$S/bin" "$S/logs"
as_pg() { if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi; }

# Programs, downloaded once.
if [ ! -x "$S/bin/postgrest" ]; then
  curl -sSL "https://github.com/PostgREST/postgrest/releases/download/$PGRST_VERSION/postgrest-$PGRST_VERSION-linux-static-x64.tar.xz" | tar -xJ -C "$S/bin"
fi
if [ ! -x "$S/bin/auth/auth" ]; then
  mkdir -p "$S/bin/auth"
  curl -sSL "https://github.com/supabase/auth/releases/download/$AUTH_VERSION/auth-$AUTH_VERSION-x86.tar.gz" | tar -xz -C "$S/bin/auth"
fi

"$ROOT/scripts/local-supabase/stop.sh" >/dev/null 2>&1 || true

# A fresh database.
rm -rf "$S/pg"; mkdir -p "$S/pg"; [ "$(id -u)" = 0 ] && chown postgres "$S/pg"
as_pg "$PG/initdb" -D "$S/pg/data" -U postgres --auth=trust -E UTF8 >/dev/null
as_pg "$PG/pg_ctl" -D "$S/pg/data" -l "$S/pg/log" -o "-p $DB -k $S/pg -c listen_addresses=localhost" -w start >/dev/null
psql() { command psql -h localhost -p $DB -U postgres -q -v ON_ERROR_STOP=1 "$@"; }
psql <<SQL
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role authenticator login noinherit password 'local';
grant anon, authenticated, service_role to authenticator;
create role supabase_auth_admin login createrole noinherit password 'local';
create schema auth authorization supabase_auth_admin;
grant usage on schema auth to anon, authenticated, service_role;
alter role supabase_auth_admin set search_path = auth;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
SQL

# Logins (Supabase Auth): sets up the auth schema, then waits until it answers.
(cd "$S/bin/auth" && env GOTRUE_API_HOST=127.0.0.1 PORT=$AUTH API_EXTERNAL_URL=http://localhost:$API/auth/v1 \
  GOTRUE_DB_DRIVER=postgres DATABASE_URL="postgres://supabase_auth_admin:local@localhost:$DB/postgres?sslmode=disable" \
  GOTRUE_DB_NAMESPACE=auth GOTRUE_SITE_URL=http://localhost:3100 GOTRUE_JWT_SECRET=$SECRET GOTRUE_JWT_EXP=3600 \
  GOTRUE_JWT_AUD=authenticated GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated GOTRUE_JWT_ADMIN_ROLES=service_role \
  GOTRUE_DISABLE_SIGNUP=true GOTRUE_EXTERNAL_EMAIL_ENABLED=true GOTRUE_MAILER_AUTOCONFIRM=true \
  nohup ./auth > "$S/logs/auth.log" 2>&1 & echo $! > "$S/auth.pid")
for i in $(seq 1 60); do curl -s -o /dev/null "http://127.0.0.1:$AUTH/health" && break; sleep 0.5; done

# Retro Fuels' own migrations, in order.
for f in "$ROOT"/supabase/migrations/*.sql; do psql -f "$f" >/dev/null; done

# Data access (PostgREST) and the front door.
env PGRST_DB_URI="postgres://authenticator:local@localhost:$DB/postgres" PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon \
  PGRST_JWT_SECRET=$SECRET PGRST_SERVER_PORT=$REST PGRST_DB_MAX_ROWS=1000 \
  nohup "$S/bin/postgrest" > "$S/logs/postgrest.log" 2>&1 & echo $! > "$S/postgrest.pid"
nohup node "$ROOT/scripts/local-supabase/proxy.mjs" $API $AUTH $REST > "$S/logs/proxy.log" 2>&1 & echo $! > "$S/proxy.pid"
for i in $(seq 1 60); do curl -s -o /dev/null "http://127.0.0.1:$REST/" && break; sleep 0.5; done

node "$ROOT/scripts/local-supabase/keys.mjs" $SECRET > "$S/keys.env"
. "$S/keys.env"
cat > "$S/app.env" <<ENV
NEXT_PUBLIC_SUPABASE_URL=http://localhost:$API
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$ANON_KEY
SUPABASE_SECRET_KEY=$SERVICE_KEY
ENV
echo "Local Supabase is up at http://localhost:$API (database on port $DB). App settings: $S/app.env"
