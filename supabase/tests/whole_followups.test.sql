-- Whole-Budge sync, follow-ups (plan 2026-12-21-whole-budge-followups.md): lines under a deleted idea are blanked
-- when a Space is shared in place or joined; a Space shared in place reaches every phone whole; one personal Space per
-- phone Space. Runs as the real API role (authenticated / anon) with a JWT "sub", like whole_budge.test.sql. Any
-- failed check raises and stops the run.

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
grant execute on all functions in schema t to anon, authenticated;

-- People: Olive (owner), Ed (joins), Mal (another member, and an outsider to Olive's own Spaces).
insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002'), ('00000000-0000-0000-0000-000000000004')
  on conflict do nothing;
\set olive '\'00000000-0000-0000-0000-000000000001\''
\set ed    '\'00000000-0000-0000-0000-000000000002\''
\set mal   '\'00000000-0000-0000-0000-000000000004\''

-- ── blank_orphans is internal: no phone calls it ─────────────────────────────────────────────────────────────────
select t.is(has_function_privilege('anon', 'public.blank_orphans(text)', 'execute')::int, 0, 'blank_orphans: not anon');
select t.is(has_function_privilege('authenticated', 'public.blank_orphans(text)', 'execute')::int, 0, 'blank_orphans: not authenticated');
select t.is(has_function_privilege('authenticated', 'public.share_personal(text)', 'execute')::int, 1, 'share_personal: still authenticated');
select t.is(has_function_privilege('anon', 'public.share_personal(text)', 'execute')::int, 0, 'share_personal: still not anon');
select t.is(has_function_privilege('authenticated', 'public.join_space(text, text)', 'execute')::int, 1, 'join_space: still authenticated');

-- ── Lines under a deleted idea, when a Space is shared in place ───────────────────────────────────────────────────
-- Olive's personal Space: an idea she deleted whose line, time and check-in are still live on the server (only the
-- idea's row is marked deleted, as when an idea moves and leaves its old lines behind), and an idea she keeps.
-- (Fixtures made as the database, with Olive as the caller, so the ids read well.)
select set_config('request.jwt.claim.sub', :olive, false);
insert into public.spaces (id, name, color, personal) values ('wforphshar1', 'P', 't', true);
insert into public.folders (id, space_id, title, created_at, touched_at) values
  ('folder0wfa1', 'wforphshar1', 'deleted idea', 1, 1), ('folder0wfa2', 'wforphshar1', 'kept idea', 1, 1);
insert into public.blocks (id, space_id, folder_id, kind, body, position) values
  ('block0wfa01', 'wforphshar1', 'folder0wfa1', 'check', 'secret', 1),
  ('block0wfa02', 'wforphshar1', 'folder0wfa2', 'text', 'kept line', 1);
insert into public.schedules (id, space_id, folder_id, recur, days, start_minute, duration_minutes, assigned_to) values
  ('sched0wfa01', 'wforphshar1', 'folder0wfa1', 'weekly', '1', 600, 30, :olive);
insert into public.occurrences (id, space_id, folder_id, schedule_id, date, start_minute, duration_minutes, origin, status, assigned_to) values
  ('occur0wfa01', 'wforphshar1', 'folder0wfa1', 'sched0wfa01', '2026-12-21', 600, 30, 'user', 'done', :olive);
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
update public.folders set deleted_at = now() where id = 'folder0wfa1';
reset role;
create temp table wfa_before as
  select 'blocks' as tbl, id, txid from public.blocks where space_id = 'wforphshar1'
  union all select 'schedules', id, txid from public.schedules where space_id = 'wforphshar1'
  union all select 'occurrences', id, txid from public.occurrences where space_id = 'wforphshar1';
select t.is((select count(*) from public.blocks where id = 'block0wfa01' and deleted_at is null and body = 'secret'), 1,
  'before: the line under the deleted idea is live');
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
select public.share_personal('wforphshar1');
reset role;
select t.is((select count(*) from public.spaces where id = 'wforphshar1' and not personal), 1, 'share: P is shared');
select t.is((select count(*) from public.blocks where id = 'block0wfa01' and deleted_at is not null and body = '' and kind = 'text'
  and checked = 0 and position = 0 and folder_id = 'folder0wfa1'), 1, 'share: the line under the deleted idea is deleted and blank');
select t.is((select count(*) from public.schedules where id = 'sched0wfa01' and deleted_at is not null and recur = 'once'
  and days is null and start_minute is null and duration_minutes is null and assigned_to is null), 1, '…and its time');
select t.is((select count(*) from public.occurrences where id = 'occur0wfa01' and deleted_at is not null and date = ''
  and start_minute = 0 and status = '' and origin = '' and assigned_to is null), 1, '…and its check-in');
select t.is((select count(*) from wfa_before b where b.id in ('block0wfa01', 'sched0wfa01', 'occur0wfa01') and b.txid < case b.tbl
  when 'blocks' then (select r.txid from public.blocks r where r.space_id = 'wforphshar1' and r.id = b.id)
  when 'schedules' then (select r.txid from public.schedules r where r.space_id = 'wforphshar1' and r.id = b.id)
  else (select r.txid from public.occurrences r where r.space_id = 'wforphshar1' and r.id = b.id) end), 3,
  '…each with a fresh stamp (an ordinary delete)');
select t.is((select count(*) from public.blocks r join wfa_before b on b.tbl = 'blocks' and b.id = r.id
  where r.id = 'block0wfa02' and r.txid = b.txid and r.body = 'kept line' and r.deleted_at is null), 1, 'the kept idea''s line is as it was');
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
select t.is((select count(*) from jsonb_array_elements(public.pull_whole('0')->'blocks') b where b->>'body' = 'secret'), 0,
  'Olive''s pull_whole has no line saying secret');
reset role;

-- ── Lines under a deleted idea, when someone joins ───────────────────────────────────────────────────────────────
-- Olive's shared Space S, with Mal in it: Olive wrote a line and Mal changed it (its history holds Olive's words);
-- then the idea was deleted, only its row. And an idea that stays, with its line.
select set_config('request.jwt.claim.sub', :olive, false);
insert into public.spaces (id, name, color) values ('wforphjoin1', 'S', 't');
insert into public.members (space_id, user_id, role) values ('wforphjoin1', :mal, 'editor');
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
insert into public.folders (id, space_id, title, created_at, touched_at) values
  ('folder0wfb1', 'wforphjoin1', 'doomed idea', 1, 1), ('folder0wfb2', 'wforphjoin1', 'staying idea', 1, 1);
