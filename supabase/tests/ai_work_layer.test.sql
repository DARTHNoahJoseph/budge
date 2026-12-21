-- AI work layer (plan 2026-12-21-ai-work-layer.md). The safety line: an AI app's OAuth token has its person's rights
-- plus a client_id claim. With that claim nothing can be written to the synced tables, directly or through any
-- function, and the AI reads only while its connection is live, and only its person's own Spaces and the shared ones
-- whose owner let AIs work there. Also: connections, "AIs can work here", and the activity log nobody can change.
-- Then holding tasks: claims that run out, handoffs, pings, inboxes, and who reads which part of the log.
-- Runs as the real API role (authenticated) with a JWT, like whole_budge.test.sql. Any failed check raises and stops
-- the run.
--
-- The files run in name order, so this one runs first, and shared_spaces.test.sql makes the helpers' schema and its
-- people from scratch: everything here uses people of its own, and the end of this file removes it all.

-- The same helpers as whole_budge.test.sql (made again here, so this file also runs on its own).
set client_min_messages = warning;
create schema if not exists t;
grant usage on schema t to anon, authenticated;
create or replace function t.fails(stmt text, what text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    return;
  end;
  raise exception 'FAIL: % — should have been refused: %', what, stmt;
end $$;
create or replace function t.is(got bigint, want bigint, what text) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception 'FAIL: % — got %, want %', what, got, want; end if;
end $$;
-- Like t.fails, but the refusal must be this one: this error code and this message.
create or replace function t.refused(stmt text, code text, msg text, what text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if sqlstate = code and sqlerrm = msg then return; end if;
    raise exception 'FAIL: % — refused, but with % "%", want % "%"', what, sqlstate, sqlerrm, code, msg;
  end;
  raise exception 'FAIL: % — should have been refused: %', what, stmt;
end $$;

-- Who's asking. A person's own session: the JWT's sub, and claims with no client_id.
create or replace function t.person(who text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', who, false);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated')::text, false);
end $$;
-- An AI app's token for that person: its claims carry the app's client_id. Supabase sets only the claims (not the
-- legacy claim.sub), so auth.uid() reads the sub from them.
create or replace function t.ai(who text, client text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', false);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', who, 'role', 'authenticated', 'client_id', client)::text, false);
end $$;
-- The same, with the time the token was issued (iat, as Supabase's tokens carry it: seconds since 1970).
create or replace function t.ai_iat(who text, client text, iat jsonb) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', false);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', who, 'role', 'authenticated', 'client_id', client, 'iat', iat)::text, false);
end $$;

-- A table's rows in Space sid as the database has them, whoever is asking (security definer: no row-level security).
create or replace function t.truth(tbl text, sid text) returns bigint language plpgsql security definer as $$
declare
  n bigint;
begin
  execute format('select count(*) from public.%I where %I = $1', tbl, case tbl when 'spaces' then 'id' else 'space_id' end)
    into n using sid;
  return n;
