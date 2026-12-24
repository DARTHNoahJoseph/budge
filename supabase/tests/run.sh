#!/bin/sh
# Runs the server migrations and their tests on a throwaway local Postgres (16+), shaped like Supabase by stub.sql.
# On a Mac: brew install postgresql@17. The last part runs the app's own store and sync engine against it, with
# node and the project's TypeScript (phones.test.ts).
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
  r=$(psql -X -At -c "select (select count(*) from public.blocks b where b.folder_id = f.id and b.body = 'mine' and b.deleted_at is null) + (select count(*) from public.schedules s where s.folder_id = f.id and s.start_minute = 660 and s.deleted_at is null) + (select count(*) from public.occurrences o where o.folder_id = f.id and o.deleted_at is null) from public.folders f where f.id = '$f' and f.deleted_at is null")
  [ "$r" = 1 ] || fail "approve race: Cleo's change is gone after: $edit"
done <<'CASES'
{"kind": "block", "block_id": "IDEAb", "body": "new"}|update public.blocks set body = 'mine' where id = 'IDEAb'
{"kind": "remove", "block_id": "IDEAb"}|update public.blocks set body = 'mine' where id = 'IDEAb'
{"kind": "schedule", "schedule_id": "IDEAs", "fields": {"start_minute": 600}}|update public.schedules set start_minute = 660 where id = 'IDEAs'
{"kind": "remove"}|update public.schedules set start_minute = 660 where id = 'IDEAs'
{"kind": "remove"}|update public.blocks set body = 'mine' where id = 'IDEAb'
{"kind": "remove"}|insert into public.occurrences (space_id, id, folder_id, date, start_minute, duration_minutes, origin, status) values ('spaceclaims', 'IDEAo', 'IDEA', '2026-12-30', 540, 30, 'user', 'done')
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
# A suggestion that's just ending on another phone isn't made: Cleo is declining it, or disconnecting its AI, when she
# approves it here. The approval waits for the other to commit, and says how it ended.
for other in declining disconnecting; do
  f=raceend$other
  idea "$f"
  if [ $other = declining ]; then
    p=$(suggest "$f" '{"kind": "title", "title": "New"}')
    act="select public.decline_proposal('$p')"; want="this was already declined"; end=declined
  else
    late=$(conn race-late Late)
    p=$(psql -X -At -c "$(ai race-late)" -c "select public.ai_propose_edit('$f', '{\"kind\": \"title\", \"title\": \"New\"}')->>'proposal_id'" | tail -1)
    act="select public.disconnect_ai('$late')"; want=withdrawn; end=withdrawn
  fi
  psql -X -c "$person" -c "begin; $act; select pg_sleep(1); commit;" >/dev/null &
  sleeping
  out=$(psql -X -At -c "$person" -c "select public.approve_proposal('$p')" 2>&1) || true
  wait
  case "$out" in *"$want"*) ;; *) fail "end race: approving while $other it got: $out" ;; esac
  r="$(status "$p") $(psql -X -At -c "select title from public.folders where id = '$f'")"
  [ "$r" = "$end Old" ] || fail "end race: after $other it, '$r', want '$end Old'"