insert into public.blocks (id, space_id, folder_id, kind, body, position) values
  ('block0wfb01', 'wforphjoin1', 'folder0wfb1', 'text', 'secret', 1),
  ('block0wfb02', 'wforphjoin1', 'folder0wfb2', 'text', 'staying line', 1);
select set_config('request.jwt.claim.sub', :mal, false);
update public.blocks set body = 'secret, and more' where id = 'block0wfb01';
select set_config('request.jwt.claim.sub', :olive, false);
update public.folders set deleted_at = now() where id = 'folder0wfb1';
insert into public.invites (space_id) values ('wforphjoin1');
reset role;
select t.is((select count(*) from public.history where space_id = 'wforphjoin1' and old::text like '%secret%'), 1,
  'before: Mal''s edit kept Olive''s words in the history');
create temp table wfb_before as select id, txid from public.blocks where space_id = 'wforphjoin1';
create temp table wfb_codes as select code from public.invites where space_id = 'wforphjoin1';
grant select on wfb_codes to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub', :ed, false);
select public.join_space((select code from wfb_codes), 'Ed');
create temp table wfb_ed as select public.pull_whole('0') as j, public.pull('0') as old;
reset role;
select t.is((select count(*) from public.members where space_id = 'wforphjoin1' and user_id = :ed), 1, 'join: Ed is in');
select t.is((select count(*) from public.blocks where id = 'block0wfb01' and deleted_at is not null and body = ''), 1,
  'join: the line under the deleted idea is deleted and blank');
select t.is((select count(*) from public.blocks r join wfb_before b on b.id = r.id where r.id = 'block0wfb01' and r.txid > b.txid), 1,
  '…with a fresh stamp');