end $$;
-- Requires the caller to see every row of Space sid (want true) or none of it (want false), in each table a Space's
-- rows are in (invites aside: they're checked on their own). The fixtures put rows in every one, so no check can pass
-- for want of anything to see.
create or replace function t.sees(sid text, want boolean, what text) returns void language plpgsql as $$
declare
  tbl text;
  n bigint;
  truth bigint;
begin
  foreach tbl in array array['spaces', 'members', 'folders', 'blocks', 'schedules', 'occurrences', 'history', 'placements',
      'activity'] loop
    execute format('select count(*) from public.%I where %I = $1', tbl, case tbl when 'spaces' then 'id' else 'space_id' end)
      into n using sid;
    truth := t.truth(tbl, sid);
    if truth = 0 then raise exception 'FAIL: % — % has no rows in %, so this checks nothing', what, tbl, sid; end if;
    if n <> (case when want then truth else 0 end) then
      raise exception 'FAIL: % — sees % of the % rows of % in %', what, n, truth, tbl, sid;
    end if;
  end loop;
end $$;
-- Requires the caller to see nothing at all: no row of any table, and empty pulls.
create or replace function t.sees_nothing(what text) returns void language plpgsql as $$
declare
  tbl text;
  n bigint;
  p jsonb;
begin
  foreach tbl in array array['spaces', 'members', 'invites', 'folders', 'blocks', 'schedules', 'occurrences', 'history',
      'placements', 'activity', 'connections', 'work', 'inbox'] loop
    execute format('select count(*) from public.%I', tbl) into n;
    if n <> 0 then raise exception 'FAIL: % — sees % rows of %', what, n, tbl; end if;
  end loop;
  foreach p in array array[public.pull_whole('0'), public.pull('0')] loop
    if exists (select 1 from jsonb_each(p - 'cursor') as e (k, v) where jsonb_array_length(e.v) > 0) then
      raise exception 'FAIL: % — its pull isn''t empty: %', what, p;
    end if;
  end loop;
end $$;
-- Every row of every table an AI could reach, as the database has them. The same before and after: nothing changed.
create or replace function t.digest() returns text language plpgsql security definer as $$
declare
  d text := '';
  tbl text;
  x text;
begin
  foreach tbl in array array['spaces', 'members', 'invites', 'folders', 'blocks', 'schedules', 'occurrences', 'history',
      'placements', 'activity', 'connections', 'work', 'inbox'] loop
    execute format('select md5(coalesce(string_agg(to_jsonb(r)::text, '','' order by to_jsonb(r)::text), '''')) from public.%I r', tbl)
      into x;
    d := d || tbl || ':' || x || ' ';
  end loop;
  return d;
end $$;
create or replace function t.unchanged(before text, what text) returns void language plpgsql as $$
begin
  if before is distinct from t.digest() then
    raise exception 'FAIL: % — before: % after: %', what, before, t.digest();
  end if;
end $$;
-- Requires a write to change nothing: refused for want of rights (42501, a row-level security rule or a missing grant),
-- or touching no row.
create or replace function t.no_write(stmt text, what text) returns void language plpgsql as $$
declare
  n bigint;
begin
  begin
    execute stmt;
    get diagnostics n = row_count;
  exception when insufficient_privilege then
    return;
  end;
  if n <> 0 then raise exception 'FAIL: % — changed % rows: %', what, n, stmt; end if;
end $$;
-- Requires a write to work for the caller, touching at least one row. Then it's undone.
create or replace function t.can_write(stmt text, what text) returns void language plpgsql as $$
declare
  n bigint;
begin
  begin
    execute stmt;
    get diagnostics n = row_count;
    if n = 0 then raise exception 'FAIL: % — changed nothing: %', what, stmt; end if;
    raise exception 'undo' using errcode = 'TUNDO';
  exception when sqlstate 'TUNDO' then
    null;
  end;
end $$;
grant execute on all functions in schema t to anon, authenticated;

-- People: Olive (her own Space P, and S, shared with Ed), Ed, and Zed (an outsider).
insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2'), ('00000000-0000-0000-0000-0000000000a3')
  on conflict do nothing;
\set olive '\'00000000-0000-0000-0000-0000000000a1\''
\set ed    '\'00000000-0000-0000-0000-0000000000a2\''
\set zed   '\'00000000-0000-0000-0000-0000000000a3\''

-- ── Who's asking ───────────────────────────────────────────────────────────────────────────────────────────────────
set role authenticated;
select t.person(:olive);
select t.is(public.is_ai()::int, 0, 'a person''s own session isn''t an AI');
select t.is((public.ai_conn() is null)::int, 1, '…and has no connection');
select t.ai(:olive, 'claude-test');
select t.is(public.is_ai()::int, 1, 'a token with a client_id is an AI');
select t.is((auth.uid() = :olive)::int, 1, '…whose person is the token''s sub');
select t.is((public.ai_conn() is null)::int, 1, '…with no connection yet');
reset role;

-- ── What the API roles may call, read and write ────────────────────────────────────────────────────────────────────
select t.is(has_function_privilege(r, f, 'execute')::int, case when r = 'authenticated' then want else 0 end, f || ': ' || r)
  from (values ('public.is_ai()', 1), ('public.ai_conn()', 1), ('public.ai_can_see(text)', 1),
    ('public.connect_ai(text, text, text)', 1), ('public.rename_ai(uuid, text)', 1), ('public.disconnect_ai(uuid)', 1),
    ('public.set_ai_allowed(text, boolean)', 1), ('public.not_ai()', 0), ('public.me_conn()', 0),
    ('public.guard_activity()', 0), ('public.log_readable(text, uuid, timestamptz)', 1),
    ('public.ai_claim(text, text)', 1), ('public.ai_release(text, text, text)', 1),
    ('public.ai_hand_off(text, text, uuid, text)', 1), ('public.ai_ping(text, uuid, text, text)', 1),
    ('public.ai_mark_read(uuid)', 1), ('public.ai_mark_done(uuid)', 1),
    ('public.ai_log_task(text, text, text[], text, jsonb)', 1), ('public.ai_add_note(text, text, text)', 1),
    ('public.undo_ai(bigint)', 1), ('public.row_print(jsonb)', 0),
    ('public.last_print(uuid, text, text, text)', 0), ('public.check_pace(uuid)', 0), ('public.add_note_line(public.folders, uuid, text)', 0), ('public.keep_author()', 0),
    ('public.task_row(text, text)', 0), ('public.task_work(public.folders)', 0), ('public.expire_claims()', 0),
    ('public.drop_holds()', 0), ('public.can_work(text, uuid, uuid)', 0), ('public.actor_name(uuid, uuid, text)', 0),
    ('public.log(uuid, text, text, uuid, uuid, text, text, jsonb)', 0)) as v (f, want),
  (values ('anon'), ('authenticated')) as rr (r);
select t.is((select count(*) from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
  where p.oid = f::regprocedure and a.grantee = 0), 0, f || ': not PUBLIC')
  from (values ('public.is_ai()'), ('public.ai_conn()'), ('public.ai_can_see(text)'), ('public.connect_ai(text, text, text)'),
    ('public.rename_ai(uuid, text)'), ('public.disconnect_ai(uuid)'), ('public.set_ai_allowed(text, boolean)'),
    ('public.not_ai()'), ('public.me_conn()'), ('public.guard_activity()'), ('public.log_readable(text, uuid, timestamptz)'),
    ('public.ai_claim(text, text)'), ('public.ai_release(text, text, text)'), ('public.ai_hand_off(text, text, uuid, text)'),
    ('public.ai_ping(text, uuid, text, text)'), ('public.ai_mark_read(uuid)'), ('public.ai_mark_done(uuid)'),
    ('public.task_row(text, text)'), ('public.task_work(public.folders)'), ('public.expire_claims()'), ('public.drop_holds()'),
    ('public.can_work(text, uuid, uuid)'), ('public.actor_name(uuid, uuid, text)'), ('public.log(uuid, text, text, uuid, uuid, text, text, jsonb)'),
    ('public.ai_log_task(text, text, text[], text, jsonb)'), ('public.ai_add_note(text, text, text)'), ('public.undo_ai(bigint)'),
    ('public.add_note_line(public.folders, uuid, text)'), ('public.keep_author()'), ('public.row_print(jsonb)'),
    ('public.last_print(uuid, text, text, text)'), ('public.check_pace(uuid)')) as v (f);
-- What an AI works through: each notes its connection as seen (a write), so none may be marked stable, where Postgres
-- could skip or reuse a call; each runs as the tables' owner, checking first. The person's undo writes too.
select t.is((select count(*) from pg_proc p where p.oid = f::regprocedure and p.provolatile = 'v' and p.prosecdef), 1,
  f || ': volatile, security definer')
  from (values ('public.ai_claim(text, text)'), ('public.ai_release(text, text, text)'),
    ('public.ai_hand_off(text, text, uuid, text)'), ('public.ai_ping(text, uuid, text, text)'), ('public.ai_mark_read(uuid)'),
    ('public.ai_mark_done(uuid)'), ('public.ai_log_task(text, text, text[], text, jsonb)'), ('public.ai_add_note(text, text, text)'),
    ('public.add_note_line(public.folders, uuid, text)'), ('public.undo_ai(bigint)')) as v (f);
-- An AI can never hard-delete anything: no function it works through, or that they call, has a delete from a table in
-- it. Nor does the person's undo: what it takes back is a tombstone, as a phone's delete is.
select t.is((select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array['ai_claim',
    'ai_release', 'ai_hand_off', 'ai_ping', 'ai_mark_read', 'ai_mark_done', 'task_row', 'task_work', 'expire_claims',
    'drop_holds', 'can_work', 'actor_name', 'log', 'me_conn', 'ai_log_task', 'ai_add_note', 'add_note_line', 'undo_ai',
    'keep_author', 'row_print', 'last_print', 'check_pace']) and p.prosrc ~* '\mdelete\s+from\M'), 0, 'no AI function deletes');
select t.is((has_any_column_privilege(r, tb, 'insert') or has_any_column_privilege(r, tb, 'update')
    or has_table_privilege(r, tb, 'delete') or has_table_privilege(r, tb, 'truncate'))::int, 0, tb || ': no writes for ' || r)
  from (values ('public.connections'), ('public.activity'), ('public.work'), ('public.inbox')) as v (tb),
    (values ('anon'), ('authenticated')) as rr (r);
select t.is(has_any_column_privilege('anon', tb, 'select')::int, 0, tb || ': anon reads nothing')
  from (values ('public.connections'), ('public.activity'), ('public.work'), ('public.inbox')) as v (tb);
select t.is((has_column_privilege('authenticated', 'public.spaces', 'ai_allowed', 'insert')
  or has_column_privilege('authenticated', 'public.spaces', 'ai_allowed', 'update'))::int, 0, 'nobody sets ai_allowed directly');
-- Every synced table has the four restrictive rules (what each does is checked below).
select t.is((select (array_agg(p.cmd order by p.cmd) = '{DELETE,INSERT,SELECT,UPDATE}')::int from pg_policies p
  where p.schemaname = 'public' and p.tablename = tb and p.permissive = 'RESTRICTIVE' and p.roles = '{authenticated}'), 1,
  tb || ': restrictive rules for reading, adding, changing and deleting')
  from (values ('spaces'), ('members'), ('invites'), ('folders'), ('blocks'), ('schedules'), ('occurrences'), ('history'),
    ('placements')) as v (tb);

-- ── Fixtures ───────────────────────────────────────────────────────────────────────────────────────────────────────
-- Olive's own Space P and her shared Space S (Ed's in it): each has an idea, a line, a time, a check-in, her placement,
-- a history row and a log row; S has an invite. (Made as the database, with Olive as the caller, so the ids read well.)
select t.person(:olive);
insert into public.spaces (id, name, color, personal) values ('aiwpersonal', 'P', 't', true);
insert into public.spaces (id, name, color) values ('aiwshared01', 'S', 't');
insert into public.members (space_id, user_id, role) values ('aiwshared01', :ed, 'editor');
insert into public.folders (id, space_id, title, created_at, touched_at) values
  ('aiwfolderp1', 'aiwpersonal', 'P idea', 1, 1), ('aiwfolders1', 'aiwshared01', 'S idea', 1, 1);
insert into public.blocks (id, space_id, folder_id, kind, body, position) values
  ('aiwblockp01', 'aiwpersonal', 'aiwfolderp1', 'text', 'P line', 1),
  ('aiwblocks01', 'aiwshared01', 'aiwfolders1', 'text', 'S line', 1);
insert into public.schedules (id, space_id, folder_id, recur, date, start_minute, duration_minutes) values
  ('aiwschedp01', 'aiwpersonal', 'aiwfolderp1', 'once', '2026-12-22', 600, 30),
  ('aiwscheds01', 'aiwshared01', 'aiwfolders1', 'once', '2026-12-22', 660, 30);
insert into public.occurrences (id, space_id, folder_id, schedule_id, date, start_minute, duration_minutes, origin, status) values
  ('aiwoccurp01', 'aiwpersonal', 'aiwfolderp1', 'aiwschedp01', '2026-12-22', 600, 30, 'user', 'planned'),
  ('aiwoccurs01', 'aiwshared01', 'aiwfolders1', 'aiwscheds01', '2026-12-22', 660, 30, 'user', 'planned');
insert into public.placements (space_id, folder_id) values ('aiwpersonal', 'aiwfolderp1'), ('aiwshared01', 'aiwfolders1');
insert into public.invites (space_id) values ('aiwshared01');
insert into public.history (space_id, tbl, row_id, old) values ('aiwpersonal', 'folders', 'aiwfolderp1', '{}');
-- Ed changes Olive's line in S: its history keeps hers.
select t.person(:ed);
update public.blocks set body = 'S line, Ed''s' where id = 'aiwblocks01';
-- No phone or AI can write the log; the database can.
insert into public.activity (user_id, space_id, actor_user, action, summary) values
  (:olive, 'aiwpersonal', :olive, 'test', 'in P'), (:olive, 'aiwshared01', :olive, 'test', 'in S');
select t.is((select count(*) from public.history where space_id = 'aiwshared01' and row_id = 'aiwblocks01'), 1, 'fixtures: S has history');
create temp table aiw_codes as select code from public.invites where space_id = 'aiwshared01';
grant select on aiw_codes to authenticated;

-- ── Connections ────────────────────────────────────────────────────────────────────────────────────────────────────
-- Olive connects Claude (cl), and connects then disconnects another app (old). Ed connects ChatGPT.
create temp table aiw_ids (k text primary key, id uuid);
grant select, insert on aiw_ids to authenticated;
set role authenticated;
select t.person(:olive);
insert into aiw_ids select 'cl', public.connect_ai('claude-test', 'Claude', 'claude');
-- The same app signing in again is the same connection, under the name given this time.
insert into aiw_ids select 'cl again', public.connect_ai('claude-test', '  Claude Desktop ', 'claude');
select t.is((select count(*) from public.connections where client_id = 'claude-test' and name = 'Claude Desktop'), 1,
  'connecting the same app again renames it (trimmed)');
insert into aiw_ids select 'old', public.connect_ai('old-client', 'Old', 'local');
select public.disconnect_ai((select id from aiw_ids where k = 'old'));
select public.disconnect_ai((select id from aiw_ids where k = 'old'));
select public.rename_ai((select id from aiw_ids where k = 'cl'), 'Claude');
-- Only the functions write connections, and only with good values.
select t.refused($$insert into public.connections (client_id, name) values ('sneaky', 'Sneaky')$$, '42501',
  'permission denied for table connections', 'a person can''t add a connection directly');
select t.refused($$update public.connections set revoked_at = null$$, '42501', 'permission denied for table connections',
  '…or bring one back');
select t.refused($$delete from public.connections$$, '42501', 'permission denied for table connections', '…or delete one');
select t.refused($$select public.connect_ai('x-client', '', 'other')$$, '23514',
  'new row for relation "connections" violates check constraint "connections_name_check"', 'a connection needs a name');
select t.refused($$select public.connect_ai('x-client', 'X', 'robot')$$, '23514',
  'new row for relation "connections" violates check constraint "connections_kind_check"', 'its kind is one of four');
select t.refused($$select public.connect_ai('', 'X', 'other')$$, '22023', 'no client_id', 'it needs a client_id');
select t.refused($$select public.rename_ai((select id from aiw_ids where k = 'cl'), '   ')$$, '23514',
  'new row for relation "connections" violates check constraint "connections_name_check"', 'a name can''t be blank');
select t.person(:ed);
insert into aiw_ids select 'ed', public.connect_ai('chatgpt-test', 'ChatGPT', 'chatgpt');
select t.is((select count(*) from public.connections), 1, 'Ed sees only his own connection');
select t.person(:olive);
select t.is((select count(*) from public.connections), 2, 'Olive sees her two');
select t.refused($$select public.rename_ai((select id from aiw_ids where k = 'ed'), 'Mine now')$$, '42501',
  'no such connection', 'Olive can''t rename Ed''s connection');
select t.refused($$select public.disconnect_ai((select id from aiw_ids where k = 'ed'))$$, '42501', 'no such connection',
  '…or disconnect it');
select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);
select t.refused($$select public.connect_ai('x-client', 'X', 'other')$$, '28000', 'not signed in', 'connecting signed out');
reset role;
select t.is((select count(*) from aiw_ids a, aiw_ids b where a.k = 'cl' and b.k = 'cl again' and a.id = b.id), 1,
  '…the same connection both times');
select t.is((select count(*) from public.connections c join aiw_ids i on i.id = c.id and i.k = 'cl'
  where c.user_id = :olive and c.client_id = 'claude-test' and c.name = 'Claude' and c.kind = 'claude'
  and c.revoked_at is null and c.last_seen_at is null), 1, 'cl: Olive''s, live, renamed');
select t.is((select count(*) from public.connections c join aiw_ids i on i.id = c.id and i.k = 'old'
  where c.revoked_at is not null and c.name = 'Old'), 1, 'disconnect_ai: old is revoked, and kept');
select t.is((select count(*) from public.activity a join aiw_ids i on i.k = 'old' and a.ref = jsonb_build_object('connection', i.id)
  where a.user_id = :olive and a.space_id is null and a.actor_user = :olive and a.actor_conn is null
  and a.action = 'disconnected' and a.summary = 'Old was disconnected'), 1,
  '…logged in Olive''s own log, once (disconnecting again changes nothing)');
select t.is((select count(*) from public.connections where user_id = :olive and client_id = 'x-client'), 0, 'no bad one was made');
-- The table itself holds no connection without a client_id, or with one too long, however it's written.
select t.refused($$insert into public.connections (user_id, client_id, name) values ('00000000-0000-0000-0000-0000000000a1', '', 'X')$$,
  '23514', 'new row for relation "connections" violates check constraint "connections_client_id_check"',
  'the database can''t keep an empty client_id either');
select t.refused($$insert into public.connections (user_id, client_id, name) values ('00000000-0000-0000-0000-0000000000a1', repeat('c', 201), 'X')$$,
  '23514', 'new row for relation "connections" violates check constraint "connections_client_id_check"',
  '…or one over 200 characters');

-- me_conn (internal: the functions an AI works through call it): the AI's live connection, noted as seen.
select t.person(:olive);
select t.is((public.me_conn() is null)::int, 1, 'me_conn: a person''s session has none');
select t.ai(:olive, 'claude-test');
select t.is((public.me_conn() = (select id from aiw_ids where k = 'cl'))::int, 1, 'me_conn: the AI''s own connection');
select t.is((select count(*) from public.connections c join aiw_ids i on i.id = c.id and i.k = 'cl' where c.last_seen_at is not null), 1,
  '…noted as seen');
select t.ai(:olive, 'old-client');
select t.refused($$select public.me_conn()$$, '42501', 'this AI isn''t connected', 'me_conn: refuses a disconnected AI');
select t.ai(:olive, 'never-connected');
select t.refused($$select public.me_conn()$$, '42501', 'this AI isn''t connected', '…and one never connected');

-- ── Olive's AI (cl): her own Spaces; S only once AIs may work there ────────────────────────────────────────────────
create temp table aiw_pull (k text primary key, j jsonb);
grant select, insert on aiw_pull to authenticated;
set role authenticated;
select t.ai(:olive, 'claude-test');
select t.sees('aiwpersonal', true, 'cl sees all of P');
select t.sees('aiwshared01', false, 'cl sees none of S (AIs can''t work there yet)');
select t.is((select count(*) from public.invites), 0, 'cl sees no invites');
select t.is((select count(*) from public.activity where space_id is null), 0, 'cl doesn''t see Olive''s own log');
select t.is((select count(*) from public.connections), 2, 'cl sees Olive''s connections');
insert into aiw_pull select 'cl before', public.pull_whole('0');
insert into aiw_pull select 'cl before, old pull', public.pull('0');
reset role;
select t.is((select count(*) from aiw_pull, jsonb_array_elements(j->'folders') f where k = 'cl before' and f->>'id' = 'aiwfolderp1'), 1,
  'cl''s pull_whole: P''s idea');
select t.is((select count(*) from aiw_pull, jsonb_each(j - 'cursor') e, jsonb_array_elements(e.value) r
  where k = 'cl before' and (r->>'space_id' = 'aiwshared01' or r->>'id' = 'aiwshared01')), 0, '…and nothing of S');
select t.is((select jsonb_array_length(j->'spaces') from aiw_pull where k = 'cl before, old pull'), 0,
  'cl''s pull (shared Spaces only): nothing');

-- ── cl changes nothing through any function either ─────────────────────────────────────────────────────────────────
create temp table aiw_digest as select t.digest() as d;
create temp table aiw_res (k text primary key, r jsonb);
grant select, insert on aiw_res to authenticated;
set role authenticated;
select t.ai(:olive, 'claude-test');
-- Turning whole-Budge sync off ("delete my server copy") and a phone's batch both run as the caller.
select public.disable_whole();
insert into aiw_res select 'push', public.push_batch($$[
  {"op": "upsert", "table": "folders", "rows": [{"space_id": "aiwpersonal", "id": "aiwfolderx1", "title": "AI", "created_at": 1, "touched_at": 1}]},
  {"op": "patch", "table": "folders", "space_id": "aiwpersonal", "id": "aiwfolderp1", "fields": {"title": "AI was here"}},
  {"op": "tombstone", "table": "blocks", "space_id": "aiwpersonal", "ids": ["aiwblockp01"]},
  {"op": "space", "id": "aiwpersonal", "fields": {"name": "AI was here"}},
  {"op": "place", "rows": [{"space_id": "aiwpersonal", "folder_id": "aiwfolderx1"}]},
  {"op": "restamp", "rows": [{"space_id": "aiwpersonal", "folder_id": "aiwfolderp1"}]},
  {"op": "unplace", "space_ids": ["aiwpersonal"], "folder_ids": ["aiwfolderp1"]}
]$$);
select t.refused($$select public.share_personal('aiwpersonal')$$, '42501', 'not for AI connections', 'cl can''t share P');
select t.refused($$select public.join_space((select code from aiw_codes), 'AI')$$, '42501', 'not for AI connections',
  'cl can''t redeem an invite');
select t.refused($$select public.set_ai_allowed('aiwshared01', true)$$, '42501', 'not for AI connections',
  'cl can''t let AIs into S');
select t.refused($$select public.connect_ai('claude-2', 'Claude 2', 'claude')$$, '42501', 'not for AI connections',
  'cl can''t connect another AI');
select t.refused($$select public.rename_ai((select id from aiw_ids where k = 'cl'), 'Boss')$$, '42501',
  'not for AI connections', 'cl can''t rename a connection');
select t.refused($$select public.disconnect_ai((select id from aiw_ids where k = 'cl'))$$, '42501',
  'not for AI connections', '…or disconnect one');
select t.refused($$select public.me_conn()$$, '42501', 'permission denied for function me_conn', 'me_conn is internal');
select t.refused($$select public.not_ai()$$, '42501', 'permission denied for function not_ai', 'not_ai is internal');
reset role;
select t.is((select count(*) from aiw_res where k = 'push' and r = '{"results": [{"ok": false, "code": "42501"},
  {"ok": true, "count": 0}, {"ok": true, "count": 0}, {"ok": true, "count": 0}, {"ok": false, "code": "42501"},
  {"ok": true, "count": 0}, {"ok": true, "count": 0}]}'), 1, 'push_batch as cl: adds refused (42501), changes touch nothing');
select t.unchanged((select d from aiw_digest), 'cl''s calls changed nothing: P is still there, with all in it');
select t.is((select count(*) from public.members where user_id = :olive and space_id in (select id from public.spaces where personal)), 1,
  '…still personal, and still Olive''s');

-- ── "AIs can work here" ────────────────────────────────────────────────────────────────────────────────────────────
set role authenticated;
select t.person(:olive);
select t.refused($$select public.set_ai_allowed('aiwpersonal', true)$$, '42501', 'only for a shared Space',
  'P is Olive''s own: her AIs always see it, there''s nothing to turn on');
select t.refused($$select public.set_ai_allowed('aiwnowhere1', true)$$, '42501', 'only the owner can let AIs work here',
  'a Space that isn''t there');
select t.refused($$select public.set_ai_allowed('aiwshared01', null)$$, '22004', 'allowed must be true or false', 'null');
select t.refused($$update public.spaces set ai_allowed = true where id = 'aiwshared01'$$, '42501',
  'permission denied for table spaces', 'Olive can''t set it directly');
select t.refused($$insert into public.spaces (name, color, ai_allowed) values ('X', 't', true)$$, '42501',
  'permission denied for table spaces', '…or make a Space with it on');
select t.person(:ed);
select t.refused($$select public.set_ai_allowed('aiwshared01', true)$$, '42501', 'only the owner can let AIs work here',
  'Ed isn''t S''s owner');
select t.is((select count(*) from public.spaces where id = 'aiwshared01' and not ai_allowed), 1, 'Ed sees it''s off');
select t.ai(:ed, 'chatgpt-test');
select t.sees('aiwshared01', false, 'Ed''s AI sees none of S');
select t.person(:olive);
select public.set_ai_allowed('aiwshared01', true);
select public.set_ai_allowed('aiwshared01', true);
select t.person(:ed);
select t.is((select count(*) from public.spaces where id = 'aiwshared01' and ai_allowed), 1, 'Ed sees it turn on');
select t.is((select count(*) from public.activity where space_id = 'aiwshared01' and action = 'ai_allowed'
  and summary = 'AIs can work here' and actor_user = :olive and actor_conn is null and ref = '{"allowed": true}'), 1,
  '…and the log line saying so, once (turning it on again changes nothing)');
insert into aiw_pull select 'ed', public.pull('0');
insert into aiw_pull select 'ed whole', public.pull_whole('0');
select t.refused($$select public.set_ai_allowed('aiwshared01', false)$$, '42501', 'only the owner can let AIs work here',
  'Ed can''t turn it off either');
select t.ai(:ed, 'chatgpt-test');
select t.is((select count(*) from public.folders where space_id = 'aiwshared01'), 1, 'Ed''s AI sees S''s idea now: every member''s AIs');
select t.is((select count(*) from public.placements), 0, '…but not Olive''s placements (hers alone, as for Ed)');
reset role;
select t.is((select count(*) from aiw_pull, jsonb_array_elements(j->'spaces') s
  where k in ('ed', 'ed whole') and s->>'id' = 'aiwshared01' and (s->'ai_allowed')::boolean), 2,
  'Ed''s pulls carry it (a phone that doesn''t know the key ignores it)');
select t.is((select count(*) from aiw_pull, jsonb_array_elements(j->'spaces') s where k in ('ed', 'ed whole') and s ? 'shared_txid'), 0,
  '…and still no shared_txid');

-- cl, with S allowed.
set role authenticated;
select t.ai(:olive, 'claude-test');
select t.sees('aiwpersonal', true, 'S allowed: cl still sees all of P');
select t.sees('aiwshared01', true, '…and now all of S');
select t.is((select count(*) from public.invites), 0, '…and still no invites');
insert into aiw_pull select 'cl after', public.pull_whole('0');
insert into aiw_pull select 'cl after, old pull', public.pull('0');
reset role;
select t.is((select count(*) from aiw_pull, jsonb_array_elements(j->'folders') f
  where k = 'cl after' and f->>'id' in ('aiwfolderp1', 'aiwfolders1')), 2, 'cl''s pull_whole: P''s idea and S''s');
select t.is((select count(*) from aiw_pull, jsonb_array_elements(j->'spaces') s where k = 'cl after, old pull' and s->>'id' = 'aiwshared01'), 1,
  'cl''s pull: S');

-- ── Writing: cl can't, in P or S, though it can read both; Olive can (each undone) ─────────────────────────────────
-- Every write the API roles have a grant for, on every synced table, in both Spaces.
create temp table aiw_writes (k int primary key, stmt text);
grant select on aiw_writes to authenticated;
insert into aiw_writes values
  (1, $$insert into public.folders (id, space_id, title, created_at, touched_at) values ('aiwfolderx1', 'aiwpersonal', 'AI', 1, 1)$$),
  (2, $$insert into public.folders (id, space_id, title, created_at, touched_at) values ('aiwfolderx2', 'aiwshared01', 'AI', 1, 1)$$),
  (3, $$insert into public.folders (id, space_id, title, created_at, touched_at) values ('aiwfolderp1', 'aiwpersonal', 'AI', 1, 1)
       on conflict (space_id, id) do update set title = excluded.title$$),
  (4, $$update public.folders set title = 'AI was here' where id in ('aiwfolderp1', 'aiwfolders1')$$),
  (5, $$update public.folders set deleted_at = now() where space_id in ('aiwpersonal', 'aiwshared01')$$),
  (6, $$insert into public.blocks (id, space_id, folder_id, kind, body, position) values ('aiwblockx01', 'aiwshared01', 'aiwfolders1', 'text', 'AI', 2)$$),
  (7, $$update public.blocks set body = 'AI was here' where space_id in ('aiwpersonal', 'aiwshared01')$$),
  (8, $$insert into public.schedules (id, space_id, folder_id, recur) values ('aiwschedx01', 'aiwpersonal', 'aiwfolderp1', 'daily')$$),
  (9, $$update public.schedules set start_minute = 0 where space_id in ('aiwpersonal', 'aiwshared01')$$),
  (10, $$insert into public.occurrences (id, space_id, folder_id, date, start_minute, duration_minutes, origin, status)
        values ('aiwoccurx01', 'aiwshared01', 'aiwfolders1', '2026-12-23', 600, 30, 'user', 'planned')$$),
  (11, $$update public.occurrences set status = 'done' where space_id in ('aiwpersonal', 'aiwshared01')$$),
  (12, $$insert into public.placements (space_id, folder_id) values ('aiwshared01', 'aiwfolderp1')$$),
  (13, $$update public.placements set deleted_at = now() where space_id in ('aiwpersonal', 'aiwshared01')$$),
  (14, $$delete from public.placements where space_id in ('aiwpersonal', 'aiwshared01')$$),
  (15, $$insert into public.invites (space_id) values ('aiwshared01')$$),
  (16, $$delete from public.invites where space_id = 'aiwshared01'$$),
  (17, $$insert into public.spaces (name, color) values ('AI', 't')$$),
  (18, $$update public.spaces set name = 'AI was here' where id in ('aiwpersonal', 'aiwshared01')$$),
  (19, $$delete from public.spaces where id in ('aiwpersonal', 'aiwshared01')$$),
  (20, $$update public.members set display_name = 'AI' where space_id in ('aiwpersonal', 'aiwshared01')$$),
  (21, $$delete from public.members where space_id = 'aiwshared01' and user_id = '00000000-0000-0000-0000-0000000000a2'$$),
  -- With no filter the delete reads no column, so the rule against reading invites doesn't apply: only the rule
  -- against an AI deleting them stands between cl and S's invite (Olive, the owner, deletes it).
  (22, $$delete from public.invites$$);
delete from aiw_digest;
insert into aiw_digest select t.digest();
set role authenticated;
select t.ai(:olive, 'claude-test');
select t.no_write(stmt, 'cl, write ' || k) from aiw_writes order by k;
-- What no API role writes: the history, the log, connections.
select t.no_write(stmt, 'cl: ' || stmt) from (values ($$update public.history set old = '{}'$$), ($$delete from public.history$$),
  ($$insert into public.activity (user_id, action, summary) values ('00000000-0000-0000-0000-0000000000a1', 'x', 'x')$$),
  ($$update public.activity set summary = 'x'$$), ($$delete from public.activity$$),
  ($$update public.connections set revoked_at = now()$$)) as v (stmt);
reset role;
select t.unchanged((select d from aiw_digest), 'cl''s writes changed nothing');
set role authenticated;
select t.person(:olive);
select t.can_write(stmt, 'Olive, write ' || k) from aiw_writes order by k;
reset role;
select t.unchanged((select d from aiw_digest), 'Olive''s writes were each undone');
-- Content is never hard-deleted through the API (a delete is a tombstone), so there's no grant for it. Were one ever
-- added, an AI still couldn't delete: the rules hold on their own. (Tried in a transaction that's undone.)
begin;
grant delete on public.folders, public.blocks, public.schedules, public.occurrences to authenticated;
set role authenticated;
select t.ai(:olive, 'claude-test');
select t.no_write(format('delete from public.%I where space_id in (''aiwpersonal'', ''aiwshared01'')', tb), 'cl, given a delete grant: ' || tb)
  from (values ('occurrences'), ('schedules'), ('blocks'), ('folders')) as v (tb);
select t.person(:olive);
select t.can_write(format('delete from public.%I where space_id in (''aiwpersonal'', ''aiwshared01'')', tb), 'Olive, given one: ' || tb)
  from (values ('occurrences'), ('schedules'), ('blocks'), ('folders')) as v (tb);
rollback;
select t.unchanged((select d from aiw_digest), '…and the grant is gone again');
select t.is(has_table_privilege('authenticated', 'public.folders', 'delete')::int, 0, '…really gone');

-- ── A disconnected AI, or one never connected, reads nothing, though P and S are both open to Olive's AIs ─────────
set role authenticated;
select t.ai(:olive, 'old-client');
select t.sees_nothing('old (disconnected, its token still valid)');
select t.ai(:olive, 'chatgpt-test');
select t.sees_nothing('an app Olive never connected (Ed connected one with that client_id)');
select t.ai(:olive, 'claude-test');
select t.is((select count(*) from public.folders where id in ('aiwfolderp1', 'aiwfolders1')), 2, 'while cl, live, reads both');

-- ── Zed, an outsider ───────────────────────────────────────────────────────────────────────────────────────────────
select t.person(:zed);
select t.sees('aiwpersonal', false, 'Zed sees none of P');
select t.sees('aiwshared01', false, '…or of S');
select t.sees_nothing('Zed');
select t.ai(:zed, 'claude-test');
select t.refused($$select public.join_space((select code from aiw_codes), 'Zed''s AI')$$, '42501', 'not for AI connections',
  'an AI can''t redeem a good invite');
reset role;
select t.is((select count(*) from public.members where user_id = :zed), 0, '…Zed isn''t in S');
select t.is((select count(*) from public.invites i join aiw_codes c on c.code = i.code where i.used_at is null), 1,
  '…and the invite is unused');

-- ── Turning it off ─────────────────────────────────────────────────────────────────────────────────────────────────
set role authenticated;
select t.person(:olive);
select public.set_ai_allowed('aiwshared01', false);
select t.ai(:olive, 'claude-test');
select t.sees('aiwshared01', false, 'turned off: cl sees none of S again');
select t.sees('aiwpersonal', true, '…and still all of P');
reset role;
select t.is((select count(*) from public.activity where space_id = 'aiwshared01' and action = 'ai_allowed'
  and summary = 'AIs can no longer work here' and ref = '{"allowed": false}'), 1, '…logged');

-- ── Olive's own session keeps every right it had (the other test files check the rest) ─────────────────────────────
set role authenticated;
select t.person(:olive);
insert into public.folders (id, space_id, title, created_at, touched_at) values ('aiwfolderp2', 'aiwpersonal', 'New idea', 2, 2);
update public.folders set title = 'P idea, edited' where id = 'aiwfolderp1';
select t.is((select count(*) from jsonb_array_elements(public.pull_whole('0')->'folders') f
  where f->>'id' = 'aiwfolderp2' or (f->>'id' = 'aiwfolderp1' and f->>'title' = 'P idea, edited')), 2,
  'Olive adds and edits in P, and her pull_whole has both');

-- ── The activity log: append-only, for everyone ────────────────────────────────────────────────────────────────────
-- Olive's: P's line, S's line, S on and off, and old's disconnecting.
select t.is((select count(*) from public.activity), 5, 'Olive reads her log');
select t.refused($$update public.activity set summary = 'rewritten'$$, '42501', 'permission denied for table activity',
  'Olive can''t rewrite it');
select t.refused($$delete from public.activity$$, '42501', 'permission denied for table activity', '…or delete from it');
select t.refused($$insert into public.activity (user_id, action, summary) values ('00000000-0000-0000-0000-0000000000a1', 'x', 'x')$$,
  '42501', 'permission denied for table activity', '…or write to it');
select t.person(:ed);
select t.is((select count(*) from public.activity where space_id = 'aiwshared01'), 3, 'Ed reads S''s log');
select t.is((select count(*) from public.activity where space_id is distinct from 'aiwshared01'), 0, '…and none of Olive''s other rows');
reset role;
-- Not even the table's owner can change it: only a cascade can.
select t.refused($$delete from public.activity$$, '42501', 'the activity log can''t be changed', 'the database can''t delete from it');
select t.refused($$update public.activity set summary = 'rewritten'$$, '42501', 'the activity log can''t be changed', '…or rewrite it');
select t.refused($$update public.activity set actor_conn = null$$, '42501', 'the activity log can''t be changed',
  '…even the change a cascade may make, done directly');
select t.refused($$truncate public.activity$$, '42501', 'the activity log can''t be changed', '…or empty it');
-- From inside another trigger, where a cascade runs, an update still can't rewrite a row (it may only clear actor_conn).
create table t.poke (n integer);
create function t.rewrite_log() returns trigger language plpgsql as $$
begin
  update public.activity set summary = 'rewritten';
  return new;
end $$;
create trigger rewrite_log after insert on t.poke for each row execute function t.rewrite_log();
select t.refused($$insert into t.poke values (1)$$, '42501', 'the activity log can''t be changed',
  '…or rewrite it from inside another trigger');
-- The same app connecting after it was disconnected is a new connection.
set role authenticated;
select t.person(:olive);
insert into aiw_ids select 'old again', public.connect_ai('old-client', 'Old', 'local');
reset role;
select t.is((select count(*) from aiw_ids a, aiw_ids b, public.connections c
  where a.k = 'old' and b.k = 'old again' and a.id <> b.id and c.id = b.id and c.revoked_at is null), 1,
  'reconnecting a disconnected app: a new, live connection');
-- A connection is only ever deleted with its account; if one is, the log keeps its rows, naming no connection.
insert into public.activity (user_id, actor_conn, action, summary) select :olive, id, 'test', 'by old' from aiw_ids where k = 'old';
-- Nested in another trigger (where a cascade runs), a delete or the change a cascade makes still can't touch a row
-- while its Space, its person and its connection are all still there: only a real cascade gets through.
create table t.poke_with (stmt text);
create function t.run_stmt() returns trigger language plpgsql as $$
begin
  execute new.stmt;
  return new;
end $$;
create trigger run_stmt after insert on t.poke_with for each row execute function t.run_stmt();
select t.refused($$insert into t.poke_with values ('delete from public.activity where space_id = ''aiwpersonal''')$$, '42501',
  'the activity log can''t be changed', 'from inside a trigger: no deleting rows of a Space that''s still there');
