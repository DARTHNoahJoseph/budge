#!/bin/sh
# Runs the server migrations and their tests on a throwaway local Postgres (16+), shaped like Supabase by stub.sql.
# Usage: sh supabase/tests/run.sh   (as root it runs Postgres as the postgres user)
set -e
here=$(cd "$(dirname "$0")" && pwd)
bin=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | tail -1)
dir=$(mktemp -d)
as() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/sh -c "$*"; else sh -c "$*"; fi; }
[ "$(id -u)" = 0 ] && chown postgres "$dir"
as "$bin/initdb -D $dir/db -A trust -U postgres >/dev/null"
as "$bin/pg_ctl -D $dir/db -o '-k $dir -p 54329 -c listen_addresses=' -l $dir/log start -w >/dev/null"
trap 'as "$bin/pg_ctl -D $dir/db stop -m fast >/dev/null"; rm -rf "$dir"' EXIT
psql() { "$bin/psql" -h "$dir" -p 54329 -U postgres -v ON_ERROR_STOP=1 -q "$@"; }
psql -f "$here/stub.sql"
for m in "$here"/../migrations/*.sql; do psql -f "$m"; done
for t in "$here"/*.test.sql; do psql -f "$t"; echo "ok $(basename "$t")"; done

# Overlapping commits: a slow edit that started first and commits last must still reach a phone that pulled in
# between (the reviewer's race, 2026-10-19). Two real sessions.
as_u="set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000020', false);"
q() { psql -X -At -c "$as_u" -c "$1" | tail -1; }
psql -c "select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000020', false); insert into public.spaces (id, name, color) values ('spacerace01', 'Race', 't')" >/dev/null
q "insert into public.folders (id, space_id, title, created_at, touched_at) values ('folderslow1', 'spacerace01', 'slow', 1, 1), ('folderfast1', 'spacerace01', 'fast', 1, 1)" >/dev/null
cur=$(q "select public.pull('0')->>'cursor'")
psql -X -c "$as_u" -c "begin; update public.folders set title = 'slow edited' where id = 'folderslow1'; select pg_sleep(2); commit;" >/dev/null &
sleep 0.7
q "update public.folders set title = 'fast edited' where id = 'folderfast1'" >/dev/null
mid=$(q "select public.pull('$cur')")
cur2=$(printf '%s' "$mid" | sed 's/.*"cursor": "\([0-9]*\)".*/\1/')
wait
late=$(q "select public.pull('$cur2')->'folders'")
case "$mid$late" in *"slow edited"*) echo "ok overlapping commits" ;; *) echo "FAIL: the slow edit was skipped — mid: $mid late: $late"; exit 1 ;; esac