select t.is((select count(*) from public.history where space_id = 'wforphjoin1' and old::text like '%secret%'), 0,
  'no history in S holds its words, the history from Mal''s edit included');
select t.is((select count(*) from public.blocks r join wfb_before b on b.id = r.id
  where r.id = 'block0wfb02' and r.txid = b.txid and r.body = 'staying line' and r.deleted_at is null), 1,
  'the line under the idea that stays is unchanged');
select t.is((select (j::text like '%secret%' or old::text like '%secret%')::int from wfb_ed), 0, 'Ed''s pulls have none of it');

-- ── A Space shared in place reaches every phone whole ─────────────────────────────────────────────────────────────
-- A phone of Olive's that skipped her own Spaces (an older build, or whole-Budge sync off) hears of one once it's
-- shared, and needs all its live rows, not only what changed after its cursor. What was deleted there still goes only
-- by its own stamp: a phone that already heard of a delete is never sent a stale one again.
-- In New: f1, live, with a line and Olive's placement; f2 and its line deleted (and f2's placement taken back) before
-- the cursor; f3 deleted after it.
select set_config('request.jwt.claim.sub', :olive, false);
insert into public.spaces (id, name, color, personal) values ('wfsharedold', 'Old', 't', true), ('wfsharednew', 'New', 't', true);
insert into public.folders (id, space_id, title, created_at, touched_at) values
  ('folder0wfc0', 'wfsharedold', 'shared before', 1, 1), ('folder0wfc1', 'wfsharednew', 'f1', 1, 1),
  ('folder0wfc2', 'wfsharednew', 'f2', 1, 1), ('folder0wfc3', 'wfsharednew', 'f3', 1, 1);
insert into public.blocks (id, space_id, folder_id, kind, body, position) values
  ('block0wfc01', 'wfsharednew', 'folder0wfc1', 'text', 'f1 line', 1), ('block0wfc02', 'wfsharednew', 'folder0wfc2', 'text', 'f2 line', 1);
insert into public.placements (space_id, folder_id) values ('wfsharednew', 'folder0wfc1'), ('wfsharednew', 'folder0wfc2');
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
update public.folders set deleted_at = now() where id = 'folder0wfc2';
update public.blocks set deleted_at = now() where id = 'block0wfc02';
update public.placements set deleted_at = now() where folder_id = 'folder0wfc2';
select public.share_personal('wfsharedold');
create temp table wfc_cur as select public.pull('0')->>'cursor' as cur;
update public.folders set deleted_at = now() where id = 'folder0wfc3';
select public.share_personal('wfsharednew');
create temp table wfc_pull as select public.pull((select cur from wfc_cur)) as old, public.pull_whole((select cur from wfc_cur)) as j;
select t.is((select count(*) from wfc_pull, jsonb_array_elements(old->'spaces') s where s->>'id' = 'wfsharednew'), 1,
  'pull: the Space shared since the cursor is listed');
select t.is((select count(*) from wfc_pull, jsonb_array_elements(old->'folders') f where f->>'id' = 'folder0wfc1'), 1,
  'pull: …with its idea, unchanged since long before the cursor');
select t.is((select count(*) from wfc_pull, jsonb_array_elements(j->'folders') f where f->>'id' = 'folder0wfc1'), 1,
  'pull_whole: the same');
select t.is((select count(*) from wfc_pull, jsonb_array_elements(old->'blocks') b where b->>'id' = 'block0wfc01')
  + (select count(*) from wfc_pull, jsonb_array_elements(j->'blocks') b where b->>'id' = 'block0wfc01'), 2, 'both: …and its live line');
select t.is((select count(*) from wfc_pull, jsonb_array_elements(j->'placements') p where p->>'folder_id' = 'folder0wfc1' and p->>'deleted_at' is null), 1,
  'pull_whole: …and Olive''s live placement');
select t.is((select count(*) from wfc_pull, jsonb_array_elements(old->'folders') f where f->>'id' = 'folder0wfc2')
  + (select count(*) from wfc_pull, jsonb_array_elements(j->'folders') f where f->>'id' = 'folder0wfc2'), 0,
  'both: no tombstone from before the cursor');