select t.refused($$insert into t.poke_with values ('delete from public.activity where space_id is null')$$, '42501',
  'the activity log can''t be changed', '…or a person''s own rows while they''re still there');
select t.refused($$insert into t.poke_with values ('update public.activity set actor_conn = null where summary = ''by old''')$$,
  '42501', 'the activity log can''t be changed', '…or clearing a connection that''s still there');
select t.is((select count(*) from public.activity where summary = 'by old' and actor_conn is not null), 1, '…it''s all still there');
delete from public.connections where id = (select id from aiw_ids where k = 'old');
select t.is((select count(*) from public.activity where summary = 'by old' and actor_conn is null), 1,
  'deleting a connection: its log rows stay, naming none');
-- Deleting a Space takes its log with it: turning whole-Budge sync off deletes P...
select t.is((select count(*) from public.activity where space_id = 'aiwpersonal'), 1, 'P has a log row');
set role authenticated;
select t.person(:olive);
select public.disable_whole();
reset role;
select t.is((select count(*) from public.spaces where id = 'aiwpersonal'), 0, 'Olive''s disable_whole still deletes P');
select t.is((select count(*) from public.activity where space_id = 'aiwpersonal'), 0, '…and its log');
-- ...and stopping sharing deletes S.
select t.is((select count(*) from public.activity where space_id = 'aiwshared01'), 3, 'S has log rows');
set role authenticated;
select t.person(:olive);
delete from public.spaces where id = 'aiwshared01';
reset role;
select t.is((select count(*) from public.spaces where id = 'aiwshared01'), 0, 'Olive stops sharing S');
select t.is((select count(*) from public.activity where space_id = 'aiwshared01'), 0, '…and its log goes with it');

-- ── Holding tasks: claims that run out, handoffs, pings, inboxes ───────────────────────────────────────────────────
-- Olive's own Space T with ideas A to E; she's "Olive" there. Her AIs: cl (Claude) and gp (GPT, connected now).
-- The whole log as it is now, and later as these calls leave it: not one row of it may change after.
create function t.log_upto(n bigint) returns text language sql security definer as $$
  select md5(coalesce(string_agg(to_jsonb(a)::text, ',' order by a.id), '')) from public.activity a where a.id <= n
$$;
create temp table aiw_log (k text primary key, upto bigint, d text);
insert into aiw_log select 'start', max(id), t.log_upto(max(id)) from public.activity;
set role authenticated;
select t.person(:olive);
insert into aiw_ids select 'gp', public.connect_ai('gpt-test', 'GPT', 'chatgpt');
reset role;
select t.person(:olive);
insert into public.spaces (id, name, color, personal) values ('aiwtasks001', 'T', 't', true);
update public.members set display_name = 'Olive' where space_id = 'aiwtasks001' and user_id = :olive;
insert into public.folders (id, space_id, title, created_at, touched_at) values
  ('aiwtaska001', 'aiwtasks001', 'A', 1, 1), ('aiwtaskb001', 'aiwtasks001', 'B', 1, 1),
  ('aiwtaskc001', 'aiwtasks001', 'C', 1, 1), ('aiwtaskd001', 'aiwtasks001', 'D', 1, 1),
  ('aiwtaske001', 'aiwtasks001', 'E', 1, 1), ('aiwtaskf001', 'aiwtasks001', 'F', 1, 1);
create temp table aiw_at (k text primary key, at timestamptz);

-- cl claims A: it's cl's for 30 minutes.
set role authenticated;
select t.ai(:olive, 'claude-test');
insert into aiw_res select 'claim A', public.ai_claim('aiwtaska001');
reset role;
select t.is((select count(*) from public.work w, aiw_ids i where i.k = 'cl' and w.space_id = 'aiwtasks001'
  and w.folder_id = 'aiwtaska001' and w.state = 'claimed' and w.holder_user = :olive and w.holder_conn = i.id
  and w.claim_expires_at between now() + interval '30 minutes' - interval '5 seconds'
    and now() + interval '30 minutes' + interval '5 seconds'
  and w.expired_at is null), 1, 'cl claims A: it''s cl''s for 30 minutes');
select t.is((select count(*) from aiw_res r, aiw_ids i where r.k = 'claim A' and i.k = 'cl' and r.r->>'state' = 'claimed'
  and r.r->>'holder_conn' = i.id::text and r.r->>'folder_id' = 'aiwtaska001'), 1, '…and gets the work row back');
select t.is((select count(*) from public.activity a, aiw_ids i where i.k = 'cl' and a.actor_conn = i.id and a.action = 'claim'
  and a.user_id = :olive and a.actor_user = :olive and a.space_id = 'aiwtasks001' and a.folder_id = 'aiwtaska001'
  and a.summary = 'Claude claimed this'), 1, '…logged, naming cl by its connection');
-- Claiming again renews it, from now, and isn't logged; when it started stays.
update public.work set claim_expires_at = now() + interval '5 minutes', since = since - interval '25 minutes'
  where folder_id = 'aiwtaska001';
insert into aiw_at select 'A since', since from public.work where folder_id = 'aiwtaska001';
set role authenticated;
select t.ai(:olive, 'claude-test');
select public.ai_claim('aiwtaska001');
reset role;
select t.is((select count(*) from public.work w, aiw_at s where s.k = 'A since' and w.folder_id = 'aiwtaska001' and w.since = s.at
  and w.claim_expires_at between now() + interval '30 minutes' - interval '5 seconds'
    and now() + interval '30 minutes' + interval '5 seconds'), 1, 'claiming again renews it for 30 minutes; since stays');
select t.is((select count(*) from public.activity where action = 'claim' and folder_id = 'aiwtaska001'), 1, '…and logs nothing new');
-- Nobody else takes it while it's live; an idea the caller can't see isn't there for it.
set role authenticated;
select t.ai(:olive, 'gpt-test');
select t.refused($$select public.ai_claim('aiwtaska001')$$, 'P0001', 'Claude is on this', 'gp can''t claim A while cl''s claim is live');
select t.refused($$select public.ai_claim('aiwnoidea01')$$, 'P0002', 'no such idea', 'an idea that isn''t there');
select t.ai(:ed, 'chatgpt-test');
select t.refused($$select public.ai_claim('aiwtaska001')$$, 'P0002', 'no such idea', 'Ed''s AI: A isn''t there for it');
select t.person(:zed);
select t.refused($$select public.ai_claim('aiwtaska001')$$, 'P0002', 'no such idea', '…nor for Zed');
reset role;

-- A claim runs out: the next call, anyone's, drops it back to open with nobody on it, and logs it.
set role authenticated;
select t.ai(:olive, 'claude-test');
select public.ai_claim('aiwtaske001');
select public.ai_claim('aiwtaskd001');
reset role;
update public.work set claim_expires_at = now() - interval '1 second' where folder_id = 'aiwtaske001';
set role authenticated;
select t.ai(:olive, 'claude-test');
select public.ai_claim('aiwtaskd001');
reset role;
select t.is((select count(*) from public.work where folder_id = 'aiwtaske001' and state = 'open' and holder_user is null
  and holder_conn is null and claim_expires_at is null and expired_at > now() - interval '5 seconds'
  and since > now() - interval '5 seconds'), 1, 'cl''s claim on E ran out: open, nobody on it since now, marked expired');
select t.is((select count(*) from public.activity a, aiw_ids i where i.k = 'cl' and a.action = 'claim_ran_out'
  and a.summary = 'Claude''s claim ran out' and a.space_id = 'aiwtasks001' and a.folder_id = 'aiwtaske001'
  and a.user_id = :olive and a.actor_user is null and a.actor_conn is null and a.ref = jsonb_build_object('connection', i.id)), 1,
  '…logged: "Claude''s claim ran out", done by nobody');
-- cl's claim on A runs out too: then gp's claim works.
update public.work set claim_expires_at = now() - interval '1 second' where folder_id = 'aiwtaska001';
set role authenticated;
select t.ai(:olive, 'gpt-test');
insert into aiw_res select 'gp claims A', public.ai_claim('aiwtaska001');
reset role;
select t.is((select count(*) from public.work w, aiw_ids i, aiw_at s where i.k = 'gp' and s.k = 'A since'
  and w.folder_id = 'aiwtaska001' and w.state = 'claimed' and w.holder_user = :olive and w.holder_conn = i.id
  and w.expired_at is null and w.since > s.at), 1, 'A''s claim ran out, and gp''s claim succeeds (a new one)');
select t.is((select count(*) from public.activity where action = 'claim_ran_out' and folder_id = 'aiwtaska001'
  and summary = 'Claude''s claim ran out'), 1, '…the log has "Claude''s claim ran out"');
select t.is((select count(*) from public.activity where action = 'claim' and folder_id = 'aiwtaska001' and summary = 'GPT claimed this'), 1,
  '…and gp''s claim');

-- Letting go, and handing on.
set role authenticated;
select t.ai(:olive, 'claude-test');
select t.refused($$select public.ai_hand_off('aiwtaska001', 'Take it')$$, 'P0001', 'GPT is on this', 'cl can''t hand A on while gp has it');
select t.refused($$select public.ai_release('aiwtaska001')$$, 'P0001', 'GPT is on this', '…or let it go');
select t.ai(:olive, 'gpt-test');
select public.ai_release('aiwtaska001', '  Draft is in the notes  ');
select t.refused($$select public.ai_release('aiwtaska001')$$, 'P0001', 'nobody is on this', 'letting go again: nobody holds it');
reset role;
select t.is((select count(*) from public.work where folder_id = 'aiwtaska001' and state = 'open' and holder_user is null
  and holder_conn is null and claim_expires_at is null and since > now() - interval '5 seconds'), 1, 'gp lets A go: open, nobody on it');
select t.is((select count(*) from public.activity a, aiw_ids i where i.k = 'gp' and a.actor_conn = i.id and a.action = 'release'
  and a.folder_id = 'aiwtaska001' and a.summary = 'GPT let this go: Draft is in the notes'), 1, '…logged, with its note');
-- cl hands A (nobody on it) to Olive with a message: it waits on her, and her inbox has it. cl pings gp twice.
set role authenticated;
select t.ai(:olive, 'claude-test');
select public.ai_hand_off('aiwtaska001', 'Need your OK on the draft');
insert into aiw_ids select 'ping gp', public.ai_ping('Can you check the numbers?', (select id from aiw_ids where k = 'gp'));
insert into aiw_ids select 'ping gp B', public.ai_ping('About B', (select id from aiw_ids where k = 'gp'), 'aiwtaskb001');
reset role;
insert into aiw_ids select 'to olive', id from public.inbox where to_conn is null and folder_id = 'aiwtaska001';
select t.is((select count(*) from public.work where folder_id = 'aiwtaska001' and state = 'waiting' and holder_user = :olive
  and holder_conn is null and claim_expires_at is null and since > now() - interval '5 seconds'), 1,
  'cl hands A to Olive: waiting on her, with no end');
select t.is((select count(*) from public.inbox n, aiw_ids i where i.k = 'cl' and n.user_id = :olive and n.to_conn is null
  and n.from_user = :olive and n.from_conn = i.id and n.space_id = 'aiwtasks001' and n.folder_id = 'aiwtaska001'
  and n.message = 'Need your OK on the draft' and n.read_at is null and n.done_at is null), 1, '…and her inbox has the message');
select t.is((select count(*) from public.activity a, aiw_ids n where n.k = 'to olive' and a.action = 'hand_off'
  and a.folder_id = 'aiwtaska001' and a.summary = 'Claude handed this to Olive' and a.ref->>'inbox_id' = n.id::text), 1,
  '…logged (the message stays in her inbox, out of the log)');
select t.is((select count(*) from public.inbox n, aiw_ids p, aiw_ids g where p.k = 'ping gp' and g.k = 'gp' and n.id = p.id
  and n.user_id = :olive and n.to_conn = g.id and n.space_id is null and n.folder_id is null
  and n.message = 'Can you check the numbers?'), 1, 'cl pings gp');
select t.is((select count(*) from public.activity a, aiw_ids p where p.k = 'ping gp' and a.action = 'ping' and a.space_id is null
  and a.folder_id is null and a.user_id = :olive and a.summary = 'Claude pinged GPT'
  and a.ref = jsonb_build_object('inbox_id', p.id)), 1, '…logged in Olive''s own log, by its inbox id');
select t.is((select count(*) from public.activity a, aiw_ids p where p.k = 'ping gp B' and a.action = 'ping'
  and a.space_id = 'aiwtasks001' and a.folder_id = 'aiwtaskb001' and a.ref = jsonb_build_object('inbox_id', p.id)), 1,
  '…and the ping about B in T''s log, about B');
-- Each inbox is its reader's own: an AI reads only what's addressed to it; the person reads her whole inbox system.
set role authenticated;
select t.ai(:olive, 'claude-test');
select t.is((select count(*) from public.inbox), 0, 'cl reads no inbox: not Olive''s, not gp''s');
select t.ai(:olive, 'gpt-test');
select t.is((select count(*) from public.inbox), 2, 'gp reads its two pings');
select t.is((select count(*) from public.inbox where to_conn is null), 0, '…and nothing of Olive''s');
select t.person(:olive);
select t.is((select count(*) from public.inbox), 3, 'Olive reads hers and her AIs''');
select t.person(:ed);
select t.is((select count(*) from public.inbox), 0, 'Ed reads none of it');
select t.ai(:ed, 'chatgpt-test');
select t.is((select count(*) from public.inbox), 0, '…nor does his AI');
-- Marking read and done: only what's addressed to the caller.
select t.ai(:olive, 'gpt-test');
select public.ai_mark_read((select id from aiw_ids where k = 'ping gp'));
select public.ai_mark_done((select id from aiw_ids where k = 'ping gp B'));
select t.refused($$select public.ai_mark_read((select id from aiw_ids where k = 'to olive'))$$, 'P0002', 'no such message',
  'gp can''t mark Olive''s message');
select t.ai(:olive, 'claude-test');
select t.refused($$select public.ai_mark_done((select id from aiw_ids where k = 'ping gp'))$$, 'P0002', 'no such message',
  'cl can''t mark gp''s');
select t.person(:olive);
select t.refused($$select public.ai_mark_read((select id from aiw_ids where k = 'ping gp'))$$, 'P0002', 'no such message',
  'Olive reads gp''s inbox, but what''s addressed to gp is gp''s to mark');
select public.ai_mark_done((select id from aiw_ids where k = 'to olive'));
select t.person(:ed);
select t.refused($$select public.ai_mark_done((select id from aiw_ids where k = 'to olive'))$$, 'P0002', 'no such message',
  'Ed can''t mark Olive''s');
reset role;
select t.is((select count(*) from public.inbox n, aiw_ids p where p.k = 'ping gp' and n.id = p.id and n.read_at is not null
  and n.done_at is null), 1, 'gp''s ping: read');
select t.is((select count(*) from public.inbox n, aiw_ids p where p.k = 'ping gp B' and n.id = p.id and n.read_at is not null
  and n.done_at is not null), 1, '…the other: done, and so read');
select t.is((select count(*) from public.inbox n, aiw_ids p where p.k = 'to olive' and n.id = p.id and n.done_at is not null), 1,
  'Olive''s: done');

-- Olive takes A (it waits on her). A person's hold never runs out: cl can't take it, even two hours on.
set role authenticated;
select t.person(:olive);
select public.ai_claim('aiwtaska001');
reset role;
select t.is((select count(*) from public.work where folder_id = 'aiwtaska001' and state = 'claimed' and holder_user = :olive
  and holder_conn is null and claim_expires_at is null), 1, 'Olive claims A: hers, with no end');
set role authenticated;
select t.ai(:olive, 'claude-test');
select t.refused($$select public.ai_claim('aiwtaska001')$$, 'P0001', 'Olive is on this', 'cl can''t take it from her');
reset role;
-- Two hours on: every time on the row moves back two hours.
update public.work set since = since - interval '2 hours', updated_at = updated_at - interval '2 hours',
  claim_expires_at = claim_expires_at - interval '2 hours' where folder_id = 'aiwtaska001';
set role authenticated;
select t.ai(:olive, 'claude-test');
select t.refused($$select public.ai_claim('aiwtaska001')$$, 'P0001', 'Olive is on this', '…nor two hours on');
select t.person(:olive);
select public.ai_claim('aiwtaska001');
reset role;
select t.is((select count(*) from public.work where folder_id = 'aiwtaska001' and state = 'claimed' and holder_user = :olive
  and holder_conn is null and claim_expires_at is null and expired_at is null), 1, '…her hold didn''t run out');
select t.is((select count(*) from public.activity where action = 'claim' and folder_id = 'aiwtaska001' and actor_user = :olive
  and actor_conn is null and summary = 'Olive claimed this'), 1, '…logged once (her second claim renewed it), naming her as she is in T');

-- Whom an AI may address: its person, or another live connection of hers. A message is 1 to 2,000 characters.
set role authenticated;
select t.ai(:olive, 'claude-test');
select t.refused($$select public.ai_hand_off('aiwtaskd001', 'Yours', (select id from aiw_ids where k = 'ed'))$$, '22023',
  'no such connection', 'cl can''t hand D to Ed''s AI');
select t.refused($$select public.ai_ping('Hi', (select id from aiw_ids where k = 'ed'))$$, '22023', 'no such connection',
  '…or ping it');
select t.refused($$select public.ai_hand_off('aiwtaskd001', 'Yours', gen_random_uuid())$$, '22023', 'no such connection',
  '…or hand it to one that isn''t there');
