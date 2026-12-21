#!/bin/sh
# Runs the server migrations and their tests on a throwaway local Postgres (16+), shaped like Supabase by stub.sql.
# On a Mac: brew install postgresql@17.
# Usage: sh supabase/tests/run.sh   (as root it runs Postgres as the postgres user)
set -e
here=$(cd "$(dirname "$0")" && pwd)
# Linux packages (/usr/lib/postgresql/N/bin) or Homebrew's postgresql@N on a Mac (Apple silicon, then Intel).
bin=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | tail -1)
[ -n "$bin" ] || bin=$(ls -d /opt/homebrew/opt/postgresql@*/bin /usr/local/opt/postgresql@*/bin 2>/dev/null | sort -t@ -k2 -n | tail -1)
[ -x "$bin/initdb" ] || { echo "No Postgres found (looked in /usr/lib/postgresql/*/bin and Homebrew's postgresql@*)"; exit 1; }
# A Mac's Postgres won't start without a locale ("postmaster became multithreaded during startup").
[ -n "${LC_ALL:-}" ] || export LC_ALL=C
# The commands below split on spaces, and a socket path must be short: a TMPDIR with a space (the SSD launcher's)
# falls back to /tmp for this throwaway database, which is deleted on exit.
case "${TMPDIR:-}" in *' '*) dir=$(mktemp -d /tmp/budge-pg.XXXXXX) ;; *) dir=$(mktemp -d) ;; esac
as() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/sh -c "$*"; else sh -c "$*"; fi; }
[ "$(id -u)" = 0 ] && chown postgres "$dir"
as "$bin/initdb -D $dir/db -A trust -U postgres -E UTF8 >/dev/null"
as "$bin/pg_ctl -D $dir/db -o '-k $dir -p 54329 -c listen_addresses=' -l $dir/log start -w >/dev/null" || { cat "$dir/log"; exit 1; }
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

# Holding tasks, with real sessions (plan 2026-12-21-ai-work-layer.md). Cleo has a Space of her own and several AIs.
u=00000000-0000-0000-0000-0000000000c1
person="set role authenticated; select set_config('request.jwt.claim.sub', '$u', false), set_config('request.jwt.claims', '{\"sub\": \"$u\"}', false);"
ai() { echo "set role authenticated; select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '{\"sub\": \"$u\", \"client_id\": \"$1\"}', false);"; }
conn() { psql -X -At -c "$person" -c "select public.connect_ai('$1', '$2', 'other')" | tail -1; }
fail() { echo "FAIL: $*"; exit 1; }
# Waits until the session in the background is in its pg_sleep: its transaction is open, with its work done.
sleeping() {
  n=0
  until [ "$(psql -X -At -c "select count(*) from pg_stat_activity where wait_event = 'PgSleep'")" = 1 ]; do
    n=$((n + 1)); [ $n -lt 200 ] || fail "the session in the background never got to its sleep"; sleep 0.05
  done
}
psql -c "insert into auth.users (id) values ('$u')"
psql -c "select set_config('request.jwt.claim.sub', '$u', false); insert into public.spaces (id, name, color, personal) values ('spaceclaims', 'Claims', 't', true); insert into public.folders (id, space_id, title, created_at, touched_at) values ('claimnew001', 'spaceclaims', 'New', 1, 1), ('claimopen01', 'spaceclaims', 'Open', 1, 1), ('claimheld01', 'spaceclaims', 'Held', 1, 1)" >/dev/null
one=$(conn race-one One)
two=$(conn race-two Two)