select t.is((select count(*) from wfc_pull, jsonb_array_elements(old->'blocks') b where b->>'id' = 'block0wfc02')
  + (select count(*) from wfc_pull, jsonb_array_elements(j->'blocks') b where b->>'id' = 'block0wfc02')
  + (select count(*) from wfc_pull, jsonb_array_elements(j->'placements') p where p->>'folder_id' = 'folder0wfc2'), 0,
  '…of a line, or of a placement');
select t.is((select count(*) from wfc_pull, jsonb_array_elements(old->'folders') f where f->>'id' = 'folder0wfc3' and f->>'deleted_at' is not null)
  + (select count(*) from wfc_pull, jsonb_array_elements(j->'folders') f where f->>'id' = 'folder0wfc3' and f->>'deleted_at' is not null), 2,
  'both: a delete made after the cursor still arrives');
select t.is((select count(*) from wfc_pull, jsonb_array_elements(old->'folders') f where f->>'space_id' = 'wfsharedold'), 0,
  'pull: a Space shared before the cursor isn''t sent whole again');
select t.is((select count(*) from wfc_pull, jsonb_array_elements(j->'folders') f where f->>'space_id' = 'wfsharedold'), 0,
  'pull_whole: the same');
select t.is((select count(*) from wfc_pull, jsonb_array_elements(old->'spaces') s where s ? 'shared_txid')
  + (select count(*) from wfc_pull, jsonb_array_elements(j->'spaces') s where s ? 'shared_txid'), 0, 'the pulls'' Spaces are as before');
create temp table wfc_cur2 as select public.pull('0')->>'cursor' as cur;
select t.is((select count(*) from jsonb_array_elements(public.pull((select cur from wfc_cur2))->'folders') f where f->>'space_id' = 'wfsharednew')
  + (select count(*) from jsonb_array_elements(public.pull_whole((select cur from wfc_cur2))->'folders') f where f->>'space_id' = 'wfsharednew'), 0,
  'once it''s been sent, it isn''t sent again');
-- Only share_personal stamps it.
select t.fails($$update public.spaces set shared_txid = pg_current_xact_id() where id = 'wfsharednew'$$, 'a phone can''t set shared_txid');
select t.fails($$insert into public.spaces (name, color, shared_txid) values ('X', 't', pg_current_xact_id())$$, '…or make a Space with one');
reset role;
select t.is((select count(*) from public.spaces where id = 'wfsharednew' and shared_txid >= (select cur from wfc_cur)::xid8), 1,
  'share_personal stamped it');

-- ── One personal Space per phone Space ─────────────────────────────────────────────────────────────────────────────
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
insert into public.spaces (name, color, personal, client_ref) values ('Twin', 't', true, 'wfphone0001');
select t.refused($$insert into public.spaces (name, color, personal, client_ref) values ('Twin', 't', true, 'wfphone0001')$$,
  '23505', 'duplicate key value violates unique constraint "spaces_personal_ref"', 'a second personal Space for the same phone Space');
insert into public.spaces (name, color, client_ref) values ('Twin, shared', 't', 'wfphone0001');
select t.is((select count(*) from public.spaces where client_ref = 'wfphone0001'), 2, 'the same tag on a Space that isn''t personal is fine');
insert into public.spaces (name, color, personal) values ('No tag', 't', true), ('No tag', 't', true);
select t.is((select count(*) from public.spaces where name = 'No tag' and personal), 2, 'personal Spaces with no tag aren''t limited');
select set_config('request.jwt.claim.sub', :mal, false);
insert into public.spaces (name, color, personal, client_ref) values ('Twin', 't', true, 'wfphone0001');
select t.is((select count(*) from public.spaces where client_ref = 'wfphone0001' and personal), 1, 'someone else''s with the same tag is fine');
reset role;
select t.is((select count(*) from public.spaces where client_ref = 'wfphone0001' and personal), 2, 'one each');