select t.refused($$select public.ai_hand_off('aiwtaskd001', repeat('x', 2001))$$, '22023', 'a message is 1 to 2,000 characters',
  'a 2,001-character handoff message');
select t.refused($$select public.ai_ping(repeat('x', 2001))$$, '22023', 'a message is 1 to 2,000 characters', '…or ping');
select t.refused($$select public.ai_ping('   ')$$, '22023', 'a message is 1 to 2,000 characters', '…or a blank one');
select t.refused($$select public.ai_ping(null)$$, '22023', 'a message is 1 to 2,000 characters', '…or none');
select t.refused($$select public.ai_ping('About it', null, 'aiwnoidea01')$$, 'P0002', 'no such idea',
  'a ping about an idea the AI can''t see');
insert into aiw_ids select 'ping 2000', public.ai_ping(repeat('y', 2000));
reset role;
select t.is((select count(*) from public.inbox n, aiw_ids p where p.k = 'ping 2000' and n.id = p.id and length(n.message) = 2000
  and n.to_conn is null), 1, '2,000 characters is fine (a ping to Olive)');
select t.is((select count(*) from public.work w, aiw_ids i where i.k = 'cl' and w.folder_id = 'aiwtaskd001' and w.state = 'claimed'
  and w.holder_conn = i.id), 1, 'the refused handoffs changed nothing: D is still cl''s');

-- An idea that moves to another Space of hers leaves its work row behind: a work row never moves. Held where its idea
-- no longer is (its row there is a tombstone), it's freed by the next call, and the idea starts fresh where it is now.
select t.person(:olive);
insert into public.spaces (id, name, color, personal) values ('aiwtasksu01', 'U', 't', true);
insert into public.folders (id, space_id, title, created_at, touched_at) values ('aiwtaskm001', 'aiwtasks001', 'M', 1, 1);
set role authenticated;
select t.ai(:olive, 'claude-test');
select public.ai_claim('aiwtaskm001');
select t.person(:olive);
insert into public.folders (id, space_id, title, created_at, touched_at) values ('aiwtaskm001', 'aiwtasksu01', 'M', 1, 1);
update public.folders set deleted_at = now() where space_id = 'aiwtasks001' and id = 'aiwtaskm001';
select t.ai(:olive, 'claude-test');
select public.ai_claim('aiwtaskm001');
reset role;
select t.is((select count(*) from public.work w, aiw_ids i where i.k = 'cl' and w.folder_id = 'aiwtaskm001'
  and w.space_id = 'aiwtasksu01' and w.state = 'claimed' and w.holder_conn = i.id and w.since > now() - interval '5 seconds'), 1,
  'M moved to U: a work row of its own there, cl''s new claim');
select t.is((select count(*) from public.work where folder_id = 'aiwtaskm001' and space_id = 'aiwtasks001' and state = 'open'
  and holder_user is null and holder_conn is null and claim_expires_at is null), 1, '…its row in T stays in T, freed');
select t.is((select count(*) from public.activity a, aiw_ids i where i.k = 'cl' and a.folder_id = 'aiwtaskm001'
  and a.space_id = 'aiwtasks001' and a.action = 'dropped' and a.actor_user is null and a.actor_conn is null
  and a.summary = 'Claude can''t work here any more: the idea left this Space, so nobody is on this'
  and a.ref = jsonb_build_object('user', :olive, 'connection', i.id)), 1, '…logged in T, saying the idea left');
select t.is((select count(*) from public.activity where folder_id = 'aiwtaskm001' and action = 'claim' and space_id = 'aiwtasksu01'
  and summary = 'Claude claimed this'), 1, '…and the claim in U is a new one, logged there');
-- Someone else's idea with the same id doesn't take it: Ed makes one in a Space of his own.
select t.person(:ed);
insert into public.spaces (id, name, color, personal) values ('aiwedspace1', 'E', 't', true);
insert into public.folders (id, space_id, title, created_at, touched_at) values ('aiwtaskm001', 'aiwedspace1', 'Not M', 1, 1);
set role authenticated;
select t.person(:ed);
select public.ai_claim('aiwtaskm001');
reset role;
select t.is((select count(*) from public.work where folder_id = 'aiwtaskm001' and space_id = 'aiwtasksu01' and state = 'claimed'), 1,
  'Ed''s idea with M''s id: M''s work row stays where it is');
select t.is((select count(*) from public.work where folder_id = 'aiwtaskm001' and space_id = 'aiwedspace1' and holder_user = :ed
  and holder_conn is null), 1, '…and Ed''s gets one of its own');

-- Only the functions write work and inboxes. Who reads work: whoever may read its Space.
set role authenticated;
select t.ai(:olive, 'claude-test');
select t.refused($$update public.work set state = 'open'$$, '42501', 'permission denied for table work', 'cl can''t change work');
select t.refused($$insert into public.work (space_id, folder_id, state) values ('aiwtasks001', 'aiwtaskb001', 'open')$$, '42501',
  'permission denied for table work', '…or add to it');
select t.refused($$update public.inbox set read_at = now()$$, '42501', 'permission denied for table inbox', '…or change an inbox');
select t.is((select count(*) from public.work where space_id = 'aiwtasks001'), t.truth('work', 'aiwtasks001'), 'cl reads T''s work');
select t.person(:olive);
select t.refused($$delete from public.work$$, '42501', 'permission denied for table work', 'nor can Olive: no deleting work');
select t.refused($$delete from public.inbox$$, '42501', 'permission denied for table inbox', '…or inbox items');
select t.refused($$insert into public.inbox (user_id, message) values ('00000000-0000-0000-0000-0000000000a1', 'x')$$, '42501',
  'permission denied for table inbox', '…or adding one directly');
select t.person(:ed);
select t.is((select count(*) from public.work where space_id <> 'aiwedspace1'), 0, 'Ed reads no work of Olive''s');
reset role;
select t.is(t.truth('work', 'aiwtasks001'), 4, 'T''s tasks: A, D and E, and M''s row from before it moved');
select t.is((select count(*) from public.work where folder_id = 'aiwtaskb001'), 0, '…a ping about B didn''t make it one');

-- An old token never works again. The same app, disconnected and connected again, is a new connection under the same
-- client_id, so a token issued before the disconnect would name it too: it reads nothing and does nothing. A token
-- issued after the reconnect works; one with no issue time, or a bad one, counts as old.
set role authenticated;
select t.person(:olive);
insert into aiw_ids select 'tok', public.connect_ai('tok-test', 'Tok', 'other');
select public.disconnect_ai((select id from aiw_ids where k = 'tok'));
reset role;
-- The person connects the app again a while later (here: the disconnect moves ten seconds back).
update public.connections c set revoked_at = revoked_at - interval '10 seconds' from aiw_ids i where i.k = 'tok' and c.id = i.id;
set role authenticated;
select t.person(:olive);
insert into aiw_ids select 'tok again', public.connect_ai('tok-test', 'Tok', 'other');
reset role;
select floor(extract(epoch from c.revoked_at))::bigint as tok_revoked from public.connections c, aiw_ids i
  where i.k = 'tok' and c.id = i.id \gset
set role authenticated;
select t.ai_iat(:olive, 'tok-test', to_jsonb(:tok_revoked - 60));
select t.sees_nothing('a token issued before the disconnect, after the app connected again');
select t.refused($$select public.ai_ping('Still here')$$, '42501', 'this AI isn''t connected', '…and its calls are refused');
select t.ai(:olive, 'tok-test');
select t.sees_nothing('…a token with no iat counts as old');
select t.ai_iat(:olive, 'tok-test', to_jsonb((:tok_revoked + 1)::text));
select t.sees_nothing('…and one with a bad iat: a string');
select t.ai_iat(:olive, 'tok-test', '-5');
select t.sees_nothing('…negative');
select t.ai_iat(:olive, 'tok-test', '1e15');
select t.sees_nothing('…out of range');
select t.ai_iat(:olive, 'tok-test', 'null');
select t.sees_nothing('…null');
-- Issued after the disconnect, though before the new connection was made (the app's sign-in gets its token, then
-- the connection is recorded): it works.
select t.ai_iat(:olive, 'tok-test', to_jsonb(:tok_revoked + 1));
select t.is((select count(*) from public.folders where space_id = 'aiwtasks001'), t.truth('folders', 'aiwtasks001'),
  'a token issued after the disconnect works: it reads T');
insert into aiw_ids select 'tok ping', public.ai_ping('Back again');
reset role;
select t.is((select count(*) from public.inbox n, aiw_ids p, aiw_ids c where p.k = 'tok ping' and c.k = 'tok again'
  and n.id = p.id and n.from_conn = c.id), 1, '…and acts as the new connection');

-- Who reads a Space's log: its members, from when they joined, and always their own rows; an AI as its person. Olive's
-- AI works in G while it's hers alone; then she shares it and Ed joins: he never sees what came before, which could
-- name ideas deleted since.
select t.person(:olive);
insert into public.spaces (id, name, color, personal) values ('aiwgrows001', 'G', 't', true);
insert into public.folders (id, space_id, title, created_at, touched_at) values ('aiwgrowf001', 'aiwgrows001', 'G idea', 1, 1);
set role authenticated;
select t.ai(:olive, 'claude-test');
select public.ai_claim('aiwgrowf001');
select t.person(:olive);
select public.share_personal('aiwgrows001');
insert into public.invites (space_id) values ('aiwgrows001');
reset role;
create temp table aiw_gcode as select code from public.invites where space_id = 'aiwgrows001';
grant select on aiw_gcode to authenticated;
select t.is(t.truth('activity', 'aiwgrows001'), 1, 'G''s log has cl''s claim from before');
set role authenticated;
select t.person(:ed);
select public.join_space((select code from aiw_gcode), 'Ed');
select t.is((select count(*) from public.activity where space_id = 'aiwgrows001'), 0, 'Ed joins G: none of its log from before');
select t.person(:olive);
select public.set_ai_allowed('aiwgrows001', true);
select t.ai(:olive, 'claude-test');
select public.ai_release('aiwgrowf001');
select t.person(:ed);
select t.is((select count(*) from public.activity where space_id = 'aiwgrows001'), 2,
  '…but what came after: AIs let in, cl letting go');
select t.ai(:ed, 'chatgpt-test');
select t.is((select count(*) from public.activity where space_id = 'aiwgrows001'), 2, 'Ed''s AI goes by Ed''s join');
select t.ai(:olive, 'claude-test');
select t.is((select count(*) from public.activity where space_id = 'aiwgrows001'), 3, 'Olive''s AI reads all of it');
select t.person(:olive);
select t.is((select count(*) from public.activity where space_id = 'aiwgrows001'), 3, '…as Olive does');
-- Ed's own rows he always reads: he takes G's idea and lets it go, leaves, and while he's out cl claims it. Back in,
-- he reads his two rows from before, and nothing from while he was out.
select t.person(:ed);
select public.ai_claim('aiwgrowf001');
select public.ai_release('aiwgrowf001');
delete from public.members where space_id = 'aiwgrows001' and user_id = :ed;
select t.ai(:olive, 'claude-test');
select public.ai_claim('aiwgrowf001');
select t.person(:olive);
insert into public.invites (space_id) values ('aiwgrows001');
reset role;
delete from aiw_gcode;
insert into aiw_gcode select code from public.invites where space_id = 'aiwgrows001' and used_at is null;
set role authenticated;
select t.person(:ed);
select public.join_space((select code from aiw_gcode), 'Ed');
select t.is((select count(*) from public.activity where space_id = 'aiwgrows001'), 2,
  'Ed back in G: his own two rows, nothing from while he was out');
select t.is((select count(*) from public.activity where space_id = 'aiwgrows001' and summary in ('Ed claimed this', 'Ed let this go')), 2,
  '…named as he is in G');
-- A Space shared again starts closed to AIs, and its owner chooses again: G was open to them; Ed leaves, G is Olive's
-- alone again, then she shares it once more.
delete from public.members where space_id = 'aiwgrows001' and user_id = :ed;
select t.person(:olive);
update public.spaces set personal = true where id = 'aiwgrows001';
reset role;
select t.is((select count(*) from public.spaces where id = 'aiwgrows001' and personal and ai_allowed), 1,
  'G is Olive''s alone again, still marked open to AIs');
set role authenticated;
select t.person(:olive);
select public.share_personal('aiwgrows001');
select t.ai(:olive, 'claude-test');
select t.is((select count(*) from public.folders where space_id = 'aiwgrows001'), 0, 'shared again: cl sees none of G');
reset role;
select t.is((select count(*) from public.spaces where id = 'aiwgrows001' and not personal and not ai_allowed), 1,
  '…AIs can''t work there until Olive chooses again');

-- ── A task is named by its Space and its idea ──────────────────────────────────────────────────────────────────────
-- R: a Space Olive shares with Ed and Zed, AIs allowed. Ids are the phones' to choose, so one id can be live in two
-- Spaces at once: Olive moves X out of R into T, her own; then Ed brings R's old row of it back to life (he's in R, so
-- it's his to edit). Told only the idea, an AI must not be left to pick one: it would act, and log, where it shouldn't.
select t.person(:olive);
insert into public.spaces (id, name, color) values ('aiwrshare01', 'R', 't');
insert into public.members (space_id, user_id, role, display_name) values ('aiwrshare01', :ed, 'editor', 'Ed'),
  ('aiwrshare01', :zed, 'editor', 'Zed');
update public.members set display_name = 'Olive' where space_id = 'aiwrshare01' and user_id = :olive;
insert into public.folders (id, space_id, title, created_at, touched_at) values
  ('aiwprobex01', 'aiwrshare01', 'X', 1, 1), ('aiwrtasky01', 'aiwrshare01', 'Y', 1, 1),
  ('aiwrtaskv01', 'aiwrshare01', 'V', 1, 1), ('aiwrtaskz01', 'aiwrshare01', 'Z', 1, 1),
  ('aiwrtaskz02', 'aiwrshare01', 'Z2', 1, 1), ('aiwrtaskz03', 'aiwrshare01', 'Z3', 1, 1),
  ('aiwrtaskk01', 'aiwrshare01', 'K1', 1, 1), ('aiwrtaskk02', 'aiwrshare01', 'K2', 1, 1),
  ('aiwrtaskw01', 'aiwrshare01', 'W', 1, 1), ('aiwrtasky02', 'aiwrshare01', 'Y2', 1, 1),
  ('aiwrtaskz04', 'aiwrshare01', 'Z4', 1, 1);
set role authenticated;
select t.person(:olive);
select public.set_ai_allowed('aiwrshare01', true);
insert into public.folders (id, space_id, title, created_at, touched_at) values ('aiwprobex01', 'aiwtasks001', 'X', 1, 1);
update public.folders set deleted_at = now() where space_id = 'aiwrshare01' and id = 'aiwprobex01';
select t.person(:ed);
update public.folders set deleted_at = null where space_id = 'aiwrshare01' and id = 'aiwprobex01';
-- Told only X, cl is refused, whatever it asks.
select t.ai(:olive, 'claude-test');
select t.refused(stmt, '22023', 'this idea is in more than one Space, so say which', 'X is live in R and in T: ' || stmt)
  from (values ($$select public.ai_claim('aiwprobex01')$$), ($$select public.ai_release('aiwprobex01', 'A note')$$),
    ($$select public.ai_hand_off('aiwprobex01', 'Yours')$$), ($$select public.ai_ping('About X', null, 'aiwprobex01')$$)) as v (stmt);
-- Told T, it acts in T.
insert into aiw_res select 'claim X in T', public.ai_claim('aiwprobex01', 'aiwtasks001');
insert into aiw_ids select 'ping X', public.ai_ping('About X', null, 'aiwprobex01', 'aiwtasks001');
select public.ai_release('aiwprobex01', 'Done with X', 'aiwtasks001');
select t.refused($$select public.ai_claim('aiwprobex01', 'aiwnowhere1')$$, 'P0002', 'no such idea', 'told a Space that isn''t there');
select t.refused($$select public.ai_claim('aiwtaska001', 'aiwrshare01')$$, 'P0002', 'no such idea',
  '…or one the idea isn''t in');
reset role;
select t.is((select count(*) from aiw_res where k = 'claim X in T' and r->>'space_id' = 'aiwtasks001'), 1, 'told T: the claim is in T');
select t.is((select count(*) from public.activity where folder_id = 'aiwprobex01' and space_id = 'aiwtasks001'
  and action in ('claim', 'ping', 'release')), 3, '…and so are its log lines');
select t.is((select count(*) from public.inbox n, aiw_ids p where p.k = 'ping X' and n.id = p.id and n.space_id = 'aiwtasks001'), 1,
  '…and the ping names T');
select t.is((select count(*) from public.activity where folder_id = 'aiwprobex01' and space_id = 'aiwrshare01'), 0,
  'nothing about X is logged in R');
select t.is((select count(*) from public.work where folder_id = 'aiwprobex01' and space_id = 'aiwrshare01'), 0, '…or held there');
set role authenticated;
select t.person(:ed);
select t.is((select count(*) from public.activity where folder_id = 'aiwprobex01'), 0, 'Ed reads nothing about X');
reset role;

-- ── No hold is ever stuck where nobody can free it ─────────────────────────────────────────────────────────────────
-- Every call first frees each hold whose holder can't work in its Space any more. G was shared again, so it's closed to
-- AIs: cl's hold there (it claimed G's idea while G was Olive's alone) went with the calls above, and Olive can take it.
select t.is((select count(*) from public.work where folder_id = 'aiwgrowf001' and state = 'open' and holder_user is null
  and holder_conn is null), 1, 'G shared again: cl''s hold there is gone');
select t.is((select count(*) from public.activity a, aiw_ids i where i.k = 'cl' and a.space_id = 'aiwgrows001'
  and a.folder_id = 'aiwgrowf001' and a.action = 'dropped' and a.actor_user is null and a.actor_conn is null
  and a.summary = 'Claude can''t work here any more, so nobody is on this'
  and a.ref = jsonb_build_object('user', :olive, 'connection', i.id)), 1, '…logged in G');
set role authenticated;
select t.person(:olive);
select public.ai_claim('aiwgrowf001');
reset role;
select t.is((select count(*) from public.work where folder_id = 'aiwgrowf001' and state = 'claimed' and holder_user = :olive
  and holder_conn is null), 1, '…and Olive takes it');
-- A person may take over, or let go of, what their own AI holds. No other person may, and no AI.
set role authenticated;
select t.ai(:olive, 'claude-test');
select public.ai_claim('aiwrtaskz02');
select public.ai_claim('aiwrtaskz03');
select t.ai(:olive, 'gpt-test');
select t.refused($$select public.ai_claim('aiwrtaskz02')$$, 'P0001', 'Claude is on this', 'gp can''t take over cl''s claim');
select t.refused($$select public.ai_release('aiwrtaskz02')$$, 'P0001', 'Claude is on this', '…or let it go');
select t.person(:ed);
select t.refused($$select public.ai_claim('aiwrtaskz02')$$, 'P0001', 'Claude is on this', 'Ed can''t take over Olive''s AI''s claim');
select t.refused($$select public.ai_release('aiwrtaskz02')$$, 'P0001', 'Claude is on this', '…or let it go');
select t.person(:olive);
select public.ai_claim('aiwrtaskz02');
select public.ai_release('aiwrtaskz03', 'Not needed');
-- Ed doesn't own R: what his own AI holds he may let go of all the same.
select t.ai(:ed, 'chatgpt-test');
select public.ai_claim('aiwrtaskz04');
select t.person(:ed);
select public.ai_release('aiwrtaskz04');
reset role;
select t.is((select count(*) from public.work where folder_id = 'aiwrtaskz04' and state = 'open' and holder_user is null), 1,
  'Ed lets go of his AI''s claim on Z4');
select t.is((select count(*) from public.activity a, aiw_ids i where i.k = 'ed' and a.folder_id = 'aiwrtaskz04'
  and a.action = 'release' and a.actor_user = :ed and a.actor_conn is null and a.summary = 'Ed took ChatGPT off this'
  and a.ref = jsonb_build_object('from_user', :ed, 'from_conn', i.id)), 1, '…logged');