done
echo "ok end race: a suggestion declined or withdrawn at the same moment isn't made"
# Cleo deletes an idea (its row alone) as she approves a change to a line of it on another phone: the line stays as it was.
idea racegone001
p=$(suggest racegone001 '{"kind": "block", "block_id": "racegone001b", "body": "new"}')
psql -X -c "$person" -c "begin; update public.folders set deleted_at = now() where id = 'racegone001'; select pg_sleep(1); commit;" >/dev/null &
sleeping
out=$(psql -X -At -c "$person" -c "select public.approve_proposal('$p')" 2>&1 | tail -1)
wait
r="$out $(psql -X -At -c "select body from public.blocks where id = 'racegone001b'")"
[ "$r" = "stale old" ] || fail "gone race: approving a line's change as its idea went, '$r', want 'stale old'"
echo "ok gone race: a line of an idea deleted at the same moment stays as it was"
# Two live copies of an idea. Cleo deletes one as she approves deleting the other: neither is left, so none of her
# placements is either.
psql -X -c "select set_config('request.jwt.claim.sub', '$u', false); insert into public.spaces (id, name, color, personal) values ('spaceclaim2', 'Second', 't', true)" >/dev/null
idea racecopies1
psql -X -c "$person" -c "insert into public.folders (id, space_id, title, created_at, touched_at) values ('racecopies1', 'spaceclaim2', 'Old', 1, 1); insert into public.placements (space_id, folder_id) values ('spaceclaims', 'racecopies1'), ('spaceclaim2', 'racecopies1')" >/dev/null
p=$(psql -X -At -c "$(ai race-one)" -c "select public.ai_propose_edit('racecopies1', '{\"kind\": \"remove\"}', null, 'spaceclaims')->>'proposal_id'" | tail -1)
psql -X -c "$person" -c "begin; update public.folders set deleted_at = now() where id = 'racecopies1' and space_id = 'spaceclaim2'; select pg_sleep(1); commit;" >/dev/null &
sleeping
out=$(psql -X -At -c "$person" -c "select public.approve_proposal('$p')" 2>&1 | tail -1)
wait
r="$out $(psql -X -At -c "select count(*) from public.placements where folder_id = 'racecopies1' and deleted_at is null")"
[ "$r" = "approved 0" ] || fail "copies race: with both copies deleted at once, '$r', want 'approved 0'"
echo "ok copies race: deleting both copies of an idea at once leaves no placement"
# One claims a task just as Cleo approves marking it done: the claim waits for that, and is refused.
idea racedone001
p=$(suggest racedone001 '{"kind": "complete"}')
psql -X -c "$(ai race-one)" -c "select public.ai_claim('racedone001')" -c "select public.ai_release('racedone001')" >/dev/null
psql -X -c "$person" -c "begin; select public.approve_proposal('$p'); select pg_sleep(1); commit;" >/dev/null &
sleeping
out=$(psql -X -c "$(ai race-one)" -c "select public.ai_claim('racedone001')" 2>&1) && { wait; fail "done race: One claimed a task just marked done: $out"; }
wait
case "$out" in *"this is done"*) ;; *) fail "done race: the claim got: $out" ;; esac
r=$(psql -X -At -c "select state from public.work where folder_id = 'racedone001'")
[ "$r" = done ] || fail "done race: the task is $r, want done"
echo "ok done race: a task marked done at the same moment isn't claimed"
# Cleo declines an out-of-date suggestion as its AI makes it again: hers stays declined, and the new one waits.
idea raceagain01
p=$(suggest raceagain01 '{"kind": "remove"}')
psql -X -c "$person" -c "insert into public.blocks (space_id, id, folder_id, kind, body, position) values ('spaceclaims', 'raceagain01x', 'raceagain01', 'text', 'mine', 2048)" >/dev/null
psql -X -c "$person" -c "begin; select public.decline_proposal('$p'); select pg_sleep(1); commit;" >/dev/null &
sleeping
p2=$(suggest raceagain01 '{"kind": "remove"}')
wait
r="$(status "$p") $(status "$p2")"
[ "$r" = "declined pending" ] || fail "again race: '$r', want 'declined pending'"
echo "ok again race: a suggestion declined as it's made again stays declined"
# The sweep picks what to free, then may wait for its lock; what it saw is looked at again once it has it.
# 1) One holds Back, which Cleo marked done. Two's call sweeps, and waits for Back's task. Cleo brings Back back, and only
#    then is the task free: One still holds it, and nothing is logged.
idea raceback001
psql -X -c "$(ai race-one)" -c "select public.ai_claim('raceback001')" >/dev/null
psql -X -c "$person" -c "update public.folders set completed_at = 5 where id = 'raceback001'" >/dev/null
psql -X -c "begin; select 1 from public.work where folder_id = 'raceback001' for update; select pg_sleep(2); commit;" >/dev/null &
sleeping
psql -X -c "$(ai race-two)" -c "select public.ai_ping('Anyone there?')" >/dev/null &
locked 1
psql -X -c "$person" -c "update public.folders set completed_at = null where id = 'raceback001'" >/dev/null
wait
r=$(psql -X -At -c "select w.state || ' ' || (w.holder_conn is not distinct from '$one') || ' ' || (select count(*) from public.activity a where a.folder_id = 'raceback001' and a.action = 'dropped') from public.work w where w.folder_id = 'raceback001'")
[ "$r" = "claimed true 0" ] || fail "back race: the task is '$r', want 'claimed true 0'"
echo "ok back race: a hold on an idea brought back while the sweep waited stays"
# 2) The same with a suggestion on a line of Undo, which Cleo deletes, and has back: it still waits, and nobody is told.
idea raceundo001
p=$(suggest raceundo001 '{"kind": "block", "block_id": "raceundo001b", "body": "new"}')
psql -X -c "$person" -c "update public.folders set deleted_at = now() where id = 'raceundo001'" >/dev/null
psql -X -c "begin; select 1 from public.proposals where id = '$p' for update; select pg_sleep(2); commit;" >/dev/null &
sleeping
psql -X -c "$(ai race-two)" -c "select public.ai_ping('Anyone there?')" >/dev/null &
locked 1
psql -X -c "$person" -c "update public.folders set deleted_at = null where id = 'raceundo001'" >/dev/null
wait
r="$(status "$p") $(psql -X -At -c "select count(*) from public.inbox where proposal_id = '$p' and to_conn is not null")"
[ "$r" = "pending 0" ] || fail "undo race: the suggestion is '$r', want 'pending 0'"
echo "ok back race: a suggestion on an idea had back while the sweep waited still waits"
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