-- ── Each batch of changes in one transaction (push_batch) ──────────────────────────────────────────────────────────
-- Olive's shared Space Batch, with Ed in it, and her own personal Space, which Ed can't write to.
select t.is(has_function_privilege('authenticated', 'public.push_batch(jsonb)', 'execute')::int, 1, 'push_batch: authenticated');
select t.is(has_function_privilege('anon', 'public.push_batch(jsonb)', 'execute')::int, 0, 'push_batch: not anon');
select set_config('request.jwt.claim.sub', :olive, false);
insert into public.spaces (id, name, color) values ('wfbatchsh01', 'Batch', 't');
insert into public.spaces (id, name, color, personal) values ('wfbatchpo01', 'Olive own', 't', true);
insert into public.members (space_id, user_id, role) values ('wfbatchsh01', :ed, 'editor');
-- What each call answered, kept for the checks below (they run as the database).
create temp table wfd (step text primary key, r jsonb);
grant select, insert on wfd to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub', :ed, false);
-- A folder and its line in one call.
insert into wfd select 'one call', public.push_batch($$[
  {"op": "upsert", "table": "folders", "rows": [{"space_id": "wfbatchsh01", "id": "folder0wfd1", "title": "Batch", "created_at": 1, "touched_at": 1, "deleted_at": null}]},
  {"op": "upsert", "table": "blocks", "rows": [{"space_id": "wfbatchsh01", "id": "block0wfd01", "folder_id": "folder0wfd1", "kind": "text", "body": "one", "position": 1, "deleted_at": null}]}
]$$);
reset role;
select t.is((select count(*) from wfd where step = 'one call' and r = '{"results": [{"ok": true}, {"ok": true}]}'), 1, 'one call: both ops ok');
select t.is((select count(*) from public.folders f join public.blocks b on b.space_id = f.space_id and b.folder_id = f.id
  where f.id = 'folder0wfd1' and b.id = 'block0wfd01' and f.txid = b.txid and f.created_by = :ed), 1, '…the folder and its line landed, with one txid');
set role authenticated;
select set_config('request.jwt.claim.sub', :ed, false);
-- One op Ed can't do (a folder in Olive's personal Space), then one he can.
insert into wfd select 'refused alone', public.push_batch($$[
  {"op": "upsert", "table": "folders", "rows": [{"space_id": "wfbatchpo01", "id": "folder0wfd2", "title": "Not his", "created_at": 1, "touched_at": 1}]},
  {"op": "upsert", "table": "folders", "rows": [{"space_id": "wfbatchsh01", "id": "folder0wfd3", "title": "After", "created_at": 1, "touched_at": 1}]}
]$$);
-- Patches: one for a row the server has (only its field changes), one for a row it doesn't.
insert into wfd select 'patches', public.push_batch($$[
  {"op": "patch", "table": "folders", "space_id": "wfbatchsh01", "id": "folder0wfd1", "fields": {"color": "red"}},
  {"op": "patch", "table": "folders", "space_id": "wfbatchsh01", "id": "folder0wfd9", "fields": {"title": "Nowhere"}}
]$$);
-- An upsert of a row that's there changes only the keys it has: color, not sent, stays red.
insert into wfd select 'upsert keeps', public.push_batch($$[
  {"op": "upsert", "table": "folders", "rows": [{"space_id": "wfbatchsh01", "id": "folder0wfd1", "title": "Batch again", "created_at": 1, "touched_at": 2}]}
]$$);
-- A tombstone; a place then an unplace of the same link.
insert into wfd select 'tombstone and placements', public.push_batch($$[
  {"op": "tombstone", "table": "blocks", "space_id": "wfbatchsh01", "ids": ["block0wfd01"]},
  {"op": "place", "rows": [{"space_id": "wfbatchsh01", "folder_id": "folder0wfd1"}]},
  {"op": "unplace", "space_ids": ["wfbatchsh01"], "folder_ids": ["folder0wfd1"]}
]$$);
-- Refused for good, alone: a Space's field other than its name, color and symbol (a column the phone may not set).
-- The rename after it lands.
insert into wfd select 'refusals', public.push_batch($$[
  {"op": "space", "id": "wfbatchsh01", "fields": {"personal": true}},
  {"op": "space", "id": "wfbatchsh01", "fields": {"name": "Batch renamed", "symbol": "star"}}
]$$);
-- Three lines, the middle one breaking a check: the other two land.
insert into wfd select 'row by row', public.push_batch($$[
  {"op": "upsert", "table": "blocks", "rows": [
    {"space_id": "wfbatchsh01", "id": "block0wfd11", "folder_id": "folder0wfd1", "kind": "text", "body": "first", "position": 1},
    {"space_id": "wfbatchsh01", "id": "block0wfd12", "folder_id": "folder0wfd1", "kind": "nonsense", "body": "second", "position": 2},
    {"space_id": "wfbatchsh01", "id": "block0wfd13", "folder_id": "folder0wfd1", "kind": "text", "body": "third", "position": 3}]},
  {"op": "place", "rows": [{"space_id": "wfbatchpo01", "folder_id": "folder0wfd6"}, {"space_id": "wfbatchsh01", "folder_id": "folder0wfd6"}]}
]$$);
reset role;
select t.is((select count(*) from wfd where step = 'refused alone' and r = '{"results": [{"ok": false, "code": "42501"}, {"ok": true}]}'), 1,
  'an op Ed can''t do comes back refused (42501), the next one ok');