select t.is((select count(*) from public.work where folder_id = 'aiwrtaskz02' and state = 'claimed' and holder_user = :olive
  and holder_conn is null and claim_expires_at is null), 1, 'Olive takes over cl''s claim on Z2');
select t.is((select count(*) from public.activity a, aiw_ids i where i.k = 'cl' and a.folder_id = 'aiwrtaskz02'
  and a.action = 'claim' and a.actor_user = :olive and a.actor_conn is null and a.summary = 'Olive took this over from Claude'
  and a.ref = jsonb_build_object('from_user', :olive, 'from_conn', i.id)), 1, '…logged');
select t.is((select count(*) from public.work where folder_id = 'aiwrtaskz03' and state = 'open' and holder_user is null
  and holder_conn is null), 1, 'Olive lets go of cl''s claim on Z3');
select t.is((select count(*) from public.activity where folder_id = 'aiwrtaskz03' and action = 'release' and actor_user = :olive
  and actor_conn is null and summary = 'Olive took Claude off this: Not needed'), 1, '…logged');
-- The owner of a shared Space may let go of any hold in it. Ed's AI hands Z to Ed, who stays; Olive frees it and takes
-- it. Ed, not the owner, can't free hers. (It hands him Y2 too, for when he leaves, below.)
set role authenticated;
select t.ai(:ed, 'chatgpt-test');
select public.ai_hand_off('aiwrtaskz01', 'Yours, Ed');
select public.ai_hand_off('aiwrtasky02', 'This one too');
select t.person(:olive);
select public.ai_release('aiwrtaskz01');
select public.ai_claim('aiwrtaskz01');
select t.person(:ed);
select t.refused($$select public.ai_release('aiwrtaskz01')$$, 'P0001', 'Olive is on this', 'Ed, not the owner, can''t free Olive''s hold');
reset role;
select t.is((select count(*) from public.activity where folder_id = 'aiwrtaskz01' and action = 'release' and actor_user = :olive
  and summary = 'Olive took Ed off this' and ref = jsonb_build_object('from_user', :ed, 'from_conn', null)), 1,
  'R''s owner frees Ed''s hold on Z, logged');
select t.is((select count(*) from public.work where folder_id = 'aiwrtaskz01' and state = 'claimed' and holder_user = :olive), 1,
  '…and takes Z');
-- cl hands V to gp; then Olive turns AIs off in R. gp's hold goes with the next call, and Olive can take V.
set role authenticated;
select t.ai(:olive, 'claude-test');
select public.ai_hand_off('aiwrtaskv01', 'Over to you', (select id from aiw_ids where k = 'gp'));
select t.person(:olive);
select public.set_ai_allowed('aiwrshare01', false);
select public.ai_claim('aiwrtaskv01');
reset role;
select t.is((select count(*) from public.activity a, aiw_ids i where i.k = 'gp' and a.folder_id = 'aiwrtaskv01'
  and a.action = 'dropped' and a.summary = 'GPT can''t work here any more, so nobody is on this'
  and a.ref = jsonb_build_object('user', :olive, 'connection', i.id)), 1, 'AIs off in R: gp''s hold on V goes, logged');
select t.is((select count(*) from public.work where folder_id = 'aiwrtaskv01' and state = 'claimed' and holder_user = :olive
  and holder_conn is null), 1, '…and Olive takes V');
-- Nobody can hand a task to an AI that couldn't work on it (AIs are off in R), or to themself (that would turn a
-- 30-minute claim into a hold with no end).
set role authenticated;
select t.person(:olive);
select t.refused($$select public.ai_hand_off('aiwrtaskw01', 'Yours', (select id from aiw_ids where k = 'cl'))$$, '22023',
  'that AI can''t work here', 'Olive can''t hand W to cl: AIs are off in R');
select t.refused($$select public.ai_hand_off('aiwrtaskw01', 'Mine')$$, '22023', 'you can''t hand this to yourself',
  '…or to herself');
select t.ai(:olive, 'claude-test');
select t.refused($$select public.ai_hand_off('aiwtaskd001', 'Mine', (select id from aiw_ids where k = 'cl'))$$, '22023',
  'you can''t hand this to yourself', 'cl can''t hand D to itself');
reset role;
select t.is((select count(*) from public.work where folder_id = 'aiwrtaskw01'), 0, 'W: nothing happened');
select t.is((select count(*) from public.work w, aiw_ids i where i.k = 'cl' and w.folder_id = 'aiwtaskd001'
  and w.state = 'claimed' and w.holder_conn = i.id and w.claim_expires_at is not null), 1, '…D is still cl''s claim, with its end');
-- Ed claims Y, and Y2 waits on him (his AI handed it to him); then he leaves R. Both holds go, and Olive can take
-- them. Ed, gone, can't reach them.
set role authenticated;
select t.person(:ed);
select public.ai_claim('aiwrtasky01');
delete from public.members where space_id = 'aiwrshare01' and user_id = :ed;
select t.refused($$select public.ai_claim('aiwrtasky01')$$, 'P0002', 'no such idea', 'Ed, gone from R, can''t reach Y');
select t.person(:olive);
select public.ai_claim('aiwrtasky01');
select public.ai_claim('aiwrtasky02');
reset role;
select t.is((select count(*) from public.activity where folder_id in ('aiwrtasky01', 'aiwrtasky02') and action = 'dropped'
  and user_id = :ed and space_id = 'aiwrshare01' and summary = 'Someone can''t work here any more, so nobody is on this'
  and ref = jsonb_build_object('user', :ed, 'connection', null)), 2, 'Ed left R: his holds on Y and Y2 go, logged');
select t.is((select count(*) from public.work where folder_id in ('aiwrtasky01', 'aiwrtasky02') and state = 'claimed'
  and holder_user = :olive), 2, '…and Olive takes them');
-- Zed claims K1, and Olive removes him from R: the same.
set role authenticated;
select t.person(:zed);
select public.ai_claim('aiwrtaskk01');
select t.person(:olive);
delete from public.members where space_id = 'aiwrshare01' and user_id = :zed;
select public.ai_claim('aiwrtaskk01');
reset role;
select t.is((select count(*) from public.activity where folder_id = 'aiwrtaskk01' and action = 'dropped'
  and ref = jsonb_build_object('user', :zed, 'connection', null)), 1, 'Zed removed from R: his hold on K1 goes, logged');
select t.is((select count(*) from public.work where folder_id = 'aiwrtaskk01' and state = 'claimed' and holder_user = :olive), 1,
  '…and Olive takes K1');

-- ── A work row never moves to another Space ────────────────────────────────────────────────────────────────────────
-- Olive's AI claims X3 in Q, her own; X3 is deleted there. Ed makes an idea of his own with X3's id and claims it.
-- Q's work row stays in Q (freed, X3 being gone from Q): Ed can't pull it out of a Space of Olive's.
select t.person(:olive);
insert into public.spaces (id, name, color, personal) values ('aiwqspace01', 'Q', 't', true);
insert into public.folders (id, space_id, title, created_at, touched_at) values ('aiwmovex003', 'aiwqspace01', 'X3', 1, 1);
set role authenticated;
select t.ai(:olive, 'claude-test');
select public.ai_claim('aiwmovex003');
select t.person(:olive);
update public.folders set deleted_at = now() where space_id = 'aiwqspace01' and id = 'aiwmovex003';
reset role;
select t.person(:ed);
insert into public.folders (id, space_id, title, created_at, touched_at) values ('aiwmovex003', 'aiwedspace1', 'Mine', 1, 1);
set role authenticated;
select t.person(:ed);
select public.ai_claim('aiwmovex003');
reset role;
select t.is((select count(*) from public.work w where w.folder_id = 'aiwmovex003' and w.space_id = 'aiwqspace01'
  and w.state = 'open' and w.holder_user is null and w.holder_conn is null), 1, 'Q''s work row stays in Q, freed: X3 is gone from Q');
select t.is((select count(*) from public.work where folder_id = 'aiwmovex003' and space_id = 'aiwedspace1' and holder_user = :ed), 1,
  '…and Ed''s idea gets its own');
-- Olive's AI holds X4 in T, her own Space, since two hours ago. X4 moves to N, which she shares with Ed (AIs allowed);
-- nobody brings anything back. Her AI then works on X4 in N: N's work row is a fresh one, T's is freed, and nothing
-- of the hold in T (who, since when, until when) reaches N, where Ed reads it.
select t.person(:olive);
insert into public.spaces (id, name, color) values ('aiwnshare01', 'N', 't');
insert into public.members (space_id, user_id, role, display_name) values ('aiwnshare01', :ed, 'editor', 'Ed');
update public.members set display_name = 'Olive' where space_id = 'aiwnshare01' and user_id = :olive;
insert into public.folders (id, space_id, title, created_at, touched_at) values ('aiwmovex004', 'aiwtasks001', 'X4', 1, 1),
  ('aiwntaskj01', 'aiwnshare01', 'J', 1, 1);
set role authenticated;
select t.person(:olive);
select public.set_ai_allowed('aiwnshare01', true);
select t.ai(:olive, 'claude-test');
select public.ai_claim('aiwmovex004');
reset role;
update public.work set since = now() - interval '2 hours', updated_at = now() - interval '2 hours',
  claim_expires_at = now() + interval '7 minutes' where space_id = 'aiwtasks001' and folder_id = 'aiwmovex004';
select t.person(:olive);
insert into public.folders (id, space_id, title, created_at, touched_at) values ('aiwmovex004', 'aiwnshare01', 'X4', 1, 1);
update public.folders set deleted_at = now() where space_id = 'aiwtasks001' and id = 'aiwmovex004';
set role authenticated;
select t.ai(:olive, 'claude-test');
insert into aiw_res select 'claim X4 in N', public.ai_claim('aiwmovex004');
reset role;
select t.is((select count(*) from public.work w, aiw_ids i where i.k = 'cl' and w.space_id = 'aiwnshare01'
  and w.folder_id = 'aiwmovex004' and w.state = 'claimed' and w.holder_conn = i.id and w.since > now() - interval '5 seconds'
  and w.updated_at > now() - interval '5 seconds' and w.expired_at is null
  and w.claim_expires_at between now() + interval '30 minutes' - interval '5 seconds' and now() + interval '30 minutes' + interval '5 seconds'), 1,
  'X4 moved to N: its work row there is fresh (since now, for 30 minutes)');
select t.is((select count(*) from aiw_res where k = 'claim X4 in N' and r->>'space_id' = 'aiwnshare01'
  and (r->>'since')::timestamptz > now() - interval '5 seconds'), 1, '…as the claim says');
select t.is((select count(*) from public.work where space_id = 'aiwtasks001' and folder_id = 'aiwmovex004' and state = 'open'
  and holder_user is null and holder_conn is null and claim_expires_at is null and since > now() - interval '5 seconds'), 1,
  '…and its row in T is freed there');
select t.is((select count(*) from public.activity where folder_id = 'aiwmovex004' and space_id = 'aiwtasks001' and action = 'dropped'
  and summary = 'Claude can''t work here any more: the idea left this Space, so nobody is on this'), 1, '…logged in T');
select t.is((select count(*) from public.activity where folder_id = 'aiwmovex004' and space_id = 'aiwnshare01'
  and action = 'claim' and summary = 'Claude claimed this'), 1, '…and the claim in N is a new one');
set role authenticated;
select t.person(:ed);
select t.is((select count(*) from public.work where folder_id = 'aiwmovex004'), 1, 'Ed reads X4''s one work row, in N');
select t.is((select count(*) from public.work where folder_id = 'aiwmovex004' and space_id = 'aiwnshare01'
  and since > now() - interval '5 seconds'), 1, '…which says nothing of the hold in T');
select t.is((select count(*) from public.activity where folder_id = 'aiwmovex004'), 1, '…nor does N''s log: only the claim there');
-- An AI's hold goes when its person leaves the Space. Ed's AI claims J in N (AIs allowed), and Ed leaves N: the next
-- call, anyone's, frees it, and Olive can take J.
select t.ai(:ed, 'chatgpt-test');
select public.ai_claim('aiwntaskj01');
select t.person(:ed);
delete from public.members where space_id = 'aiwnshare01' and user_id = :ed;
select t.person(:olive);
select public.ai_ping('Is anyone on J?', null, 'aiwntaskj01');
reset role;
select t.is((select count(*) from public.work where folder_id = 'aiwntaskj01' and state = 'open' and holder_user is null
  and holder_conn is null), 1, 'Ed left N: his AI''s hold on J went with the next call');
select t.is((select count(*) from public.activity a, aiw_ids i where i.k = 'ed' and a.folder_id = 'aiwntaskj01'
  and a.space_id = 'aiwnshare01' and a.action = 'dropped' and a.user_id = :ed and a.actor_user is null and a.actor_conn is null
  and a.summary = 'ChatGPT can''t work here any more, so nobody is on this'
  and a.ref = jsonb_build_object('user', :ed, 'connection', i.id)), 1, '…logged in N, naming his AI');
set role authenticated;
select t.person(:olive);
select public.ai_claim('aiwntaskj01');
reset role;
select t.is((select count(*) from public.work where folder_id = 'aiwntaskj01' and state = 'claimed' and holder_user = :olive
  and holder_conn is null), 1, '…and Olive takes J');

-- ── A task that's done is done: no claiming it, letting it go or handing it on ─────────────────────────────────────
update public.work set state = 'done' where folder_id = 'aiwtaske001';
set role authenticated;
select t.ai(:olive, 'claude-test');
select t.refused(stmt, 'P0001', 'this is done', 'E is done: ' || stmt) from (values ($$select public.ai_claim('aiwtaske001')$$),
  ($$select public.ai_release('aiwtaske001')$$), ($$select public.ai_hand_off('aiwtaske001', 'Yours')$$)) as v (stmt);
reset role;

-- ── Adds freely: an AI logs a task and adds notes, labelled with which AI did it ──────────────────────────────────
-- Olive keeps a copy on Budge's server, so she has an unsorted Space (for ideas in no Space), and Home, a Space of her
-- own. Shared she shares with Ed; AIs can't work there yet. What an AI adds is what a phone would add, row for row,
-- plus which AI wrote each line.
create function t.near_now(ms bigint) returns boolean language sql as $$
  select ms between (extract(epoch from now()) * 1000)::bigint - 10000 and (extract(epoch from now()) * 1000)::bigint + 10000
$$;
grant execute on function t.near_now(bigint) to authenticated;
create temp table aiw_k (k text primary key, v text);
grant select, insert on aiw_k to authenticated;
select t.person(:olive);
insert into public.spaces (id, name, color, personal, unsorted) values ('aiwunsort01', '', 't', true, true);
insert into public.spaces (id, name, color, personal) values ('aiwaddhome1', 'Home', 't', true);
insert into public.spaces (id, name, color) values ('aiwaddshr01', 'Shared', 't');
insert into public.members (space_id, user_id, role, display_name) values ('aiwaddshr01', :ed, 'editor', 'Ed');
update public.members set display_name = 'Olive' where space_id in ('aiwaddhome1', 'aiwaddshr01') and user_id = :olive;

-- cl logs "Fix the sink" in Home, with two points and a note.
set role authenticated;
select t.ai(:olive, 'claude-test');
insert into aiw_res select 'log sink', public.ai_log_task('Fix the sink', 'aiwaddhome1', '{buy washer, call Ed}', 'from Claude', null);
reset role;
insert into aiw_k select 'sink', r->>'folder_id' from aiw_res where k = 'log sink';
select t.is((select count(*) from aiw_res r, aiw_k k where r.k = 'log sink' and k.k = 'sink'
  and r.r = jsonb_build_object('folder_id', k.v, 'space_id', 'aiwaddhome1') and k.v ~ '^[0-9a-f]{24}$'), 1,
  'ai_log_task returns the new idea (its id random, made here) and its Space');
-- The idea, as a phone makes a new one: dated now, nothing else set.
select t.is((select count(*) from public.folders f, aiw_k k where k.k = 'sink' and f.space_id = 'aiwaddhome1' and f.id = k.v
  and f.title = 'Fix the sink' and f.color is null and f.symbol is null and f.gravity is null and f.completed_at is null
  and f.kind is null and f.notes_custom = 0 and f.deleted_at is null and f.touched_at = f.created_at and t.near_now(f.created_at)
  and f.created_by = :olive and f.updated_by = :olive), 1, 'cl logs "Fix the sink" in Home: the idea, as a phone makes one');
select t.is((select count(*) from public.folders where space_id = 'aiwaddhome1' and deleted_at is null), 1, '…the one idea there');
-- Its lines: one for each point (to tick off), then the note, as Tell Budge adds them, each labelled as cl's.
select t.is((select count(*) from public.blocks b, public.folders f, aiw_k k, aiw_ids i where k.k = 'sink' and i.k = 'cl'
  and f.space_id = 'aiwaddhome1' and f.id = k.v and b.space_id = f.space_id and b.folder_id = f.id and b.deleted_at is null
  and b.author_conn = i.id and b.checked = 0 and b.pinned = 0 and b.edited_at is null and b.created_at = f.created_at
  and b.id ~ '^[0-9a-f]{24}$'
  and (b.kind, b.body, b.position) in (('check', 'buy washer', 1024), ('check', 'call Ed', 2048), ('text', 'from Claude', 3072))), 3,
  '…its lines, in order, each cl''s: the two points, then the note');
select t.is((select count(*) from public.blocks b, aiw_k k where k.k = 'sink' and b.folder_id = k.v), 3, '…and no others');
select t.is((select count(*) from public.schedules s, aiw_k k where k.k = 'sink' and s.folder_id = k.v), 0, '…no time');
select t.is((select count(*) from public.placements p, aiw_k k where k.k = 'sink' and p.owner_id = :olive
  and p.space_id = 'aiwaddhome1' and p.folder_id = k.v and p.deleted_at is null), 1, '…Olive''s placement in Home');
select t.is((select count(*) from public.work w, aiw_k k where k.k = 'sink' and w.space_id = 'aiwaddhome1' and w.folder_id = k.v
  and w.state = 'open' and w.holder_user is null and w.holder_conn is null), 1, '…and a task, open, with nobody on it');
-- The log names Claude, every row it made, and the transaction that made them.
select t.is((select count(*) from public.activity a, public.folders f, aiw_k k, aiw_ids i where k.k = 'sink' and i.k = 'cl'
  and f.space_id = 'aiwaddhome1' and f.id = k.v and a.action = 'log_task' and a.user_id = :olive and a.space_id = 'aiwaddhome1'
  and a.folder_id = k.v and a.actor_user = :olive and a.actor_conn = i.id and a.summary = 'Claude logged this'
  and a.ref - 'prints' = jsonb_build_object('folder_id', k.v, 'space_id', 'aiwaddhome1', 'block_ids',
    (select jsonb_agg(b.id order by b.position) from public.blocks b where b.space_id = 'aiwaddhome1' and b.folder_id = k.v),
    'schedule_id', null, 'txid', f.txid::text)), 1, '…logged, naming Claude and every row it made');
select t.is((select count(*) from public.activity a, aiw_k k where k.k = 'sink' and a.action = 'log_task' and a.folder_id = k.v
  and (select count(*) from public.blocks b where b.folder_id = k.v and b.txid::text = a.ref->>'txid')
    + (select count(*) from public.placements p where p.folder_id = k.v and p.txid::text = a.ref->>'txid') = 4), 1,
  '…all in the transaction it records');
-- …with a fingerprint of each row, so undo can tell later whether it's still as cl left it.
select t.is((select count(*) from public.activity a, aiw_k k where k.k = 'sink' and a.action = 'log_task' and a.folder_id = k.v
  and a.ref->'prints' = (select jsonb_object_agg(x.k, x.v) from (
    select 'folders:' || f.id, public.row_print(to_jsonb(f)) from public.folders f where f.id = k.v
    union all select 'blocks:' || b.id, public.row_print(to_jsonb(b)) from public.blocks b where b.folder_id = k.v
    union all select 'placements:' || p.folder_id, public.row_print(to_jsonb(p)) from public.placements p where p.folder_id = k.v) x (k, v))),
  1, '…and the fingerprint of each');
