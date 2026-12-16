#!/bin/sh
# Runs the permission-rule tests against a throwaway local Postgres (no Supabase project needed).
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
BIN="${PGBIN:-/usr/lib/postgresql/16/bin}"
DIR="$(mktemp -d)"; chmod 777 "$DIR"; PORT=54329
run() { if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else sh -c "$*"; fi; }
run "$BIN/initdb -D $DIR/data -A trust -U postgres >/dev/null"
run "$BIN/pg_ctl -D $DIR/data -o '-p $PORT -k $DIR -c listen_addresses=' -l $DIR/log -w start >/dev/null"
trap 'run "$BIN/pg_ctl -D $DIR/data -m immediate stop >/dev/null"; rm -rf "$DIR"' EXIT
export PGOPTIONS="-c client_min_messages=warning"
P="psql -X -q -h $DIR -p $PORT -U postgres -v ON_ERROR_STOP=1"
$P -f "$HERE/emulate_supabase.sql" >/dev/null
$P -f "$HERE/../001_setup.sql" >/dev/null
$P -f "$HERE/../001_setup.sql" >/dev/null      # twice: proves it is safe to re-run
$P -f "$HERE/../003_keep_awake.sql" >/dev/null
$P -f "$HERE/../004_phase3.sql" >/dev/null
$P -f "$HERE/../004_phase3.sql" >/dev/null
$P -f "$HERE/../005_share_links.sql" >/dev/null
$P -f "$HERE/../005_share_links.sql" >/dev/null
$P -f "$HERE/../006_server_access.sql" >/dev/null
$P -f "$HERE/../007_narration.sql" >/dev/null
$P -f "$HERE/../007_narration.sql" >/dev/null
$P -f "$HERE/../008_mp3_narration.sql" >/dev/null
$P -f "$HERE/../008_mp3_narration.sql" >/dev/null
$P -f "$HERE/../009_open_narration.sql" >/dev/null
$P -f "$HERE/../009_open_narration.sql" >/dev/null
$P -f "$HERE/rules_test.sql"
