-- AI work layer, part 1: the safety line (plan 2026-12-21-ai-work-layer.md). An AI app's OAuth token has its person's
-- rights plus a client_id claim. With that claim nothing can be written to the synced tables, directly or through any
-- function, and the AI reads only while its connection is live, and only its person's own Spaces and the shared ones
-- whose owner let AIs work there. Also: connections, "AIs can work here", and the activity log nobody can change.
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
      'placements', 'activity', 'connections'] loop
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
      'placements', 'activity', 'connections'] loop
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
    ('public.guard_activity()', 0)) as v (f, want),
  (values ('anon'), ('authenticated')) as rr (r);
select t.is((select count(*) from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
  where p.oid = f::regprocedure and a.grantee = 0), 0, f || ': not PUBLIC')
  from (values ('public.is_ai()'), ('public.ai_conn()'), ('public.ai_can_see(text)'), ('public.connect_ai(text, text, text)'),
    ('public.rename_ai(uuid, text)'), ('public.disconnect_ai(uuid)'), ('public.set_ai_allowed(text, boolean)'),
    ('public.not_ai()'), ('public.me_conn()'), ('public.guard_activity()')) as v (f);
select t.is((has_any_column_privilege(r, tb, 'insert') or has_any_column_privilege(r, tb, 'update')
    or has_table_privilege(r, tb, 'delete') or has_table_privilege(r, tb, 'truncate'))::int, 0, tb || ': no writes for ' || r)
  from (values ('public.connections'), ('public.activity')) as v (tb), (values ('anon'), ('authenticated')) as rr (r);
select t.is(has_any_column_privilege('anon', tb, 'select')::int, 0, tb || ': anon reads nothing')
  from (values ('public.connections'), ('public.activity')) as v (tb);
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
  (21, $$delete from public.members where space_id = 'aiwshared01' and user_id = '00000000-0000-0000-0000-0000000000a2'$$);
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

-- ── Leave nothing behind ───────────────────────────────────────────────────────────────────────────────────────────
-- Deleting the accounts deletes everything of theirs, connections and log included.
select t.is((select count(*) from public.activity where user_id = :olive and space_id is null), 2, 'Olive''s own log has rows');
delete from auth.users where id in (:olive, :ed, :zed);
select t.is((select count(*) from public.connections where user_id in (:olive, :ed, :zed)), 0, 'deleting an account deletes its connections');
select t.is((select count(*) from public.activity where user_id in (:olive, :ed, :zed)), 0, '…and its log');
select t.is((select count(*) from public.spaces where id like 'aiw%'), 0, '…and its Spaces');
reset role;
drop schema t cascade;