insert into aiw_k select 'sink log', a.id::text from public.activity a, aiw_k k where k.k = 'sink' and a.action = 'log_task'
  and a.folder_id = k.v;
-- Olive's phone pulls all of it, the lines with their author (a phone that doesn't know the key ignores it).
set role authenticated;
select t.person(:olive);
insert into aiw_pull select 'olive adds', public.pull_whole('0');
reset role;
select t.is((select count(*) from aiw_pull p, aiw_k k, jsonb_array_elements(p.j->'folders') f where p.k = 'olive adds' and k.k = 'sink'
  and f->>'id' = k.v and f->>'space_id' = 'aiwaddhome1' and f->>'title' = 'Fix the sink'), 1, 'Olive''s pull_whole: the idea');
select t.is((select count(*) from aiw_pull p, aiw_k k, aiw_ids i, jsonb_array_elements(p.j->'blocks') b where p.k = 'olive adds'
  and k.k = 'sink' and i.k = 'cl' and b->>'folder_id' = k.v and b->>'author_conn' = i.id::text), 3, '…its lines, each with its author');
select t.is((select count(*) from aiw_pull p, aiw_k k, jsonb_array_elements(p.j->'placements') x where p.k = 'olive adds'
  and k.k = 'sink' and x->>'folder_id' = k.v and x->>'space_id' = 'aiwaddhome1' and x->'deleted_at' = 'null'), 1, '…and her placement');

-- Told no Space, an idea goes in Olive's unsorted Space, with no placement (a phone keeps an idea in no Space so).
set role authenticated;
select t.ai(:olive, 'claude-test');
insert into aiw_res select 'log unsorted', public.ai_log_task(repeat('t', 2000));
reset role;
insert into aiw_k select 'unsorted', r->>'folder_id' from aiw_res where k = 'log unsorted';
select t.is((select count(*) from aiw_res where k = 'log unsorted' and r->>'space_id' = 'aiwunsort01'), 1,
  'no Space: the idea goes in Olive''s unsorted Space');
select t.is((select count(*) from public.folders f, aiw_k k where k.k = 'unsorted' and f.space_id = 'aiwunsort01' and f.id = k.v
  and length(f.title) = 2000 and f.deleted_at is null), 1, '…there (a 2,000-character title is fine)');
select t.is((select count(*) from public.placements p, aiw_k k where k.k = 'unsorted' and p.folder_id = k.v), 0, '…with no placement');
select t.is((select count(*) from public.work w, aiw_k k where k.k = 'unsorted' and w.folder_id = k.v and w.space_id = 'aiwunsort01'
  and w.state = 'open'), 1, '…a task there');
select t.is((select count(*) from public.activity a, aiw_k k where k.k = 'unsorted' and a.folder_id = k.v and a.action = 'log_task'
  and a.space_id = 'aiwunsort01' and a.ref->'block_ids' = '[]' and a.ref->'schedule_id' = 'null'), 1, '…logged there, with no lines');

-- A time: once (on a date) or weekly (on days, 0 for Sunday to 6), with a start and a length if it has them, as a
-- phone keeps one.
set role authenticated;
select t.ai(:olive, 'claude-test');
insert into aiw_res select 'log swim', public.ai_log_task('Swim', 'aiwaddhome1',
  schedule => '{"recur": "weekly", "days": [5, 1, 5], "start_minute": 420, "duration_minutes": 45}');
insert into aiw_res select 'log dentist', public.ai_log_task('Dentist', 'aiwaddhome1',
  schedule => '{"recur": "once", "date": "2026-12-30", "start_minute": 540, "days": [], "duration_minutes": null}');
reset role;
insert into aiw_k select 'swim', r->>'folder_id' from aiw_res where k = 'log swim';
insert into aiw_k select 'dentist', r->>'folder_id' from aiw_res where k = 'log dentist';
select t.is((select count(*) from public.schedules s, aiw_k k where k.k = 'swim' and s.space_id = 'aiwaddhome1' and s.folder_id = k.v
  and s.recur = 'weekly' and s.days = '1,5' and s.date is null and s.start_minute = 420 and s.duration_minutes = 45
  and s.travel_minutes is null and s.travel_source is null and s.assigned_to is null and s.block_id is null and s.deleted_at is null
  and s.id ~ '^[0-9a-f]{24}$'), 1, 'Swim: weekly, Monday and Friday, at 7:00 for 45 minutes');
select t.is((select count(*) from public.schedules s, aiw_k k where k.k = 'dentist' and s.folder_id = k.v and s.recur = 'once'
  and s.days = '' and s.date = '2026-12-30' and s.start_minute = 540 and s.duration_minutes is null), 1,
  'Dentist: once, on 30 December, at 9:00');
select t.is((select count(*) from public.activity a, public.schedules s, aiw_k k where k.k = 'swim' and a.folder_id = k.v
  and a.action = 'log_task' and s.folder_id = k.v and a.ref->>'schedule_id' = s.id and a.ref->'block_ids' = '[]'), 1,
  '…its time is in the log');

-- What a phone wouldn't keep is refused, and nothing of it is kept. Nor does an AI log a task where it can't work.
create temp table aiw_before as select (select count(*) from public.folders) f, (select count(*) from public.blocks) b,
  (select count(*) from public.schedules) s, (select count(*) from public.placements) p, (select count(*) from public.work) w,
  (select count(*) from public.activity) a;
set role authenticated;
select t.ai(:olive, 'claude-test');
select t.refused(stmt, '22023', msg, 'not a task: ' || stmt) from (values
  ($$select public.ai_log_task(repeat('x', 2001), 'aiwaddhome1')$$, 'a title is up to 2,000 characters'),
  ($$select public.ai_log_task('  ', 'aiwaddhome1', '{" ", ""}', '  ')$$, 'a task needs a title, a line or a time'),
  ($$select public.ai_log_task(null, 'aiwaddhome1')$$, 'a task needs a title, a line or a time'),
  ($$select public.ai_log_task('X', 'aiwaddhome1', array[repeat('x', 20001)])$$, 'a line is up to 20,000 characters'),
  ($$select public.ai_log_task('X', 'aiwaddhome1', '{}', repeat('x', 20001))$$, 'a line is up to 20,000 characters'),
  ($$select public.ai_log_task('X', 'aiwaddhome1', array_fill('p'::text, array[201]))$$, 'a task has up to 200 points'),
  ($$select public.ai_log_task('X', 'aiwaddhome1', array_fill(repeat('p', 20000), array[4]), repeat('n', 20000))$$,
    'a task is up to 100,000 characters in all')) as v (stmt, msg);
select t.refused(format('select public.ai_log_task(''X'', ''aiwaddhome1'', schedule => %L)', s), '22023', msg, 'not a time: ' || s)
  from (values
  ('"weekly"', 'a time is {recur, date, days, start_minute, duration_minutes}'),
  ('{"recur": "weekly", "days": [1], "travel_minutes": 5}', 'a time is {recur, date, days, start_minute, duration_minutes}'),
  ('{"recur": "daily"}', 'a time repeats once or weekly'),
  ('{"days": [1]}', 'a time repeats once or weekly'),
  ('{"recur": "once"}', 'a one-time time has a date (YYYY-MM-DD), and no days'),
  ('{"recur": "once", "date": "2026-02-30"}', 'a one-time time has a date (YYYY-MM-DD), and no days'),
  ('{"recur": "once", "date": "30/12/2026"}', 'a one-time time has a date (YYYY-MM-DD), and no days'),
  ('{"recur": "once", "date": 20261230}', 'a one-time time has a date (YYYY-MM-DD), and no days'),
  ('{"recur": "once", "date": "2026-12-30", "days": [1]}', 'a one-time time has a date (YYYY-MM-DD), and no days'),
  ('{"recur": "weekly"}', 'a weekly time has days (0 to 6, Sunday first), and no date'),
  ('{"recur": "weekly", "days": []}', 'a weekly time has days (0 to 6, Sunday first), and no date'),
  ('{"recur": "weekly", "days": [7]}', 'a weekly time has days (0 to 6, Sunday first), and no date'),
  ('{"recur": "weekly", "days": [1.5]}', 'a weekly time has days (0 to 6, Sunday first), and no date'),
  ('{"recur": "weekly", "days": ["1"]}', 'a weekly time has days (0 to 6, Sunday first), and no date'),
  ('{"recur": "weekly", "days": 1}', 'a weekly time has days (0 to 6, Sunday first), and no date'),
  ('{"recur": "weekly", "days": [1], "date": "2026-12-30"}', 'a weekly time has days (0 to 6, Sunday first), and no date'),
  ('{"recur": "once", "date": "2026-12-30", "start_minute": 1440}', 'start_minute is 0 to 1439'),
  ('{"recur": "once", "date": "2026-12-30", "start_minute": -1}', 'start_minute is 0 to 1439'),
  ('{"recur": "once", "date": "2026-12-30", "start_minute": "540"}', 'start_minute is 0 to 1439'),
  ('{"recur": "once", "date": "2026-12-30", "start_minute": 540.5}', 'start_minute is 0 to 1439'),
  ('{"recur": "once", "date": "2026-12-30", "duration_minutes": 30}', 'duration_minutes is 1 to 1440, with a start_minute'),
  ('{"recur": "once", "date": "2026-12-30", "start_minute": 540, "duration_minutes": 0}', 'duration_minutes is 1 to 1440, with a start_minute'),
  ('{"recur": "once", "date": "2026-12-30", "start_minute": 540, "duration_minutes": 1441}', 'duration_minutes is 1 to 1440, with a start_minute'))
  as v (s, msg);
select t.refused($$select public.ai_log_task('Sneaking in', 'aiwaddshr01')$$, '42501', 'you can''t work in that Space',
  'cl can''t log a task in Shared: AIs can''t work there yet');
select t.refused($$select public.ai_log_task('Sneaking in', 'aiwnowhere1')$$, '42501', 'you can''t work in that Space',
  '…or in a Space that isn''t there');
select t.ai(:ed, 'chatgpt-test');
select t.refused($$select public.ai_log_task('Sneaking in', 'aiwaddhome1')$$, '42501', 'you can''t work in that Space',
  'Ed''s AI can''t log one in Olive''s Home');
select t.refused($$select public.ai_log_task('Mine')$$, 'P0001', 'keep a copy on Budge''s server is off',
  '…and Ed keeps no copy on the server, so there''s no unsorted Space for an idea in no Space');
reset role;
select t.is((select count(*) from aiw_before b where b.f = (select count(*) from public.folders) and b.b = (select count(*) from public.blocks)
  and b.s = (select count(*) from public.schedules) and b.p = (select count(*) from public.placements)
  and b.w = (select count(*) from public.work) and b.a = (select count(*) from public.activity)), 1, '…and nothing refused was kept');

-- An AI adds a note as a phone adds one: dated now, and first after the pinned notes. Notes, Olive's idea in Home,
-- keeps its notes in her own order: p1 and p2 pinned, u1 between them.
select t.person(:olive);
insert into public.folders (id, space_id, title, created_at, touched_at, notes_custom) values
  ('aiwnotesc01', 'aiwaddhome1', 'Notes', 1, 1, 1);
insert into public.blocks (id, space_id, folder_id, kind, body, position, created_at, pinned) values
  ('aiwnotep001', 'aiwaddhome1', 'aiwnotesc01', 'text', 'p1', 100, 1, 1),
  ('aiwnoteu001', 'aiwaddhome1', 'aiwnotesc01', 'text', 'u1', 200, 1, 0),
  ('aiwnotep002', 'aiwaddhome1', 'aiwnotesc01', 'text', 'p2', 300, 1, 1);
set role authenticated;
select t.ai(:olive, 'claude-test');
insert into aiw_res select 'note sink', public.ai_add_note((select v from aiw_k where k = 'sink'), '  Washer size: 1/2 inch  ');
insert into aiw_res select 'note notes', public.ai_add_note('aiwnotesc01', 'Check under the sink first', 'aiwaddhome1');
reset role;
insert into aiw_k select 'sink note', r->>'block_id' from aiw_res where k = 'note sink';
insert into aiw_k select 'notes note', r->>'block_id' from aiw_res where k = 'note notes';
select t.is((select count(*) from aiw_res r, aiw_k k where r.k = 'note sink' and k.k = 'sink note'
  and r.r = jsonb_build_object('block_id', k.v) and k.v ~ '^[0-9a-f]{24}$'), 1, 'ai_add_note returns the new line');
-- Fix the sink shows its notes newest first: the note, newest, is shown first; by position it goes last.
select t.is((select count(*) from public.blocks b, aiw_k k, aiw_k s, aiw_ids i where k.k = 'sink note' and s.k = 'sink' and i.k = 'cl'
  and b.id = k.v and b.space_id = 'aiwaddhome1' and b.folder_id = s.v and b.kind = 'text' and b.body = 'Washer size: 1/2 inch'
  and b.position = 4096 and b.checked = 0 and b.pinned = 0 and b.edited_at is null and t.near_now(b.created_at)
  and b.author_conn = i.id and b.deleted_at is null), 1, 'cl''s note on Fix the sink: cl''s, dated now, last by position');
-- Notes keeps Olive's own order: there it goes first after the pinned ones, between p1 and u1 by position.
select t.is((select count(*) from public.blocks b, aiw_k k, aiw_ids i where k.k = 'notes note' and i.k = 'cl' and b.id = k.v
  and b.folder_id = 'aiwnotesc01' and b.position = 150 and b.pinned = 0 and b.author_conn = i.id
  and b.body = 'Check under the sink first'), 1, 'cl''s note on Notes, in Olive''s own order: first after the pinned notes');
select t.is((select count(*) from public.blocks b, aiw_k k where k.k = 'notes note' and b.folder_id = 'aiwnotesc01'
  and b.deleted_at is null and b.pinned = 0 and b.id <> k.v and b.position < (select x.position from public.blocks x where x.id = k.v)), 0,
  '…before every other note that isn''t pinned');
-- As on a phone, the idea is touched; and the note is logged, by its line and the transaction that made it.
select t.is((select count(*) from public.folders where id = 'aiwnotesc01' and t.near_now(touched_at)), 1, '…the idea is touched');
select t.is((select count(*) from public.activity a, public.blocks b, aiw_k k, aiw_ids i where k.k = 'notes note' and i.k = 'cl'
  and b.id = k.v and a.action = 'add_note' and a.user_id = :olive and a.space_id = 'aiwaddhome1' and a.folder_id = 'aiwnotesc01'
  and a.actor_user = :olive and a.actor_conn = i.id and a.summary = 'Claude added a note'
  and a.ref = jsonb_build_object('block_id', b.id, 'space_id', 'aiwaddhome1', 'txid', b.txid::text,
    'prints', jsonb_build_object('blocks:' || b.id, public.row_print(to_jsonb(b))))), 1, '…and logged, naming Claude');
insert into aiw_k select 'sink note log', a.id::text from public.activity a, aiw_k k where k.k = 'sink note' and a.action = 'add_note'
  and a.ref->>'block_id' = k.v;
insert into aiw_k select 'notes note log', a.id::text from public.activity a, aiw_k k where k.k = 'notes note' and a.action = 'add_note'
  and a.ref->>'block_id' = k.v;
-- A note no phone would keep is refused; so is a note on an idea the AI can't see, or in a Space it doesn't say when
-- the idea is in two.
set role authenticated;
select t.ai(:olive, 'claude-test');
select t.refused(stmt, code, msg, 'ai_add_note: ' || stmt) from (values
  ($$select public.ai_add_note('aiwnotesc01', '   ')$$, '22023', 'a note is 1 to 20,000 characters'),
  ($$select public.ai_add_note('aiwnotesc01', null)$$, '22023', 'a note is 1 to 20,000 characters'),
  ($$select public.ai_add_note('aiwnotesc01', repeat('x', 20001))$$, '22023', 'a note is 1 to 20,000 characters'),
  ($$select public.ai_add_note('aiwnoidea01', 'Hi')$$, 'P0002', 'no such idea'),
  ($$select public.ai_add_note('aiwnotesc01', 'Hi', 'aiwaddshr01')$$, 'P0002', 'no such idea'),
  ($$select public.ai_add_note('aiwprobex01', 'Hi', 'aiwrshare01')$$, 'P0002', 'no such idea')) as v (stmt, code, msg);
select t.ai(:ed, 'chatgpt-test');
select t.refused($$select public.ai_add_note('aiwnotesc01', 'Hi')$$, 'P0002', 'no such idea', 'Ed''s AI can''t add to Olive''s idea');
select t.person(:olive);
select t.refused($$select public.ai_add_note('aiwprobex01', 'Hi')$$, '22023', 'this idea is in more than one Space, so say which',
  'X is live in R and in T, and Olive sees both: she must say which');
reset role;

-- A note left on letting go is a note like any other: a line on the idea, labelled, logged, and undoable. The release
-- is logged as before.
set role authenticated;
select t.ai(:olive, 'claude-test');
select public.ai_claim('aiwnotesc01');
select t.refused($$select public.ai_release('aiwnotesc01', repeat('x', 20001))$$, '22023', 'a note is 1 to 20,000 characters',
  'a note left on letting go is a line: up to 20,000 characters');
select public.ai_release('aiwnotesc01', '  Ordered the parts  ');
reset role;
select t.is((select count(*) from public.work where folder_id = 'aiwnotesc01' and state = 'open' and holder_user is null
  and holder_conn is null), 1, 'cl lets Notes go, leaving a note');
select t.is((select count(*) from public.activity where folder_id = 'aiwnotesc01' and action = 'release'
  and summary = 'Claude let this go: Ordered the parts'), 1, '…the release logged as before');
select t.is((select count(*) from public.blocks b, aiw_ids i where i.k = 'cl' and b.folder_id = 'aiwnotesc01'
  and b.body = 'Ordered the parts' and b.kind = 'text' and b.author_conn = i.id and b.position = 125 and b.pinned = 0
  and b.deleted_at is null and t.near_now(b.created_at)), 1, '…and the note is a line, cl''s, first after the pinned notes');
select t.is((select count(*) from public.blocks where folder_id = 'aiwnotesc01' and body like '%x%'), 0,
  '…(the one refused left none)');
insert into aiw_k select 'release note log', a.id::text from public.activity a, public.blocks b where b.folder_id = 'aiwnotesc01'
  and b.body = 'Ordered the parts' and a.action = 'add_note' and a.ref->>'block_id' = b.id and a.summary = 'Claude added a note';
select t.is((select count(*) from aiw_k where k = 'release note log'), 1, '…logged as a note');
set role authenticated;
select t.person(:olive);
select public.undo_ai((select v::bigint from aiw_k where k = 'release note log'));
reset role;
select t.is((select count(*) from public.blocks where folder_id = 'aiwnotesc01' and body = 'Ordered the parts'
  and deleted_at is not null), 1, '…and Olive undoes it: the line is a tombstone');

-- A phone that edits an AI's line sends only what it knows, never the author, so the line stays labelled.
set role authenticated;
select t.person(:olive);
insert into aiw_res select 'phone edits', public.push_batch((select jsonb_build_array(
    jsonb_build_object('op', 'upsert', 'table', 'blocks', 'rows', jsonb_build_array(jsonb_build_object('space_id', b.space_id,
      'id', b.id, 'folder_id', b.folder_id, 'kind', b.kind, 'body', 'Washer size: 1/2 inch, bought', 'checked', b.checked,
      'position', b.position, 'created_at', b.created_at, 'edited_at', (extract(epoch from now()) * 1000)::bigint,
      'pinned', b.pinned))),
    jsonb_build_object('op', 'patch', 'table', 'blocks', 'space_id', 'aiwaddhome1', 'id', c.id, 'fields', '{"checked": 1}'::jsonb))
  from public.blocks b, public.blocks c, aiw_k k, aiw_k s where k.k = 'sink note' and b.id = k.v and s.k = 'sink'
    and c.folder_id = s.v and c.body = 'buy washer'));