# Two AIs claim the same task at the same moment: exactly one holds it, and the other is told who's on it. The first
# keeps its transaction open for a second after claiming. On a task with no work row yet, and on an open one.
psql -X -c "$(ai race-two)" -c "select public.ai_claim('claimopen01')" -c "select public.ai_release('claimopen01')" >/dev/null
for task in claimnew001 claimopen01; do
  psql -X -c "$(ai race-one)" -c "begin; select public.ai_claim('$task'); select pg_sleep(1); commit;" >/dev/null &
  sleeping
  out=$(psql -X -v VERBOSITY=verbose -c "$(ai race-two)" -c "select public.ai_claim('$task')" 2>&1) &&
    fail "claim race on $task: the second claim went through too"
  wait
  case "$out" in *"P0001: One is on this"*) ;; *) fail "claim race on $task: the second session got: $out" ;; esac
  held=$(psql -X -At -c "select holder_conn from public.work where folder_id = '$task' and state = 'claimed'")
  [ "$held" = "$one" ] || fail "claim race on $task: held by '$held', want $one"
  n=$(psql -X -At -c "select count(*) from public.activity where folder_id = '$task' and action = 'claim' and actor_conn = '$one'")
  [ "$n" = 1 ] || fail "claim race on $task: $n claims logged for the winner, want 1"
  echo "ok claim race ($task)"
done

# Disconnecting an AI while it works.
# 1) The disconnect commits while the AI's call waits for the connection: the call is refused.
three=$(conn race-three Three)
psql -X -c "$person" -c "begin; select public.disconnect_ai('$three'); select pg_sleep(1); commit;" >/dev/null &
sleeping
out=$(psql -X -v VERBOSITY=verbose -c "$(ai race-three)" -c "select public.ai_claim('claimheld01')" 2>&1) &&
  fail "disconnect race: the call went through"