# Filing while calls run. Cleo files ideas from Claims to Filed, both her own, as her phone does: in one batch. A call
# takes work along with what she filed first, and only then looks for what's to free, end or claim; what she files in
# between isn't dropped. To file just then, and not before or after, each call is stopped at a known place, waiting for a
# lock that another session has; and once the batch has gone through, the calls must still be waiting there.
psql -c "select set_config('request.jwt.claim.sub', '$u', false); insert into public.spaces (id, name, color, personal) values ('spacefiled1', 'Filed', 't', true)" >/dev/null
file() {
  psql -X -c "$person" -c "select public.push_batch('[{\"op\": \"upsert\", \"table\": \"folders\", \"rows\": [{\"id\": \"$1\", \"space_id\": \"spacefiled1\", \"title\": \"Old\", \"created_at\": 1, \"touched_at\": 1}]},
    {\"op\": \"upsert\", \"table\": \"schedules\", \"rows\": [{\"id\": \"$1s\", \"space_id\": \"spacefiled1\", \"folder_id\": \"$1\", \"recur\": \"once\", \"days\": \"\", \"date\": \"2026-12-30\", \"start_minute\": 540}]},
    {\"op\": \"upsert\", \"table\": \"blocks\", \"rows\": [{\"id\": \"$1b\", \"space_id\": \"spacefiled1\", \"folder_id\": \"$1\", \"kind\": \"text\", \"body\": \"old\", \"position\": 1024}]},
    {\"op\": \"tombstone\", \"table\": \"folders\", \"space_id\": \"spaceclaims\", \"ids\": [\"$1\"]}, {\"op\": \"tombstone\", \"table\": \"schedules\", \"space_id\": \"spaceclaims\", \"ids\": [\"$1s\"]},
    {\"op\": \"tombstone\", \"table\": \"blocks\", \"space_id\": \"spaceclaims\", \"ids\": [\"$1b\"]}]')" >/dev/null
  live=$(psql -X -At -c "select string_agg(space_id, ' ') from public.folders where id = '$1' and deleted_at is null")
  [ "$live" = spacefiled1 ] || fail "file race: $1 is live in '$live', want spacefiled1"
}
# Another session holds the work row of idea $1, until `release`.
hold() {
  psql -X -c "begin; select 1 from public.work where folder_id = '$1' for update; select pg_advisory_lock(77); select pg_sleep(60); commit;" >/dev/null 2>&1 &
  sleeping
}
release() { psql -X -c "select pg_cancel_backend(l.pid) from pg_locks l where l.locktype = 'advisory' and l.objid = 77" >/dev/null; }
held() { psql -X -At -c "select coalesce(string_agg(w.space_id || ' ' || w.state || ' ' || coalesce(c.name, '-'), ', ' order by w.space_id), '') from public.work w left join public.connections c on c.id = w.holder_conn where w.folder_id = '$1'"; }
dropped() { psql -X -At -c "select count(*) from public.activity where folder_id like 'filerace%' and action = 'dropped'"; }
# The sweep's way through is stopped at Gate: it's finished, or had back, and its work row doesn't say so yet.
idea filegate001
psql -X -c "$(ai race-one)" -c "select public.ai_claim('filegate001')" -c "select public.ai_release('filegate001')" >/dev/null
gate() { psql -X -c "$person" -c "update public.folders set completed_at = $1 where id = 'filegate001'" >/dev/null; hold filegate001; }
# 1) One holds three, and has suggested a change to each. One and Two both call, and Cleo files all three.
for n in 1 2 3; do
  idea "filerace00$n"
  psql -X -c "$(ai race-one)" -c "select public.ai_claim('filerace00$n')" >/dev/null
  suggest "filerace00$n" '{"kind": "title", "title": "New"}' >/dev/null
done
gate 5
psql -X -c "$(ai race-one)" -c "select public.ai_whats_next()" >/dev/null 2>"$dir/file1.out" &
a=$!
psql -X -c "$(ai race-two)" -c "select public.ai_find()" >/dev/null 2>"$dir/file2.out" &
b=$!
locked 2
for n in 1 2 3; do file "filerace00$n"; done
locked 2
release
wait $a || fail "file race: One's call: $(cat "$dir/file1.out")"
wait $b || fail "file race: Two's call: $(cat "$dir/file2.out")"
wait
psql -X -c "$(ai race-two)" -c "select public.ai_spaces()" >/dev/null
for n in 1 2 3; do
  r="$(held "filerace00$n"), $(psql -X -At -c "select space_id || ' ' || status from public.proposals where folder_id = 'filerace00$n'")"
  [ "$r" = "spacefiled1 claimed One, spacefiled1 pending" ] || fail "file race: filed during two calls, One's work on filerace00$n is '$r'"
done
[ "$(dropped)" = 0 ] || fail "file race: the log says a hold was dropped"
echo "ok file race: what's held and suggested goes along with ideas filed while two AIs call"
# 2) One holds an idea, Two is claiming it, and Cleo files it before Two has looked it up: One is still on it.
idea filerace004
psql -X -c "$(ai race-one)" -c "select public.ai_claim('filerace004')" >/dev/null
gate null
psql -X -v VERBOSITY=verbose -c "$(ai race-two)" -c "select public.ai_claim('filerace004')" >"$dir/file2.out" 2>&1 &
b=$!
locked 1
file filerace004
locked 1
release
wait $b && fail "file race: Two claimed what One is on, as it was filed"
wait
case "$(cat "$dir/file2.out")" in *"P0001: One is on this"*) ;; *) fail "file race: Two's claim got: $(cat "$dir/file2.out")" ;; esac
psql -X -c "$(ai race-one)" -c "select public.ai_spaces()" >/dev/null
[ "$(held filerace004), $(dropped)" = "spacefiled1 claimed One, 0" ] || fail "file race: after Two's claim, filerace004 is '$(held filerace004)'"
echo "ok file race: an idea filed as another AI claims it is still held by the first"
# 3) Two has looked it up already, and waits for its work row, when Cleo files it: refused, with nothing changed.
idea filerace005
psql -X -c "$(ai race-one)" -c "select public.ai_claim('filerace005')" -c "select public.ai_release('filerace005')" >/dev/null
hold filerace005
psql -X -v VERBOSITY=verbose -c "$(ai race-two)" -c "select public.ai_claim('filerace005')" >"$dir/file2.out" 2>&1 &
b=$!
locked 1
file filerace005
locked 1
release
wait $b && fail "file race: Two claimed an idea where it isn't any more"
wait
case "$(cat "$dir/file2.out")" in *"P0002: this idea was just moved or deleted: look it up again"*) ;; *) fail "file race: Two's claim got: $(cat "$dir/file2.out")" ;; esac
[ "$(held filerace005)" = "spaceclaims open -" ] || fail "file race: after a refused claim, filerace005 is '$(held filerace005)'"
psql -X -c "$(ai race-two)" -c "select public.ai_claim('filerace005')" >/dev/null
[ "$(held filerace005)" = "spacefiled1 claimed Two" ] || fail "file race: claimed again, filerace005 is '$(held filerace005)'"
echo "ok file race: an idea filed as it's claimed isn't claimed where it was"
# 4) Cleo approves a suggestion, and files its idea on another phone meanwhile: it's approved where the idea is now.
for change in title remove; do
  f=filerace6$change
  idea "$f"
  psql -X -c "$(ai race-one)" -c "select public.ai_claim('$f')" >/dev/null
  case $change in title) p=$(suggest "$f" '{"kind": "title", "title": "New"}') ;; *) p=$(suggest "$f" '{"kind": "remove"}') ;; esac
  hold "$f"
  psql -X -At -c "$person" -c "select public.approve_proposal('$p')" >"$dir/file1.out" 2>&1 &
  a=$!
  locked 1
  file "$f"
  locked 1
  release
  wait $a || fail "file race: approving ($change) got: $(cat "$dir/file1.out")"
  wait
  r="$(tail -1 "$dir/file1.out") $(status "$p") $(psql -X -At -c "select title || ' ' || (deleted_at is not null) from public.folders where id = '$f' and space_id = 'spacefiled1'")"
  case $change in title) want="approved approved New false" ;; *) want="approved approved Old true" ;; esac
  [ "$r" = "$want" ] || fail "file race: a suggestion ($change) approved as its idea was filed: '$r', want '$want'"