select t.is((select count(*) from public.folders where id = 'folder0wfd2'), 0, '…the refused folder isn''t there');
select t.is((select count(*) from public.folders where id = 'folder0wfd3' and title = 'After'), 1, '…the one after it landed');
select t.is((select count(*) from wfd where step = 'patches' and r = '{"results": [{"ok": true, "count": 1}, {"ok": true, "count": 0}]}'), 1,
  'a patch counts the row it changed; one for a row the server doesn''t have counts 0');
select t.is((select count(*) from public.folders where id = 'folder0wfd9'), 0, '…and makes nothing');
select t.is((select count(*) from public.folders where id = 'folder0wfd1' and title = 'Batch again' and color = 'red' and touched_at = 2), 1,
  'an upsert never overwrites a column it didn''t send');
select t.is((select count(*) from wfd where step = 'tombstone and placements' and r->'results'->0 = '{"ok": true, "count": 1}'
  and r->'results'->1 = '{"ok": true}' and r->'results'->2 = '{"ok": true, "count": 1}'), 1, 'tombstone, place, unplace: ok');
select t.is((select count(*) from public.blocks where id = 'block0wfd01' and deleted_at is not null), 1, 'a tombstone sets deleted_at');
select t.is((select count(*) from public.placements where owner_id = :ed and space_id = 'wfbatchsh01' and folder_id = 'folder0wfd1'
  and deleted_at is not null), 1, 'place, then unplace: the placement is tombstoned');
select t.is((select count(*) from wfd where step = 'refusals' and r = '{"results": [{"ok": false, "code": "42501"}, {"ok": true, "count": 1}]}'), 1,
  'refused: a Space''s personal flag (42501)');
select t.is((select count(*) from public.spaces where id = 'wfbatchsh01' and name = 'Batch renamed' and symbol = 'star' and color = 't' and not personal), 1,
  '…the rename after it landed, and the Space is still shared');
select t.is((select count(*) from wfd where step = 'row by row' and r = '{"results": [{"ok": true, "refused": [1]}, {"ok": true, "refused": [0]}]}'), 1,
  'three lines, the middle one breaking a check: refused [1]; two placements, one in a Space Ed isn''t in: refused [0]');
select t.is((select count(*) from public.blocks where id in ('block0wfd11', 'block0wfd13')), 2, '…the first and third landed');
select t.is((select count(*) from public.blocks where id = 'block0wfd12'), 0, '…the middle one didn''t');
select t.is((select count(*) from public.placements where folder_id = 'folder0wfd6' and space_id = 'wfbatchsh01' and owner_id = :ed and deleted_at is null), 1,
  '…the placement he can make landed');
select t.is((select count(*) from public.placements where folder_id = 'folder0wfd6' and space_id = 'wfbatchpo01'), 0, '…the other didn''t');