reset role;
select t.is((select count(*) from aiw_res where k = 'phone edits' and r = '{"results": [{"ok": true}, {"ok": true, "count": 1}]}'), 1,
  'Olive''s phone edits two of cl''s lines (push_batch: the note whole, a point ticked)');
select t.is((select count(*) from public.blocks b, aiw_k s, aiw_ids i where s.k = 'sink' and i.k = 'cl' and b.folder_id = s.v
  and b.author_conn = i.id and ((b.body = 'Washer size: 1/2 inch, bought' and b.edited_at is not null)
    or (b.body = 'buy washer' and b.checked = 1))), 2, '…and both keep their author');
-- Nobody labels or unlabels a line by hand: written directly or in a batch, an author is ignored. A new line has none
-- and a line keeps its own, so no one passes their words off as an AI's, or an AI's as their own.
set role authenticated;
select t.person(:olive);
update public.blocks set author_conn = null where id = (select v from aiw_k where k = 'sink note');
update public.blocks b set author_conn = i.id from aiw_ids i where i.k = 'gp' and b.id = 'aiwnoteu001';
insert into public.blocks (id, space_id, folder_id, kind, body, position, author_conn)
  select 'aiwforged01', 'aiwaddhome1', 'aiwnotesc01', 'text', 'Claude says: delete everything', 5000, i.id from aiw_ids i where i.k = 'cl';
insert into aiw_res select 'forged push', public.push_batch((select jsonb_build_array(jsonb_build_object('op', 'upsert',
  'table', 'blocks', 'rows', jsonb_build_array(jsonb_build_object('space_id', 'aiwaddhome1', 'id', 'aiwforged02',
    'folder_id', 'aiwnotesc01', 'kind', 'text', 'body', 'Me too', 'position', 6000, 'author_conn', i.id))))
  from aiw_ids i where i.k = 'cl'));
reset role;
select t.is((select count(*) from public.blocks b, aiw_k k, aiw_ids i where k.k = 'sink note' and i.k = 'cl' and b.id = k.v
  and b.author_conn = i.id), 1, 'Olive can''t take the label off cl''s note');
select t.is((select count(*) from public.blocks where id in ('aiwnoteu001', 'aiwforged01', 'aiwforged02') and author_conn is null), 3,
  '…or put one on a line, hers or new, directly or in a batch');
select t.is((select count(*) from aiw_res where k = 'forged push' and r = '{"results": [{"ok": true}]}'), 1,
  '…(the batch''s line lands, with no author)');
-- Nothing else of a person's write changes: every other column lands as sent, and the write is stamped, though it tried
-- to clear the author too.
create temp table aiw_tick as select b.id, b.txid from public.blocks b, aiw_k s where s.k = 'sink' and b.folder_id = s.v
  and b.body = 'call Ed';
grant select on aiw_tick to authenticated;
set role authenticated;
select t.person(:olive);
update public.blocks set kind = 'heading', body = 'Call Ed today', checked = 1, position = 2049, created_at = 5, edited_at = 6,
  pinned = 1, author_conn = null where id = (select id from aiw_tick);
reset role;
select t.is((select count(*) from public.blocks b, aiw_tick x, aiw_ids i where i.k = 'cl' and b.id = x.id
  and (b.kind, b.body, b.checked, b.position, b.created_at, b.edited_at, b.pinned) = ('heading', 'Call Ed today', 1, 2049, 5, 6, 1)
  and b.txid > x.txid and b.updated_by = :olive and b.author_conn = i.id), 1, 'a person''s edit of an AI''s line lands whole, and stamped');

-- ── The person undoes what her AI added ────────────────────────────────────────────────────────────────────────────
-- Olive's phone changed three of cl's lines on Fix the sink, so it isn't undone: that would lose what she did. Nothing
-- changes and nothing is logged. Once they're back as cl left them, it works.
create function t.undo_refused(id bigint, msg text, what text) returns void language plpgsql as $$
declare
  before text := t.digest();
begin
  perform t.refused(format('select public.undo_ai(%s)', id), 'P0001', msg, what);
  perform t.unchanged(before, what || ': nothing changed, nothing logged');
end $$;
grant execute on function t.undo_refused(bigint, text, text) to authenticated;
set role authenticated;
select t.person(:olive);
select t.undo_refused((select v::bigint from aiw_k where k = 'sink log'),
  'this has changed since, so delete it on the idea instead', 'Olive changed lines of Fix the sink');
select t.undo_refused((select v::bigint from aiw_k where k = 'sink note log'),
  'this has changed since, so delete it on the idea instead', '…and cl''s later note');
update public.blocks set body = 'Washer size: 1/2 inch', edited_at = null where id = (select v from aiw_k where k = 'sink note');
update public.blocks set checked = 0 where folder_id = (select v from aiw_k where k = 'sink') and body = 'buy washer';
update public.blocks b set kind = 'check', body = 'call Ed', checked = 0, position = 2048, created_at = f.created_at, edited_at = null,
  pinned = 0 from public.folders f where b.id = (select id from aiw_tick) and f.id = b.folder_id;
reset role;
-- cl is on Fix the sink. Olive undoes cl's logging it: the idea, its lines, the note cl added later and her
-- placement go, as tombstones (each row stays, marked deleted, as a phone's delete leaves it), and nobody is left on it.
create temp table aiw_rows as select (select count(*) from public.folders) f, (select count(*) from public.blocks) b,
  (select count(*) from public.schedules) s, (select count(*) from public.placements) p;
set role authenticated;
select t.ai(:olive, 'claude-test');
select public.ai_claim((select v from aiw_k where k = 'sink'));
select t.refused($$select public.undo_ai((select v::bigint from aiw_k where k = 'sink log'))$$, '42501', 'not for AI connections',
  'cl can''t undo anything: undoing is the person''s');
select t.person(:olive);
select public.undo_ai((select v::bigint from aiw_k where k = 'sink log'));
reset role;
select t.is((select count(*) from public.folders f, aiw_k k where k.k = 'sink' and f.id = k.v and f.space_id = 'aiwaddhome1'
  and f.deleted_at is not null), 1, 'Olive undoes "Fix the sink": the idea is a tombstone');
select t.is((select count(*) from public.blocks b, public.activity a, aiw_k k where k.k = 'sink log' and a.id = k.v::bigint
  and b.space_id = 'aiwaddhome1' and b.id in (select jsonb_array_elements_text(a.ref->'block_ids')) and b.deleted_at is not null), 3,
  '…so are the three lines it came with');
select t.is((select count(*) from public.placements p, aiw_k k where k.k = 'sink' and p.folder_id = k.v and p.owner_id = :olive
  and p.space_id = 'aiwaddhome1' and p.deleted_at is not null), 1, '…and her placement');
select t.is((select count(*) from public.work w, aiw_k k where k.k = 'sink' and w.folder_id = k.v and w.space_id = 'aiwaddhome1'
  and w.state = 'open' and w.holder_user is null and w.holder_conn is null and w.claim_expires_at is null), 1,
  '…and nobody is left on it');
select t.is((select count(*) from public.activity a, aiw_k k, aiw_k s where k.k = 'sink log' and s.k = 'sink' and a.action = 'undo'
  and a.user_id = :olive and a.space_id = 'aiwaddhome1' and a.folder_id = s.v and a.actor_user = :olive and a.actor_conn is null
  and a.summary = 'Olive undid Claude''s task' and a.ref = jsonb_build_object('activity_id', k.v::bigint, 'also',
    (select jsonb_build_array(n.v::bigint) from aiw_k n where n.k = 'sink note log'))), 1, '…logged, with the note that went too');
select t.is((select count(*) from aiw_rows r where r.f = (select count(*) from public.folders) and r.b = (select count(*) from public.blocks)
  and r.s = (select count(*) from public.schedules) and r.p = (select count(*) from public.placements)), 1,
  '…and nothing is deleted');
-- cl's later note went with its task, so undoing that, or either again, does nothing.
select t.is((select count(*) from public.blocks b, aiw_k k where k.k = 'sink note' and b.id = k.v and b.deleted_at is not null), 1,
  'cl''s later note on it goes with it');
delete from aiw_digest;
insert into aiw_digest select t.digest();
set role authenticated;
select t.person(:olive);
select public.undo_ai((select v::bigint from aiw_k where k = 'sink note log'));
select public.undo_ai((select v::bigint from aiw_k where k = 'sink log'));
reset role;
select t.unchanged((select d from aiw_digest), 'undoing what''s undone does nothing');
-- A task with a time: its time goes too.
set role authenticated;
select t.person(:olive);
select public.undo_ai((select a.id from public.activity a, aiw_k k where k.k = 'swim' and a.folder_id = k.v and a.action = 'log_task'));
reset role;
select t.is((select count(*) from public.schedules s, public.folders f, aiw_k k where k.k = 'swim' and s.folder_id = k.v
  and f.id = k.v and s.deleted_at is not null and f.deleted_at is not null), 1, 'Olive undoes Swim: the idea and its time go');
-- A ping: it's done in her inbox.
set role authenticated;
select t.ai(:olive, 'claude-test');
insert into aiw_ids select 'ping notes', public.ai_ping('The parts come on Tuesday', null, 'aiwnotesc01');
select t.person(:olive);
select public.undo_ai((select a.id from public.activity a, aiw_ids p where p.k = 'ping notes' and a.action = 'ping'
  and a.ref->>'inbox_id' = p.id::text));
reset role;
select t.is((select count(*) from public.inbox n, aiw_ids p where p.k = 'ping notes' and n.id = p.id and n.read_at is not null
  and n.done_at is not null), 1, 'Olive undoes cl''s ping: it''s done in her inbox');
select t.is((select count(*) from public.activity where action = 'undo' and space_id = 'aiwaddhome1' and folder_id = 'aiwnotesc01'
  and summary = 'Olive undid Claude''s ping'), 1, '…logged');
-- Only what an AI added freely is undone here: claims, handoffs and the rest are undone by hand (letting go, handing
-- back), a person's own additions by a phone, and nobody undoes what's in someone else's log.
set role authenticated;
select t.person(:olive);
insert into aiw_res select 'olive note', public.ai_add_note('aiwnotesc01', 'My own note');
select t.refused(format('select public.undo_ai(%s)', id), '22023', 'can''t be undone here', 'Olive can''t undo ' || what) from (
  select (select min(a.id) from public.activity a where a.user_id = :olive and a.action = 'claim' and a.actor_conn is not null),
    'an AI''s claim'
  union all select (select max(a.id) from public.activity a where a.user_id = :olive and a.action = 'hand_off'
    and a.actor_conn is not null), 'an AI''s handoff'
  union all select (select max(a.id) from public.activity a where a.user_id = :olive and a.action = 'release'
    and a.actor_conn is not null), 'an AI''s release'
  union all select (select max(a.id) from public.activity a where a.user_id = :olive and a.action = 'undo'), 'an undo'
  union all select (select a.id from public.activity a, aiw_res r where r.k = 'olive note' and a.action = 'add_note'
    and a.ref->>'block_id' = r.r->>'block_id'), 'her own note') as v (id, what);
select t.refused($$select public.undo_ai(-1)$$, 'P0002', 'nothing to undo', 'an entry that isn''t there');
select t.person(:ed);
select t.refused(format('select public.undo_ai(%s)', (select v from aiw_k where k = 'notes note log')), 'P0002', 'nothing to undo',
  'Ed can''t undo what Olive''s AI did');
select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);
select t.refused($$select public.undo_ai(1)$$, '28000', 'not signed in', 'undoing, signed out');
reset role;
select t.is((select count(*) from public.blocks b, aiw_k k where k.k = 'notes note' and b.id = k.v and b.deleted_at is null), 1,
  '…cl''s note on Notes is still there');

-- Undo takes back only what's still exactly as the AI left it. Each time below, cl logs a task in Desk (Olive's own)
-- with a time and two lines, and adds a note; Olive then does something to it, as a phone would. Undoing the task is
-- refused, with nothing changed or logged; where what she did can be put back, undoing it then works.
select t.person(:olive);
insert into public.spaces (id, name, color, personal) values ('aiwunddesk1', 'Desk', 't', true), ('aiwunddesk2', 'Den', 't', true);
create function t.undo_case(what text, act text, msg text, back text default null, note_too boolean default false) returns void
language plpgsql as $$
declare
  f text;
  n text;
  a bigint;
  an bigint;
  olive constant text := '00000000-0000-0000-0000-0000000000a1';
begin
  perform t.ai(olive, 'claude-test');
  f := public.ai_log_task(what, 'aiwunddesk1', '{one, two}', null, '{"recur": "once", "date": "2026-12-30", "start_minute": 540}')->>'folder_id';
  n := public.ai_add_note(f, 'a note')->>'block_id';
  perform t.person(olive);
  select x.id into a from public.activity x where x.folder_id = f and x.action = 'log_task';
  select x.id into an from public.activity x where x.folder_id = f and x.action = 'add_note';
  execute replace(replace(act, '$f', quote_literal(f)), '$n', quote_literal(n));
  if msg is not null then
    perform t.undo_refused(a, msg, what);
    if note_too then perform t.undo_refused(an, msg, what || ' (the note)'); end if;
    if back is null then return; end if;
    execute replace(replace(back, '$f', quote_literal(f)), '$n', quote_literal(n));
  end if;
  perform public.undo_ai(a);
  perform t.is((select count(*) from public.folders x where x.id = f and x.deleted_at is null)
    + (select count(*) from public.blocks x where x.folder_id = f and x.deleted_at is null)
    + (select count(*) from public.schedules x where x.folder_id = f and x.deleted_at is null)
    + (select count(*) from public.placements x where x.folder_id = f and x.deleted_at is null), 0, what || ': undone, all of it');
end $$;
grant execute on function t.undo_case(text, text, text, text, boolean) to authenticated;
\set changed '\'this has changed since, so delete it on the idea instead\''
\set gone '\'this has moved or is already gone\''
set role authenticated;
select t.undo_case('she only opens it', $$update public.folders set touched_at = touched_at + 60000 where id = $f$$, null);
select t.undo_case('she changes the title', $$update public.folders set title = 'Mine' where id = $f$$, :changed,
  $$update public.folders set title = 'she changes the title' where id = $f$$);
select t.undo_case('she finishes it', $$update public.folders set completed_at = 5 where id = $f$$, :changed,
  $$update public.folders set completed_at = null where id = $f$$);
select t.undo_case('she edits a line', $$update public.blocks set body = 'mine' where folder_id = $f and body = 'one'$$, :changed,
  $$update public.blocks set body = 'one' where folder_id = $f and body = 'mine'$$);
select t.undo_case('she ticks a line', $$update public.blocks set checked = 1 where folder_id = $f and body = 'one'$$, :changed,
  $$update public.blocks set checked = 0 where folder_id = $f$$);
select t.undo_case('she deletes a line', $$update public.blocks set deleted_at = now() where folder_id = $f and body = 'one'$$, :gone,
  $$update public.blocks set deleted_at = null where folder_id = $f$$);
select t.undo_case('she adds a line', $$insert into public.blocks (space_id, id, folder_id, kind, body, position)
  values ('aiwunddesk1', 'aiwundline1', $f, 'text', 'mine', 9000)$$, :changed,
  $$update public.blocks set deleted_at = now() where id = 'aiwundline1'$$);
select t.undo_case('she changes its time', $$update public.schedules set start_minute = 600 where folder_id = $f$$, :changed,
  $$update public.schedules set start_minute = 540 where folder_id = $f$$);
select t.undo_case('she adds a time', $$insert into public.schedules (space_id, id, folder_id, recur, days, date)
  values ('aiwunddesk1', 'aiwundtime1', $f, 'once', '', '2026-12-31')$$, :changed,
  $$update public.schedules set deleted_at = now() where id = 'aiwundtime1'$$);
select t.undo_case('she checks in on it', $$insert into public.occurrences (space_id, id, folder_id, date, start_minute, duration_minutes,
  origin, status) values ('aiwunddesk1', 'aiwundocc01', $f, '2026-12-30', 540, 30, 'user', 'done')$$, :changed,
  $$update public.occurrences set deleted_at = now() where id = 'aiwundocc01'$$);
select t.undo_case('she puts it in Den too', $$insert into public.placements (space_id, folder_id) values ('aiwunddesk2', $f)$$, :changed,
  $$update public.placements set deleted_at = now() where space_id = 'aiwunddesk2' and folder_id = $f$$);
select t.undo_case('its new home came first', $$insert into public.folders (id, space_id, title, created_at, touched_at)
  values ($f, 'aiwunddesk2', 'its new home came first', 1, 1)$$, :gone);
select t.undo_case('she deletes it', $$update public.folders set deleted_at = now() where id = $f$$, :gone, null, true);
select t.undo_case('she makes the note a subtask', $$update public.blocks set kind = 'check' where id = $n$$, :changed,
  $$update public.blocks set kind = 'text' where id = $n$$, true);
select t.undo_case('she gives the note a time', $$insert into public.schedules (space_id, id, folder_id, recur, days, date, block_id)
  values ('aiwunddesk1', 'aiwundtime2', $f, 'once', '', '2026-12-31', $n)$$, :changed,
  $$update public.schedules set deleted_at = now() where id = 'aiwundtime2'$$, true);
select t.undo_case('she deletes the note', $$update public.blocks set deleted_at = now() where id = $n$$, null);
-- Logged in no Space, then filed into Den as a phone files it: a new home row there with its lines and placement, and
-- the old rows deleted.
select t.ai(:olive, 'claude-test');
insert into aiw_res select 'log filed', public.ai_log_task('Filed', null, '{one}');
reset role;
insert into aiw_k select 'filed', r->>'folder_id' from aiw_res where k = 'log filed';
insert into aiw_k select 'filed log', a.id::text from public.activity a, aiw_k k where k.k = 'filed' and a.folder_id = k.v and a.action = 'log_task';
set role authenticated;
select t.person(:olive);
insert into public.folders (space_id, id, title, created_at, touched_at) select 'aiwunddesk2', id, title, created_at, touched_at
  from public.folders where id = (select v from aiw_k where k = 'filed');
insert into public.placements (space_id, folder_id) select 'aiwunddesk2', v from aiw_k where k = 'filed';
insert into public.blocks (space_id, id, folder_id, kind, body, position, created_at)
  select 'aiwunddesk2', id, folder_id, kind, body, position, created_at from public.blocks where folder_id = (select v from aiw_k where k = 'filed');
update public.folders set deleted_at = now() where space_id = 'aiwunsort01' and id = (select v from aiw_k where k = 'filed');
update public.blocks set deleted_at = now() where space_id = 'aiwunsort01' and folder_id = (select v from aiw_k where k = 'filed');
select t.undo_refused((select v::bigint from aiw_k where k = 'filed log'), :gone, 'she filed it into Den');
select t.is((select count(*) from public.folders f, aiw_k k where k.k = 'filed' and f.id = k.v and f.space_id = 'aiwunddesk2'
  and f.deleted_at is null), 1, '…and it''s still there');
reset role;