wait
case "$out" in *"42501: this AI isn't connected"*) ;; *) fail "disconnect race: the call got: $out" ;; esac
echo "ok disconnect race: a call that waited on a disconnect is refused"
# 2) The AI's call is under way when the person disconnects it: the disconnect waits for it, then drops what it claimed.
four=$(conn race-four Four)
psql -X -c "$(ai race-four)" -c "begin; select public.ai_claim('claimheld01'); select pg_sleep(1); commit;" >/dev/null &
sleeping
psql -X -c "$person" -c "select public.disconnect_ai('$four')" >/dev/null
wait
r=$(psql -X -At -c "select w.state || ' ' || (w.holder_conn is null) || ' ' || (c.last_seen_at < c.revoked_at) from public.work w, public.connections c where w.folder_id = 'claimheld01' and c.id = '$four'")
[ "$r" = "open true true" ] || fail "disconnect race: after a disconnect mid-claim the task is '$r', want 'open true true'"
echo "ok disconnect race: a disconnect waits for a call under way, then drops what it claimed"
# 3) While a disconnect is still to commit, other AIs' writes that point at that connection (a ping to it) go ahead.
five=$(conn race-five Five)
psql -X -c "$person" -c "begin; select public.disconnect_ai('$five'); select pg_sleep(1); commit;" >/dev/null &
sleeping
psql -X -c "$(ai race-one)" -c "select public.ai_ping('Are you there?', '$five')" >/dev/null
still=$(psql -X -At -c "select count(*) from pg_stat_activity where wait_event = 'PgSleep'")
wait
[ "$still" = 1 ] || fail "disconnect race: a ping to an AI being disconnected waited for the disconnect to commit"
echo "ok disconnect race: writes that point at an AI being disconnected aren't held up"
# 4) Two disconnects of the same AI at once (from two phones): it's cut off once, and logged once.
six=$(conn race-six Six)
psql -X -c "$person" -c "begin; select public.disconnect_ai('$six'); select pg_sleep(1); commit;" >/dev/null &
sleeping
psql -X -c "$person" -c "select public.disconnect_ai('$six')" >/dev/null
wait
n=$(psql -X -At -c "select count(*) from public.activity where action = 'disconnected' and ref = jsonb_build_object('connection', '$six'::uuid)")
[ "$n" = 1 ] || fail "two disconnects at once: logged $n times, want 1"
echo "ok disconnect race: two disconnects at once cut it off once"
# 5) A disconnect, and a call that frees a due claim of that AI's, at once: Seven's claim on Late is due, and Hand waits
#    on Seven (Cleo handed it to it). Cleo claims Hand, as Seven is disconnected. Both take the tasks they lock in
#    one order (claims that ran out first, then the rest), so neither waits on the other in a circle: Cleo takes Hand
#    over, and the disconnect goes through. A third session holds Late for a moment so the two meet there.
seven=$(conn race-seven Seven)
psql -c "select set_config('request.jwt.claim.sub', '$u', false); insert into public.folders (id, space_id, title, created_at, touched_at) values ('claimhand01', 'spaceclaims', 'Hand', 1, 1), ('claimlate01', 'spaceclaims', 'Late', 1, 1)" >/dev/null
psql -X -c "$(ai race-seven)" -c "select public.ai_claim('claimlate01')" >/dev/null
psql -X -c "$person" -c "select public.ai_hand_off('claimhand01', 'Yours', '$seven')" >/dev/null
psql -c "update public.work set claim_expires_at = now() - interval '1 second' where folder_id = 'claimlate01'" >/dev/null
# Waits until n sessions wait on a lock.
locked() {
  n=0
  until [ "$(psql -X -At -c "select count(*) from pg_stat_activity where wait_event_type = 'Lock'")" = "$1" ]; do
    n=$((n + 1)); [ $n -lt 200 ] || fail "$1 sessions never got to wait on a lock"; sleep 0.05
  done
}
psql -X -c "begin; select 1 from public.work where folder_id = 'claimlate01' for update; select pg_sleep(2); commit;" >/dev/null &
sleeping
psql -X -v VERBOSITY=verbose -c "$person" -c "select public.ai_claim('claimhand01')" >"$dir/claim.out" 2>&1 &
claim=$!
locked 1
psql -X -v VERBOSITY=verbose -c "$person" -c "select public.disconnect_ai('$seven')" >"$dir/disconnect.out" 2>&1 &
cut=$!
locked 2
wait $claim || fail "a claim beside a disconnect: $(cat "$dir/claim.out")"
wait $cut || fail "a disconnect beside a claim: $(cat "$dir/disconnect.out")"
wait
r=$(psql -X -At -c "select string_agg(w.folder_id || ' ' || w.state || ' ' || (w.holder_conn is null), ', ' order by w.folder_id) || ' ' || (c.revoked_at is not null) from public.work w, public.connections c where w.folder_id in ('claimhand01', 'claimlate01') and c.id = '$seven' group by c.revoked_at")
[ "$r" = "claimhand01 claimed true, claimlate01 open true true" ] || fail "a claim beside a disconnect left '$r'"
echo "ok disconnect race: a disconnect and a call that frees its due claim don't deadlock"

# Undoing what an AI logged, as another phone of Cleo's changes it: the undo waits for that change to land, sees it, and
# is refused, so the change isn't lost. The same for an edit of a line, and for a line that's new or brought back.
for change in "update public.blocks set body = 'mine' where folder_id = 'IDEA' and body = 'one'" \
  "insert into public.blocks (space_id, id, folder_id, kind, body, position) values ('spaceclaims', 'undoracenew', 'IDEA', 'text', 'mine', 9000)" \
  "update public.blocks set deleted_at = null where folder_id = 'IDEA' and body = 'dead'"; do
  idea=$(psql -X -At -c "$(ai race-one)" -c "select public.ai_log_task('Undo me', 'spaceclaims', '{one}')->>'folder_id'" | tail -1)
  psql -X -c "$person" -c "insert into public.blocks (space_id, id, folder_id, kind, body, position, deleted_at) values ('spaceclaims', 'dead' || left('$idea', 20), '$idea', 'text', 'dead', 9, now())" >/dev/null
  entry=$(psql -X -At -c "select id from public.activity where folder_id = '$idea' and action = 'log_task'")
  psql -X -c "$person" -c "begin; $(echo "$change" | sed "s/IDEA/$idea/"); select pg_sleep(1); commit;" >/dev/null &
  sleeping
  out=$(psql -X -c "$person" -c "select public.undo_ai($entry)" 2>&1) && { wait; fail "undo race: undone over: $change"; }
  wait
  case "$out" in *"this has changed since"*) ;; *) fail "undo race: got $out for: $change" ;; esac
  n=$(psql -X -At -c "select count(*) from public.folders where id = '$idea' and deleted_at is null")
  [ "$n" = 1 ] || fail "undo race: the idea is gone after: $change"