done
echo "ok file race: a suggestion on an idea filed as it's approved is approved there"
# 5) Dora turns sync off as her other phone approves a suggestion in Home. Turning it off waits for the row being changed,
# and what was suggested isn't remembered after it, though it was written once Home was on its way out.
dora="select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d7', false), set_config('request.jwt.claims', '', false);"
psql -X >/dev/null <<SQL
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000d7');
$dora
insert into public.spaces (id, name, color, personal) values ('spacedora01', 'Home', 't', true);
insert into public.folders (id, space_id, title, created_at, touched_at) values ('offrace0001', 'spacedora01', 'Old', 1, 1);
set role authenticated;
select public.connect_ai('dora-ai', 'Dora''s', 'other');
SQL
dora="$dora set role authenticated;"
p=$(psql -X -At -c "select set_config('request.jwt.claims', '{\"sub\": \"00000000-0000-0000-0000-0000000000d7\", \"role\": \"authenticated\", \"client_id\": \"dora-ai\"}', false); set role authenticated;" \
  -c "select public.ai_propose_edit('offrace0001', '{\"kind\": \"title\", \"title\": \"Dora and the lawyer\"}')->>'proposal_id'" | tail -1)
psql -X -c "$dora" -c "begin; select public.approve_proposal('$p'); select pg_sleep(2); commit;" >"$dir/file1.out" 2>&1 &
a=$!
sleeping
psql -X -c "$dora" -c "select public.disable_whole()" >"$dir/file2.out" 2>&1 &
b=$!
locked 1
wait $a || fail "file race: approving got: $(cat "$dir/file1.out")"
wait $b || fail "file race: turning sync off got: $(cat "$dir/file2.out")"
wait
r=$(psql -X -At -c "select (select count(*) from public.spaces where id = 'spacedora01') || ' ' || (select count(*) from public.ai_wrote where row_id = 'offrace0001')")
[ "$r" = "0 0" ] || fail "file race: sync turned off as a suggestion was approved: Spaces and words left are '$r', want '0 0'"
echo "ok file race: sync turned off as a suggestion is approved leaves none of its words"

# People's phones against this server: the app's real store and sync engine, with their pulls and batches sent to the
# functions above. Last, and one file after the other: they count the sessions that wait on a lock. The second makes its
# phones do things at random, the same every time (phones.random.test.ts says how to do more runs, or just one).
root=$(cd "$here/../.." && pwd)
(cd "$root" && node_modules/.bin/tsc --ignoreConfig --target ES2022 --module node16 --moduleResolution node16 --esModuleInterop --types node \
  --strict --skipLibCheck --rootDir . --outDir "$dir/app" supabase/tests/phones*.test.ts) || fail "the phones' tests don't compile"
for f in phones phones.random; do
  PHONES_PSQL="$bin/psql" PHONES_DB="host=$dir port=54329 user=postgres" \
    node --disable-warning=ExperimentalWarning --test --test-reporter=spec "$dir/app/supabase/tests/$f.test.js" >"$dir/phones.log" 2>&1 \
    || { cat "$dir/phones.log"; fail "$f"; }
  sed -n 's/^✔ \(.*\) ([0-9.]*ms)$/ok phones: \1/p' "$dir/phones.log"
done
