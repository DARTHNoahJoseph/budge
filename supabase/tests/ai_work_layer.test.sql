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
    ('public.can_work(text, uuid, uuid)'), ('public.actor_name(uuid, uuid, text)'), ('public.log(uuid, text, text, uuid, uuid, text, text, jsonb)')) as v (f);
-- What an AI works through: each notes its connection as seen (a write), so none may be marked stable, where Postgres
-- could skip or reuse a call; each runs as the tables' owner, checking first.
select t.is((select count(*) from pg_proc p where p.oid = f::regprocedure and p.provolatile = 'v' and p.prosecdef), 1,
  f || ': volatile, security definer')
  from (values ('public.ai_claim(text, text)'), ('public.ai_release(text, text, text)'),
    ('public.ai_hand_off(text, text, uuid, text)'), ('public.ai_ping(text, uuid, text, text)'), ('public.ai_mark_read(uuid)'),
    ('public.ai_mark_done(uuid)')) as v (f);
-- An AI can never hard-delete anything: no function it works through, or that they call, has a delete in it.
select t.is((select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array['ai_claim',
    'ai_release', 'ai_hand_off', 'ai_ping', 'ai_mark_read', 'ai_mark_done', 'task_row', 'task_work', 'expire_claims',
    'drop_holds', 'can_work', 'actor_name', 'log', 'me_conn']) and p.prosrc ~* '\mdelete\M'), 0, 'no AI function deletes');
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

-- An idea that moves to another Space of hers takes its work row along (its row in the old Space is a tombstone).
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
  and w.space_id = 'aiwtasksu01' and w.state = 'claimed' and w.holder_conn = i.id), 1,
  'M moved to U: its work row moved with it, still cl''s');
select t.is((select count(*) from public.work where folder_id = 'aiwtaskm001'), 1, '…the only one');
select t.is((select count(*) from public.activity where folder_id = 'aiwtaskm001' and action = 'claim'), 1, '…and that was a renewal');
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
select t.is(t.truth('work', 'aiwtasks001'), 3, 'T''s tasks: A, D and E (a ping about B didn''t make it one; M moved)');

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

-- ── A work row moves only out of a Space the caller may see ────────────────────────────────────────────────────────
-- Olive's AI claims X3 in Q, her own; X3 is deleted there. Ed makes an idea of his own with X3's id and claims it.
-- Q's work row stays in Q: Ed can't pull it out of a Space of Olive's.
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
select t.is((select count(*) from public.work w, aiw_ids i where i.k = 'cl' and w.folder_id = 'aiwmovex003'
  and w.space_id = 'aiwqspace01' and w.state = 'claimed' and w.holder_conn = i.id), 1, 'Q''s work row stays in Q, still cl''s');
select t.is((select count(*) from public.work where folder_id = 'aiwmovex003' and space_id = 'aiwedspace1' and holder_user = :ed), 1,
  '…and Ed''s idea gets its own');

-- ── A task that's done is done: no claiming it, letting it go or handing it on ─────────────────────────────────────
update public.work set state = 'done' where folder_id = 'aiwtaske001';
set role authenticated;
select t.ai(:olive, 'claude-test');
select t.refused(stmt, 'P0001', 'this is done', 'E is done: ' || stmt) from (values ($$select public.ai_claim('aiwtaske001')$$),
  ($$select public.ai_release('aiwtaske001')$$), ($$select public.ai_hand_off('aiwtaske001', 'Yours')$$)) as v (stmt);
reset role;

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
  ($$select public.ai_mark_done((select id from aiw_ids where k = 'to olive'))$$)) as v (stmt);
select t.sees_nothing('revoked cl');
reset role;
select t.unchanged((select d from aiw_digest), 'revoked cl''s calls changed nothing');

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

-- ── Leave nothing behind ───────────────────────────────────────────────────────────────────────────────────────────
-- Deleting the accounts deletes everything of theirs, connections and log included.
-- Olive's own: old disconnected, "by old", cl's ping to gp, her 2,000-character ping, tok disconnected, tok's ping, gp
-- disconnected, cl disconnected.
select t.is((select count(*) from public.activity where user_id = :olive and space_id is null), 8, 'Olive''s own log has rows');
select t.is(((select count(*) from public.work where space_id like 'aiw%') > 0 and (select count(*) from public.inbox) > 0)::int, 1,
  'there''s work and inbox to delete');
delete from auth.users where id in (:olive, :ed, :zed);
select t.is((select count(*) from public.connections where user_id in (:olive, :ed, :zed)), 0, 'deleting an account deletes its connections');
select t.is((select count(*) from public.activity where user_id in (:olive, :ed, :zed)), 0, '…and its log');
select t.is((select count(*) from public.spaces where id like 'aiw%'), 0, '…and its Spaces');
select t.is((select count(*) from public.work where space_id like 'aiw%'), 0, '…their work');
select t.is((select count(*) from public.inbox where user_id in (:olive, :ed, :zed)), 0, '…and their inboxes');
reset role;
drop schema t cascade;
