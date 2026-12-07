#!/usr/bin/env bash
# Stops the local test copy of Supabase started by start.sh.
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
S=$ROOT/.local-stack
for p in proxy postgrest auth; do [ -f "$S/$p.pid" ] && kill "$(cat "$S/$p.pid")" 2>/dev/null; rm -f "$S/$p.pid"; done
PG=$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)
if [ -d "$S/pg/data" ]; then
  if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$PG/pg_ctl" -D "$S/pg/data" -m fast stop; else "$PG/pg_ctl" -D "$S/pg/data" -m fast stop; fi
fi