done
echo "ok undo race: a change landing at the same moment isn't lost"

# Suggestions, with real sessions. Each is One's, about an idea of Cleo's with a line and a time.
suggest() { psql -X -At -c "$(ai race-one)" -c "select public.ai_propose_edit('$1', '$2')->>'proposal_id'" | tail -1; }
status() { psql -X -At -c "select status from public.proposals where id = '$1'"; }
idea() {
  psql -X -c "$person" -c "insert into public.folders (id, space_id, title, created_at, touched_at) values ('$1', 'spaceclaims', 'Old', 1, 1); insert into public.blocks (space_id, id, folder_id, kind, body, position) values ('spaceclaims', '$1b', '$1', 'text', 'old', 1024); insert into public.schedules (space_id, id, folder_id, recur, days, date, start_minute) values ('spaceclaims', '$1s', '$1', 'once', '', '2026-12-30', 540)" >/dev/null
}
# Approving one from two phones at once: it's applied and logged once, and the other phone is told. The same for a phone
# that declines it meanwhile.
for other in approve_proposal decline_proposal; do
  f=race$other
  idea "$f"
  p=$(suggest "$f" '{"kind": "title", "title": "New"}')
  psql -X -c "$person" -c "begin; select public.approve_proposal('$p'); select pg_sleep(1); commit;" >/dev/null &
  sleeping
  out=$(psql -X -v VERBOSITY=verbose -c "$person" -c "select public.$other('$p')" 2>&1) &&
    { wait; fail "approve race: $other went through too: $out"; }
  wait
  case "$out" in *"P0001: this was already approved"*) ;; *) fail "approve race: $other got: $out" ;; esac
  r=$(psql -X -At -c "select f.title || ' ' || p.status || ' ' || (select count(*) from public.activity a where a.ref->>'proposal_id' = '$p' and a.action <> 'propose') from public.folders f, public.proposals p where f.id = '$f' and p.id = '$p'")
  [ "$r" = "New approved 1" ] || fail "approve race: after both, '$r', want 'New approved 1'"
done
echo "ok approve race: two phones at once apply a suggestion once"
# A change of Cleo's landing just as she approves on another phone: the approval waits for it, sees it, and is out of
# date, so nothing of hers is lost.
case=0
while IFS='|' read -r change edit; do
  case=$((case + 1))
  f=raceland00$case
  idea "$f"
  p=$(suggest "$f" "$(echo "$change" | sed "s/IDEA/$f/")")
  psql -X -c "$person" -c "begin; $(echo "$edit" | sed "s/IDEA/$f/g"); select pg_sleep(1); commit;" >/dev/null &
  sleeping
  out=$(psql -X -At -c "$person" -c "select public.approve_proposal('$p')" 2>&1 | tail -1)
  wait
  [ "$out" = stale ] || fail "approve race: got '$out', want 'stale', for: $edit"
  [ "$(status "$p")" = stale ] || fail "approve race: the suggestion is $(status "$p") after: $edit"
  r=$(psql -X -At -c "select (select count(*) from public.blocks b where b.folder_id = f.id and b.body = 'mine' and b.deleted_at is null) + (select count(*) from public.schedules s where s.folder_id = f.id and s.start_minute = 660 and s.deleted_at is null) from public.folders f where f.id = '$f' and f.deleted_at is null")
  [ "$r" = 1 ] || fail "approve race: Cleo's change is gone after: $edit"