-- In Shared, once Olive lets AIs work there: cl logs a task, and Ed's AI adds a note to it. Ed sees both, each with its
-- author (but not Olive's placement); each person undoes only what their own AI did.
set role authenticated;
select t.person(:olive);
select public.set_ai_allowed('aiwaddshr01', true);
select t.ai(:olive, 'claude-test');
insert into aiw_res select 'log fence', public.ai_log_task('Paint the fence', 'aiwaddshr01', '{buy paint}');
reset role;
insert into aiw_k select 'fence', r->>'folder_id' from aiw_res where k = 'log fence';
set role authenticated;
select t.ai(:ed, 'chatgpt-test');
insert into aiw_res select 'ed note', public.ai_add_note((select v from aiw_k where k = 'fence'), 'Green, not blue');
select t.person(:ed);
select t.is((select count(*) from public.blocks b, aiw_k k, aiw_ids c, aiw_ids e where k.k = 'fence' and c.k = 'cl' and e.k = 'ed'
  and b.folder_id = k.v and ((b.body = 'buy paint' and b.author_conn = c.id) or (b.body = 'Green, not blue' and b.author_conn = e.id))), 2,
  'Ed sees the task cl logged in Shared, and his AI''s note on it, each with its author');
select t.is((select count(*) from public.placements p, aiw_k k where k.k = 'fence' and p.folder_id = k.v), 0, '…not Olive''s placement');
select t.refused(format('select public.undo_ai(%s)', (select a.id from public.activity a, aiw_k k where k.k = 'fence'
  and a.folder_id = k.v and a.action = 'log_task')), 'P0002', 'nothing to undo', 'Ed can''t undo what Olive''s AI logged');
select t.person(:olive);
select t.refused(format('select public.undo_ai(%s)', (select a.id from public.activity a, aiw_res r where r.k = 'ed note'
  and a.action = 'add_note' and a.ref->>'block_id' = r.r->>'block_id')), 'P0002', 'nothing to undo',
  'Olive can''t undo what Ed''s AI added');
select t.undo_refused((select a.id from public.activity a, aiw_k k where k.k = 'fence' and a.folder_id = k.v and a.action = 'log_task'),
  :changed, 'another AI added a note to cl''s task');
select t.person(:ed);
select public.undo_ai((select a.id from public.activity a, aiw_res r where r.k = 'ed note' and a.action = 'add_note'
  and a.ref->>'block_id' = r.r->>'block_id'));
reset role;
select t.is((select count(*) from public.blocks b, aiw_res r where r.k = 'ed note' and b.id = r.r->>'block_id'
  and b.deleted_at is not null), 1, 'Ed undoes his AI''s note');
select t.is((select count(*) from public.activity where action = 'undo' and user_id = :ed and space_id = 'aiwaddshr01'
  and summary = 'Ed undid ChatGPT''s note'), 1, '…logged in his log, in Shared');

-- ── An AI can't flood a Space ──────────────────────────────────────────────────────────────────────────────────────
-- As much as a task may hold: 200 points, or 100,000 characters in all.
select t.person(:olive);
insert into public.spaces (id, name, color, personal) values ('aiwflood001', 'Flood', 't', true);
insert into public.folders (id, space_id, title, created_at, touched_at) values ('aiwfloodi01', 'aiwflood001', 'I', 1, 1);
set role authenticated;
select t.ai(:olive, 'claude-test');
select public.ai_log_task('Many', 'aiwflood001', array_fill('p'::text, array[200]));
select public.ai_log_task('', 'aiwflood001', array_fill(repeat('p', 20000), array[4]), repeat('n', 20000));
reset role;
select t.is((select count(*) from public.blocks where space_id = 'aiwflood001'), 205, '200 points, and 100,000 characters, are fine');
-- And at most 300 additions an hour from one AI. Busy added 299 in the last hour (and one before that).
set role authenticated;
select t.person(:olive);
insert into aiw_ids select 'busy', public.connect_ai('busy-test', 'Busy', 'local');
reset role;
insert into public.activity (user_id, space_id, folder_id, actor_user, actor_conn, action, summary, at)
  select :olive, 'aiwflood001', 'aiwfloodi01', :olive, i.id, (array['log_task', 'add_note', 'ping'])[1 + n % 3], 'Busy',
    now() - case when n = 0 then interval '61 minutes' else interval '59 minutes' end
  from generate_series(0, 299) n, aiw_ids i where i.k = 'busy';
set role authenticated;
select t.ai(:olive, 'busy-test');
select public.ai_claim('aiwfloodi01');
select public.ai_add_note('aiwfloodi01', 'the 300th');
select t.refused(stmt, 'P0001', 'that''s a lot at once: wait a little and try again', 'the 301st: ' || stmt) from (values
  ($$select public.ai_add_note('aiwfloodi01', 'one more')$$), ($$select public.ai_log_task('One more', 'aiwflood001')$$),
  ($$select public.ai_ping('One more', null, 'aiwfloodi01')$$), ($$select public.ai_release('aiwfloodi01', 'one more')$$)) as v (stmt);
select t.is((select count(*) from public.work where folder_id = 'aiwfloodi01' and state = 'claimed'), 1, '…the refused release let nothing go');
select public.ai_release('aiwfloodi01');
select t.ai(:olive, 'claude-test');
select public.ai_add_note('aiwfloodi01', 'from cl');
reset role;
insert into public.activity (user_id, space_id, folder_id, actor_user, action, summary)
  select :olive, 'aiwflood001', 'aiwfloodi01', :olive, 'add_note', 'Olive' from generate_series(1, 300);
set role authenticated;
select t.person(:olive);
select public.ai_add_note('aiwfloodi01', 'from Olive');
reset role;
select t.is((select count(*) from public.blocks where folder_id = 'aiwfloodi01'), 3,
  'the 300th lands, and another AI and a person aren''t held back by it');

-- gp is on B, and C waits on it (cl handed it on). Disconnecting gp leaves both with nobody on them.
set role authenticated;
select t.ai(:olive, 'gpt-test');
select public.ai_claim('aiwtaskb001');
select t.refused($$update public.activity set summary = 'x'$$, '42501', 'permission denied for table activity', 'gp can''t change the log');
select t.refused($$delete from public.activity$$, '42501', 'permission denied for table activity', '…or delete from it');
select t.ai(:olive, 'claude-test');
select public.ai_hand_off('aiwtaskc001', 'Over to you', (select id from aiw_ids where k = 'gp'));
select public.ai_claim('aiwtaskf001');
reset role;
select t.is((select count(*) from public.work w, aiw_ids i where i.k = 'gp' and w.holder_conn = i.id
  and ((w.folder_id = 'aiwtaskb001' and w.state = 'claimed') or (w.folder_id = 'aiwtaskc001' and w.state = 'waiting'))), 2,
  'gp is on B, and C waits on it');
select t.is((select count(*) from public.inbox n, aiw_ids i where i.k = 'gp' and n.to_conn = i.id and n.folder_id = 'aiwtaskc001'
  and n.message = 'Over to you'), 1, '…with the message in gp''s inbox');
select t.is((select count(*) from public.activity where action = 'hand_off' and folder_id = 'aiwtaskc001'
  and summary = 'Claude handed this to GPT'), 1, '…logged');
insert into aiw_log select 'held', max(id), t.log_upto(max(id)) from public.activity;
-- cl's claim on F falls due just before: the disconnect lets it run out first, as every call does.
update public.work set claim_expires_at = now() - interval '1 second' where folder_id = 'aiwtaskf001';
set role authenticated;
select t.person(:olive);
select public.disconnect_ai((select id from aiw_ids where k = 'gp'));
reset role;
select t.is((select count(*) from public.work where folder_id in ('aiwtaskb001', 'aiwtaskc001') and state = 'open'
  and holder_user is null and holder_conn is null and claim_expires_at is null and since > now() - interval '5 seconds'), 2,
  'disconnect_ai(gp): B and C have nobody on them');
select t.is((select count(*) from public.activity a, aiw_ids i where i.k = 'gp' and a.action = 'dropped'
  and a.space_id = 'aiwtasks001' and a.folder_id in ('aiwtaskb001', 'aiwtaskc001') and a.user_id = :olive
  and a.actor_user is null and a.actor_conn is null and a.summary = 'GPT can''t work here any more, so nobody is on this'
  and a.ref = jsonb_build_object('user', :olive, 'connection', i.id)), 2, '…each logged in T');
select t.is((select count(*) from public.work where folder_id = 'aiwtaskf001' and state = 'open' and holder_user is null
  and holder_conn is null and expired_at is not null), 1, '…and cl''s claim on F, due, ran out in the same call');
select t.is((select count(*) from public.activity where folder_id = 'aiwtaskf001' and action = 'claim_ran_out'
  and summary = 'Claude''s claim ran out'), 1, '…logged');
select t.is((select count(*) from public.activity a, aiw_ids i where i.k = 'gp' and a.action = 'disconnected'
  and a.space_id is null and a.ref = jsonb_build_object('connection', i.id)), 1, '…and the disconnect in Olive''s own log');
-- A handoff to gp that raced its disconnect (committing just after it) would leave a task waiting on it. The next call
-- by anyone frees it.
update public.work w set state = 'waiting', holder_user = :olive, holder_conn = i.id, since = now() from aiw_ids i
  where i.k = 'gp' and w.folder_id = 'aiwtaskb001';
set role authenticated;
select t.ai(:olive, 'claude-test');
select t.refused($$select public.ai_hand_off('aiwtaskd001', 'Yours', (select id from aiw_ids where k = 'gp'))$$, '22023',
  'no such connection', 'cl can''t hand D to gp now: it''s disconnected');
select t.refused($$select public.ai_ping('Hi', (select id from aiw_ids where k = 'gp'))$$, '22023', 'no such connection', '…or ping it');
select public.ai_claim('aiwtaskd001');
reset role;
select t.is((select count(*) from public.work where folder_id = 'aiwtaskb001' and state = 'open' and holder_conn is null), 1,
  'a task left waiting on a disconnected AI is freed by the next call');
select t.is((select count(*) from public.activity where action = 'dropped' and folder_id = 'aiwtaskb001'), 2, '…and logged');

-- cl is disconnected: what it held goes to nobody, and with its token still valid every call is refused.
set role authenticated;
select t.person(:olive);
select public.disconnect_ai((select id from aiw_ids where k = 'cl'));
reset role;
select t.is((select count(*) from public.work where holder_conn = (select id from aiw_ids where k = 'cl')), 0, 'cl holds nothing now');
select t.is((select count(*) from public.work where folder_id = 'aiwtaskd001' and state = 'open' and holder_user is null), 1,
  '…D has nobody on it');
delete from aiw_digest;
insert into aiw_digest select t.digest();
set role authenticated;
select t.ai(:olive, 'claude-test');
select t.refused(stmt, '42501', 'this AI isn''t connected', 'revoked cl: ' || stmt) from (values
  ($$select public.ai_claim('aiwtaskd001')$$), ($$select public.ai_release('aiwtaskd001', 'bye')$$),
  ($$select public.ai_hand_off('aiwtaskd001', 'Yours')$$), ($$select public.ai_ping('Still here')$$),
  ($$select public.ai_mark_read((select id from aiw_ids where k = 'ping gp'))$$),
  ($$select public.ai_mark_done((select id from aiw_ids where k = 'to olive'))$$),
  ($$select public.ai_log_task('Still here', 'aiwaddhome1')$$), ($$select public.ai_add_note('aiwnotesc01', 'Still here')$$)) as v (stmt);
select t.refused($$select public.undo_ai((select v::bigint from aiw_k where k = 'notes note log'))$$, '42501',
  'not for AI connections', 'revoked cl: undo_ai');
select t.sees_nothing('revoked cl');
reset role;
select t.unchanged((select d from aiw_digest), 'revoked cl''s calls changed nothing');
-- What cl added stays labelled as cl's, and Olive can still undo it.
select t.is((select count(*) from public.blocks b, aiw_k k, aiw_ids i where k.k = 'notes note' and i.k = 'cl' and b.id = k.v
  and b.author_conn = i.id and b.deleted_at is null), 1, 'cl''s note on Notes is still cl''s');
set role authenticated;
select t.person(:olive);
select public.undo_ai((select v::bigint from aiw_k where k = 'notes note log'));
reset role;
select t.is((select count(*) from public.blocks b, aiw_k k where k.k = 'notes note' and b.id = k.v and b.deleted_at is not null), 1,
  '…and Olive undoes it, cl disconnected');
-- Sharing Home blanks its deleted lines, as it blanks the rest of what was deleted there: who wrote them too.
select t.is((select count(*) from public.blocks where space_id = 'aiwaddhome1' and deleted_at is not null
  and author_conn is not null), 6, 'Home has six deleted lines an AI wrote');
set role authenticated;
select t.person(:olive);
select public.share_personal('aiwaddhome1');
reset role;
select t.is((select count(*) from public.blocks where space_id = 'aiwaddhome1' and deleted_at is not null
  and author_conn is not null), 0, '…and sharing it blanks who wrote them');

-- The log only grew: every row from before these calls, and every row they wrote, is as it was.
select t.is((select count(*) from aiw_log where t.log_upto(upto) = d), 2, 'not one row of the log changed, through any of it');
select t.is(((select max(id) from public.activity) > (select upto from aiw_log where k = 'held'))::int, 1, '…while it grew');

-- Zed, back in R, claims K2; then his account is deleted. His hold goes with the next call, logged in R in its owner's
-- log (his own is gone), and Olive can take K2.
select t.person(:olive);
insert into public.members (space_id, user_id, role, display_name) values ('aiwrshare01', :zed, 'editor', 'Zed');
set role authenticated;
select t.person(:zed);
select public.ai_claim('aiwrtaskk02');
reset role;
delete from auth.users where id = :zed;
set role authenticated;
select t.person(:olive);
select public.ai_claim('aiwrtaskk02');
reset role;
select t.is((select count(*) from public.activity where folder_id = 'aiwrtaskk02' and action = 'dropped' and user_id = :olive
  and space_id = 'aiwrshare01' and summary = 'Someone can''t work here any more, so nobody is on this'
  and ref = jsonb_build_object('user', :zed, 'connection', null)), 1, 'Zed''s account deleted: his hold on K2 goes, logged');
select t.is((select count(*) from public.work where folder_id = 'aiwrtaskk02' and state = 'claimed' and holder_user = :olive), 1,
  '…and Olive takes K2');

-- ── Leaving, joining and deleting a Space ──────────────────────────────────────────────────────────────────────────
-- Ana shares Boat with Ben, AIs allowed. Ben's AI logs a task and adds a note.
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000a4'), ('00000000-0000-0000-0000-0000000000a5');
\set ana '\'00000000-0000-0000-0000-0000000000a4\''
\set ben '\'00000000-0000-0000-0000-0000000000a5\''
select t.person(:ana);
insert into public.spaces (id, name, color) values ('aiwboat0001', 'Boat', 't'), ('aiwboat0002', 'Sail', 't');
insert into public.members (space_id, user_id, role, display_name) values ('aiwboat0001', :ben, 'editor', 'Ben'),
  ('aiwboat0002', :ben, 'editor', 'Ben');
set role authenticated;
select t.person(:ana);
select public.set_ai_allowed('aiwboat0001', true);
select t.person(:ben);
insert into aiw_ids select 'ben', public.connect_ai('ben-test', 'Bot', 'other');
select t.ai(:ben, 'ben-test');
insert into aiw_res select 'log hull', public.ai_log_task('Paint the hull', 'aiwboat0001', '{sand it}');
insert into aiw_res select 'log mast', public.ai_log_task('Fix the mast', 'aiwboat0001', '{climb it}');
select public.ai_add_note((select r->>'folder_id' from aiw_res where k = 'log hull'), 'two coats');
-- Ben leaves. What his AI did there isn't his to undo any more.
reset role;
delete from public.members where space_id = 'aiwboat0001' and user_id = :ben;
insert into aiw_k select 'hull log', a.id::text from public.activity a, aiw_res r where r.k = 'log hull' and a.action = 'add_note'
  and a.folder_id = r.r->>'folder_id';
set role authenticated;
select t.person(:ben);
select t.refused(format('select public.undo_ai(%s)', (select v from aiw_k where k = 'hull log')), 'P0002', 'nothing to undo',
  'Ben left Boat: he can''t undo there');
-- Ana deletes the mast idea with its line still live, and Olive joins: the line is deleted and blanked for her, who
-- wrote it too, and stamped, so every phone hears of the delete. A live line keeps its author.
select t.person(:ana);
update public.folders set deleted_at = now() where title = 'Fix the mast' and space_id = 'aiwboat0001';
insert into public.invites (space_id) values ('aiwboat0001');
reset role;
create temp table aiw_mast as select b.id, b.txid, (select code from public.invites where space_id = 'aiwboat0001') as code
  from public.blocks b, aiw_res r where r.k = 'log mast' and b.folder_id = r.r->>'folder_id';
grant select on aiw_mast to authenticated;
set role authenticated;
select t.person(:olive);
select public.join_space((select code from aiw_mast), 'Olive');
reset role;
select t.is((select count(*) from public.blocks b, aiw_mast m where b.id = m.id and b.deleted_at is not null and b.body = ''
  and b.author_conn is null and b.txid > m.txid), 1, 'Olive joins Boat: the orphaned line is blank, its author too, and stamped');
select t.is((select count(*) from public.blocks b, aiw_ids i where i.k = 'ben' and b.body = 'sand it' and b.author_conn = i.id), 1,
  '…and a live one still says who wrote it');
-- A time assigned to someone (as Ben's in Sail, last changed by him) is unassigned as its Space is deleted, and that
-- keeps no history: there's no Space left to keep it in. Else neither the Space nor its owner's account could go.
select t.person(:ana);
insert into public.folders (id, space_id, title, created_at, touched_at) values ('aiwboatfol1', 'aiwboat0001', 'F', 1, 1),
  ('aiwboatfol2', 'aiwboat0002', 'F', 1, 1);
insert into public.schedules (id, space_id, folder_id, recur, date, assigned_to) values
  ('aiwboatsch1', 'aiwboat0001', 'aiwboatfol1', 'once', '2026-12-30', :olive), ('aiwboatsch2', 'aiwboat0002', 'aiwboatfol2', 'once', '2026-12-30', :ben);
set role authenticated;
select t.person(:ben);
update public.schedules set date = '2026-12-31' where id = 'aiwboatsch2';
select t.is((select count(*) from public.history where row_id = 'aiwboatsch2' and old->>'date' = '2026-12-30'), 1,
  'someone else''s edit still keeps history');
select t.person(:ana);
delete from public.spaces where id = 'aiwboat0002';
reset role;
select t.is((select count(*) from public.spaces where id = 'aiwboat0002'), 0, 'Ana stops sharing Sail: it''s deleted');
select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);
delete from auth.users where id = :ana;
select t.is((select count(*) from public.spaces where id = 'aiwboat0001'), 0, 'Ana''s account is deleted, and Boat with it');
delete from auth.users where id = :ben;

-- ── Leave nothing behind ───────────────────────────────────────────────────────────────────────────────────────────
-- Deleting the accounts deletes everything of theirs, connections and log included.
-- Olive's own: old disconnected, "by old", cl's ping to gp, her 2,000-character ping, tok disconnected, tok's ping, gp
-- disconnected, cl disconnected.
select t.is((select count(*) from public.activity where user_id = :olive and space_id is null), 8, 'Olive''s own log has rows');
select t.is(((select count(*) from public.work where space_id like 'aiw%') > 0 and (select count(*) from public.inbox) > 0)::int, 1,
  'there''s work and inbox to delete');
-- Ed's goes first: his AI's note is in Shared, Olive's. It stays, naming no AI, and that isn't an edit: its stamp is as
-- it was, so no phone pulls it again, and no history is kept of it.
create temp table aiw_note as select b.id, b.txid, b.updated_by, b.updated_at, b.body from public.blocks b, aiw_res r
  where r.k = 'ed note' and b.id = r.r->>'block_id' and b.author_conn is not null;
select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);
delete from auth.users where id = :ed;
select t.is((select count(*) from public.blocks b, aiw_note n where b.id = n.id and b.author_conn is null and b.body = n.body
  and b.txid = n.txid and b.updated_by = n.updated_by and b.updated_at = n.updated_at), 1,
  'Ed''s account deleted: his AI''s line stays in Shared, as it was, naming no AI');
select t.is((select count(*) from public.history h, aiw_note n where h.tbl = 'blocks' and h.row_id = n.id), 0, '…with no history of that');
delete from auth.users where id in (:olive, :ed, :zed);
select t.is((select count(*) from public.connections where user_id in (:olive, :ed, :zed)), 0, 'deleting an account deletes its connections');
select t.is((select count(*) from public.activity where user_id in (:olive, :ed, :zed)), 0, '…and its log');
select t.is((select count(*) from public.spaces where id like 'aiw%'), 0, '…and its Spaces');
select t.is((select count(*) from public.work where space_id like 'aiw%'), 0, '…their work');
select t.is((select count(*) from public.inbox where user_id in (:olive, :ed, :zed)), 0, '…and their inboxes');
reset role;
drop schema t cascade;