-- Any other error (not a rule or a constraint) undoes the whole call: nothing lands, and the phone keeps it queued.
create function t.boom() returns trigger language plpgsql as $$
begin
  if new.body = 'boom' then raise exception 'boom' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger boom before insert or update on public.blocks for each row execute function t.boom();
set role authenticated;
select set_config('request.jwt.claim.sub', :ed, false);
select t.refused($$select public.push_batch('[
  {"op": "upsert", "table": "folders", "rows": [{"space_id": "wfbatchsh01", "id": "folder0wfd5", "title": "Half", "created_at": 1, "touched_at": 1}]},
  {"op": "upsert", "table": "blocks", "rows": [{"space_id": "wfbatchsh01", "id": "block0wfd51", "folder_id": "folder0wfd5", "kind": "text", "body": "boom", "position": 1}]}
]')$$, 'P0001', 'boom', 'an error that isn''t a refusal fails the call');
reset role;
drop trigger boom on public.blocks;
select t.is((select count(*) from public.folders where id = 'folder0wfd5'), 0, '…and the folder before it didn''t land');

-- Something this server doesn't know yet (a newer phone may send it first) fails the whole call too, so the phone keeps
-- it all queued until the server catches up: a table not on the list, a key that isn't a column there, an op there's no
-- such thing as. Each call starts with a folder that would land; it doesn't.
create function t.held(op text, msg text, what text) returns void language plpgsql as $$
begin
  perform t.refused(format($q$select public.push_batch('[
    {"op": "upsert", "table": "folders", "rows": [{"space_id": "wfbatchsh01", "id": "folder0wfdh", "title": "Held", "created_at": 1, "touched_at": 1}]},
    %s]')$q$, op), '0A000', msg, what);
  perform t.is((select count(*) from public.folders where id = 'folder0wfdh'), 0, what || ': …the folder before it didn''t land');
end $$;
grant execute on function t.held(text, text, text) to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub', :ed, false);
select t.held('{"op": "upsert", "table": "members", "rows": [{"space_id": "wfbatchsh01", "user_id": "00000000-0000-0000-0000-000000000004", "role": "editor"}]}',
  'push_batch: no writes to members', 'held: an upsert to another table');
select t.held('{"op": "patch", "table": "history", "space_id": "wfbatchsh01", "id": "1", "fields": {"old": {}}}',
  'push_batch: no writes to history', 'held: a patch to another table');
select t.held('{"op": "tombstone", "space_id": "wfbatchsh01", "ids": ["folder0wfd1"]}',
  'push_batch: no writes to (no table)', 'held: a tombstone with no table');
-- Its first row would land, its second breaks a check: neither matters, nothing is tried row by row.
select t.held('{"op": "upsert", "table": "folders", "rows": [
    {"space_id": "wfbatchsh01", "id": "folder0wfd4", "title": "Fine", "created_at": 1, "touched_at": 1},
    {"space_id": "wfbatchsh01", "id": "short", "title": "Too short an id", "created_at": 1, "touched_at": 1},
    {"space_id": "wfbatchsh01", "id": "folder0wfd7", "title": "Odd", "created_at": 1, "touched_at": 1, "bogus": 1}]}',
  'push_batch: folders has no column bogus', 'held: an upsert with an unknown column');
select t.held('{"op": "patch", "table": "folders", "space_id": "wfbatchsh01", "id": "folder0wfd1", "fields": {"color": "blue", "bogus": 1}}',
  'push_batch: folders has no column bogus', 'held: a patch with an unknown column');
select t.held('{"op": "space", "id": "wfbatchsh01", "fields": {"name": "Renamed", "emoji": "x"}}',
  'push_batch: spaces has no column emoji', 'held: a Space''s field this server doesn''t have');
select t.held('{"op": "place", "rows": [{"space_id": "wfbatchsh01", "folder_id": "folder0wfd1"}, {"space_id": "wfbatchsh01", "folder_id": "folder0wfd3", "position": 1}]}',
  'push_batch: placements has no column position', 'held: a placement with an unknown column');
select t.held('{"op": "restamp", "rows": [{"space_id": "wfbatchsh01", "folder_id": "folder0wfd3", "position": 1}]}',
  'push_batch: placements has no column position', 'held: a re-stamp with an unknown column');
select t.held('{"op": "drop"}', 'push_batch: no op drop', 'held: an op there''s no such thing as');
select t.held('{"table": "folders"}', 'push_batch: no op (none)', 'held: an op with no name');
reset role;
select t.is((select count(*) from public.members where space_id = 'wfbatchsh01' and user_id = :mal), 0, 'held: nobody was let in');
select t.is((select count(*) from public.folders where id in ('folder0wfd4', 'folder0wfd7')), 0, '…no row of the upsert landed');
select t.is((select count(*) from public.folders where id = 'folder0wfd1' and color = 'red'), 1, '…the patched folder is as it was');
select t.is((select count(*) from public.spaces where id = 'wfbatchsh01' and name = 'Batch renamed'), 1, '…the Space is as it was');
select t.is((select count(*) from public.placements where owner_id = :ed and space_id = 'wfbatchsh01' and folder_id = 'folder0wfd1' and deleted_at is not null), 1,
  '…the placement it would have brought back is still dead');

-- Signed out.
set role authenticated;
select set_config('request.jwt.claim.sub', '', false);
select t.refused($$select public.push_batch('[]')$$, '28000', 'not signed in', 'push_batch signed out');
reset role;

-- ── A re-stamp never brings a placement back ──────────────────────────────────────────────────────────────────────
-- Ed's placements: (Batch, folder0wfd3) live, (Batch, folder0wfd1) dead (above). Olive's own (Batch, folder0wfd3), live.
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
insert into wfd select 'olive places', public.push_batch($$[{"op": "place", "rows": [{"space_id": "wfbatchsh01", "folder_id": "folder0wfd3"}]}]$$);
select set_config('request.jwt.claim.sub', :ed, false);
insert into wfd select 'ed places', public.push_batch($$[{"op": "place", "rows": [{"space_id": "wfbatchsh01", "folder_id": "folder0wfd3"}]}]$$);
reset role;
create temp table wfe_before as select owner_id, folder_id, txid, deleted_at from public.placements where space_id = 'wfbatchsh01';
set role authenticated;
select set_config('request.jwt.claim.sub', :ed, false);
insert into wfd select 'restamp', public.push_batch($$[{"op": "restamp", "rows": [
  {"space_id": "wfbatchsh01", "folder_id": "folder0wfd3"},
  {"space_id": "wfbatchsh01", "folder_id": "folder0wfd1"},
  {"space_id": "wfbatchsh01", "folder_id": "folder0wfd8"}]}]$$);
reset role;
select t.is((select count(*) from wfd where step = 'restamp' and r = '{"results": [{"ok": true, "count": 1}]}'), 1, 'restamp: one live placement re-stamped');
select t.is((select count(*) from public.placements p join wfe_before b on b.owner_id = p.owner_id and b.folder_id = p.folder_id
  where p.space_id = 'wfbatchsh01' and p.owner_id = :ed and p.folder_id = 'folder0wfd3' and p.deleted_at is null and p.txid > b.txid), 1,
  '…Ed''s live one: still live, with a new txid');
select t.is((select count(*) from public.placements p join wfe_before b on b.owner_id = p.owner_id and b.folder_id = p.folder_id
  where p.space_id = 'wfbatchsh01' and p.owner_id = :ed and p.folder_id = 'folder0wfd1' and p.deleted_at is not null
  and p.deleted_at = b.deleted_at and p.txid = b.txid), 1, '…his dead one: still dead, untouched');
select t.is((select count(*) from public.placements where folder_id = 'folder0wfd8'), 0, '…a missing one isn''t made');
select t.is((select count(*) from public.placements p join wfe_before b on b.owner_id = p.owner_id and b.folder_id = p.folder_id
  where p.space_id = 'wfbatchsh01' and p.owner_id = :olive and p.folder_id = 'folder0wfd3' and p.txid = b.txid), 1,
  '…Olive''s placement of the same idea isn''t his to touch');