done <<'CASES'
{"kind": "block", "block_id": "IDEAb", "body": "new"}|update public.blocks set body = 'mine' where id = 'IDEAb'
{"kind": "remove", "block_id": "IDEAb"}|update public.blocks set body = 'mine' where id = 'IDEAb'
{"kind": "schedule", "schedule_id": "IDEAs", "fields": {"start_minute": 600}}|update public.schedules set start_minute = 660 where id = 'IDEAs'
{"kind": "remove"}|update public.schedules set start_minute = 660 where id = 'IDEAs'
{"kind": "remove"}|update public.blocks set body = 'mine' where id = 'IDEAb'
{"kind": "remove"}|insert into public.blocks (space_id, id, folder_id, kind, body, position) values ('spaceclaims', 'IDEAc', 'IDEA', 'text', 'mine', 2048)
CASES
echo "ok approve race: a change landing at the same moment isn't lost"
# Cleo edits a line while One is suggesting a change to it: her edit waits for the suggestion to be made, then finds it
# out of date.
idea racesuggest
psql -X -c "$(ai race-one)" -c "begin; select public.ai_propose_edit('racesuggest', '{\"kind\": \"block\", \"block_id\": \"racesuggestb\", \"body\": \"new\"}'); select pg_sleep(1); commit;" >/dev/null &
sleeping
psql -X -c "$person" -c "update public.blocks set body = 'mine' where id = 'racesuggestb'" >/dev/null
wait
r=$(psql -X -At -c "select p.status || ' ' || b.body from public.proposals p, public.blocks b where p.folder_id = 'racesuggest' and b.id = 'racesuggestb'")
[ "$r" = "stale mine" ] || fail "suggest race: after an edit during it, '$r', want 'stale mine'"
echo "ok suggest race: an edit during it makes it out of date"
# An edit is never held up by what's being done with a suggestion: Cleo edits a line while another phone declines one
# about it, still to commit.
idea racedecline
p=$(suggest racedecline '{"kind": "block", "block_id": "racedeclineb", "body": "new"}')
psql -X -c "$person" -c "begin; select public.decline_proposal('$p'); select pg_sleep(1); commit;" >/dev/null &
sleeping
psql -X -c "$person" -c "update public.blocks set body = 'mine' where id = 'racedeclineb'" >/dev/null
still=$(psql -X -At -c "select count(*) from pg_stat_activity where wait_event = 'PgSleep'")
wait
[ "$still" = 1 ] || fail "decline race: Cleo's edit waited for the decline to commit"
[ "$(status "$p")" = declined ] || fail "decline race: the suggestion is $(status "$p"), want declined"
echo "ok decline race: an edit isn't held up by it"
# An AI fixes the title it just gave a task, while Cleo is changing it herself: the fix waits for hers, sees it isn't its
# own title any more, and asks.
f=$(psql -X -At -c "$(ai race-one)" -c "select public.ai_log_task('Tyle', 'spaceclaims')->>'folder_id'" | tail -1)
psql -X -c "$person" -c "begin; update public.folders set title = 'mine' where id = '$f'; select pg_sleep(1); commit;" >/dev/null &
sleeping
out=$(psql -X -At -c "$(ai race-one)" -c "select public.ai_propose_edit('$f', '{\"kind\": \"title\", \"title\": \"Tile\"}')" 2>&1 | tail -1)
wait
case "$out" in *proposal_id*) ;; *) fail "own race: One's fix to a title Cleo was changing got: $out" ;; esac
r=$(psql -X -At -c "select title from public.folders where id = '$f'")
[ "$r" = mine ] || fail "own race: the title is '$r', want Cleo's"
echo "ok own race: a person's edit isn't lost to an AI fixing its own"
