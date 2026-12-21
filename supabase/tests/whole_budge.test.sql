-- Whole-Budge sync, part 1: personal and unsorted Spaces, and placements (plan 2026-12-19-whole-budge-sync.md).
-- Runs as the real API role (authenticated / anon) with a JWT "sub", like shared_spaces.test.sql. Any failed check
-- raises and stops the run.

-- The same helpers as shared_spaces.test.sql (made again here, so this file also runs on its own).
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

-- People: Olive (owner), Ed (editor), Mal (outsider). (shared_spaces.test.sql deletes Olive's account at its end.)
insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002'), ('00000000-0000-0000-0000-000000000004')
  on conflict do nothing;
\set olive '\'00000000-0000-0000-0000-000000000001\''
\set ed    '\'00000000-0000-0000-0000-000000000002\''
\set mal   '\'00000000-0000-0000-0000-000000000004\''

-- ── A personal Space: owner-only, never invited to or joined ─────────────────────────────────────────────────
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
insert into public.spaces (name, color, personal) values ('Mine', 'teal', true);
select t.is((select count(*) from public.spaces where name = 'Mine' and personal and not unsorted), 1, 'Olive makes a personal Space');
select t.fails($$insert into public.invites (space_id) select id from public.spaces where name = 'Mine'$$,
  'no invites for a personal Space');
reset role;
-- An invite made directly by the database (no phone can) still doesn't let anyone in.
insert into public.invites (space_id) select id from public.spaces where name = 'Mine';
create temp table personal_codes as select code from public.invites where space_id = (select id from public.spaces where name = 'Mine');
grant select on personal_codes to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub', :ed, false);
select t.refused($$select public.join_space((select code from personal_codes))$$, 'P0001', 'invite not valid',
  'Ed can''t join a personal Space with any code');
select t.is((select count(*) from public.spaces where name = 'Mine'), 0, 'Ed doesn''t see Olive''s personal Space');
reset role;
select t.is((select count(*) from public.members m join public.spaces s on s.id = m.space_id where s.name = 'Mine'), 1,
  'the personal Space has only its owner');

-- An invite made while a Space was shared stops working once it's personal.
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
reset role;
insert into public.spaces (id, name, color) values ('wbsoonmine1', 'Soon mine', 'teal');
set role authenticated;
insert into public.invites (space_id) values ('wbsoonmine1');
update public.spaces set personal = true where id = 'wbsoonmine1';
select t.is((select count(*) from public.spaces where id = 'wbsoonmine1' and personal), 1, 'owner makes a one-member Space personal');
reset role;
create temp table early_codes as select code from public.invites where space_id = 'wbsoonmine1';
grant select on early_codes to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub', :ed, false);
select t.refused($$select public.join_space((select code from early_codes))$$, 'P0001', 'invite not valid',
  'an invite from before it was personal is refused');
reset role;
select t.is((select count(*) from public.members where space_id = 'wbsoonmine1'), 1, 'still only Olive');

-- ── A shared Space can't become personal while others are in it, and only its owner changes that ─────────────
select set_config('request.jwt.claim.sub', :olive, false);
insert into public.spaces (id, name, color) values ('wbshared001', 'Shared', 'teal');
set role authenticated;
insert into public.invites (space_id) values ('wbshared001');
reset role;
create temp table shared_codes as select code from public.invites where space_id = 'wbshared001';
grant select on shared_codes to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub', :ed, false);
select public.join_space((select code from shared_codes), 'Ed');
select t.is((select count(*) from public.members where space_id = 'wbshared001'), 2, 'Ed is in the shared Space');
select t.refused($$update public.spaces set personal = true where id = 'wbshared001'$$, '42501', 'only the owner can change personal',
  'Ed (an editor) can''t change personal');
select set_config('request.jwt.claim.sub', :olive, false);
select t.refused($$update public.spaces set personal = true where id = 'wbshared001'$$, '42501', 'space has other members',
  'owner can''t make a two-member Space personal');
reset role;
select t.is((select count(*) from public.spaces where id = 'wbshared001' and not personal), 1, 'the shared Space stays shared');
-- Back the other way: the owner can make a personal Space shared again (and an editor can't), only with
-- share_personal (it clears what was deleted there first; tested below).
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
select t.refused($$update public.spaces set personal = false where id = 'wbsoonmine1'$$, '42501', 'share it with share_personal',
  'not by changing personal directly');
select public.share_personal('wbsoonmine1');
select t.is((select count(*) from public.spaces where id = 'wbsoonmine1' and not personal), 1, 'owner makes it shared again');
update public.spaces set personal = true where id = 'wbsoonmine1';
reset role;

-- ── Unsorted: one per person, always personal, never changes ────────────────────────────────────────────────
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
select t.fails($$insert into public.spaces (name, color, unsorted) values ('Unsorted', 't', true)$$, 'unsorted must be personal');
insert into public.spaces (name, color, personal, unsorted) values ('Unsorted', 't', true, true);
select t.is((select count(*) from public.spaces where unsorted and personal and owner_id = :olive), 1, 'Olive''s unsorted Space');
select t.fails($$insert into public.spaces (name, color, personal, unsorted) values ('Unsorted again', 't', true, true)$$,
  'a second unsorted Space is refused');
select t.fails($$update public.spaces set unsorted = false where unsorted$$, 'unsorted can''t be turned off');
select t.fails($$update public.spaces set unsorted = true where id = 'wbsoonmine1'$$, 'a Space can''t become unsorted');
select t.fails($$update public.spaces set personal = false where unsorted$$, 'unsorted stays personal');
select t.refused($$select public.share_personal((select id from public.spaces where unsorted))$$, '42501', 'unsorted cannot change',
  'unsorted can''t be shared');
reset role;
-- The phone has no grant to change unsorted; even a role that has one (the database here) is refused by the trigger.
select t.refused($$update public.spaces set unsorted = false where unsorted and owner_id = '00000000-0000-0000-0000-000000000001'$$,
  '42501', 'unsorted cannot change', 'unsorted never stops');
select t.refused($$update public.spaces set unsorted = true where id = 'wbsoonmine1'$$, '42501', 'unsorted cannot change',
  'unsorted never starts');
-- Someone else has their own.
set role authenticated;
select set_config('request.jwt.claim.sub', :mal, false);
insert into public.spaces (name, color, personal, unsorted) values ('Unsorted', 't', true, true);
select t.is((select count(*) from public.spaces where unsorted), 1, 'Mal has his own unsorted Space (and sees only his)');
reset role;

-- ── Placements: which of your Spaces an idea is in; yours alone, even in a Space others share ──────────────────
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
insert into public.placements (space_id, folder_id) values ('wbshared001', 'folder0idea');
select t.is((select count(*) from public.placements where owner_id = :olive and updated_at is not null), 1, 'Olive sees her placement');
select t.fails($$insert into public.placements (owner_id, space_id, folder_id) values ('00000000-0000-0000-0000-000000000002', 'wbshared001', 'folder0ed01')$$,
  'can''t make a placement for someone else');
select t.fails($$insert into public.placements (space_id, folder_id, txid) values ('wbshared001', 'folder0ed02', '1')$$,
  'the phone doesn''t set txid');
select set_config('request.jwt.claim.sub', :ed, false);
select t.is((select count(*) from public.placements), 0, 'Ed, a member of that Space, sees none of Olive''s placements');
update public.placements set deleted_at = now();
delete from public.placements;
reset role;
select t.is((select count(*) from public.placements where owner_id = :olive and deleted_at is null), 1, 'Ed can''t change or delete them');
set role authenticated;
select set_config('request.jwt.claim.sub', :mal, false);
select t.fails($$insert into public.placements (space_id, folder_id) values ('wbshared001', 'folder0mal1')$$,
  'Mal can''t place into Olive''s Space');
select t.is((select count(*) from public.placements), 0, 'Mal sees nothing');
reset role;
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select t.fails($$select count(*) from public.placements$$, 'anon reads no placements');
reset role;

-- A placement never moves (it would vanish from the first Space without a tombstone).
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
select t.fails($$update public.placements set space_id = 'wbsoonmine1' where folder_id = 'folder0idea'$$, 'a placement can''t change Space');
select t.fails($$update public.placements set folder_id = 'folder0else' where folder_id = 'folder0idea'$$, 'a placement can''t change idea');

-- ── pull_whole: your placements, in the same window as everything else (pull, for older builds, has none) ─────
create temp table q0 as select public.pull_whole('0') as j;
select t.is((select jsonb_array_length(j->'placements') from q0), 1, 'pull: Olive''s one placement');
select t.is((select count(*) from q0, jsonb_array_elements(j->'placements') p where p ? 'txid'), 0, 'pull: no txid in placements');
select t.is((select count(*) from q0, jsonb_array_elements(j->'spaces') s where (s->>'personal')::boolean and (s->>'unsorted')::boolean), 1,
  'pull: the Spaces say personal and unsorted');
update public.placements set deleted_at = now() where folder_id = 'folder0idea';
create temp table q1 as select public.pull_whole((select j->>'cursor' from q0)) as j;
select t.is((select count(*) from q1, jsonb_array_elements(j->'placements') p
  where p->>'folder_id' = 'folder0idea' and p->>'deleted_at' is not null), 1, 'pull: the tombstone comes through');
create temp table q2 as select public.pull_whole((select j->>'cursor' from q1)) as j;
select t.is((select jsonb_array_length(j->'placements') from q2), 0, 'pull: nothing since');
-- The phone writes placements as supabase-js upserts them (on conflict, every sent column is set again).
insert into public.placements (space_id, folder_id, deleted_at) values ('wbshared001', 'folder0idea', null)
  on conflict (owner_id, space_id, folder_id) do update
  set space_id = excluded.space_id, folder_id = excluded.folder_id, deleted_at = excluded.deleted_at;
select t.is((select count(*) from public.placements where folder_id = 'folder0idea' and deleted_at is null), 1, 'upsert brings it back');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :ed, false);
select t.is((select jsonb_array_length(public.pull_whole('0')->'placements')), 0, 'Ed''s pull has none of Olive''s placements');
reset role;

-- Leaving a Space, or being removed, takes your placements in it with you (and only yours).
set role authenticated;
select set_config('request.jwt.claim.sub', :ed, false);
insert into public.placements (space_id, folder_id) values ('wbshared001', 'folder0edin');
select t.is((select count(*) from public.placements), 1, 'Ed places an idea in the shared Space');
delete from public.members where space_id = 'wbshared001' and user_id = auth.uid();
reset role;
select t.is((select count(*) from public.members where space_id = 'wbshared001' and user_id = :ed), 0, 'Ed leaves');
select t.is((select count(*) from public.placements where owner_id = :ed and space_id = 'wbshared001'), 0, 'leaving drops his placements');
select t.is((select count(*) from public.placements where owner_id = :olive and space_id = 'wbshared001' and folder_id = 'folder0idea'), 1,
  'Olive''s placements stay when Ed leaves');
-- Ed comes back, places again, and Olive removes him.
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
insert into public.invites (space_id) values ('wbshared001');
reset role;
truncate shared_codes;
insert into shared_codes select code from public.invites where space_id = 'wbshared001' and used_at is null;
set role authenticated;
select set_config('request.jwt.claim.sub', :ed, false);
select public.join_space((select code from shared_codes), 'Ed');
insert into public.placements (space_id, folder_id) values ('wbshared001', 'folder0edin');
select set_config('request.jwt.claim.sub', :olive, false);
delete from public.members where space_id = 'wbshared001' and user_id = :ed;
reset role;
select t.is((select count(*) from public.members where space_id = 'wbshared001' and user_id = :ed), 0, 'Olive removes Ed');
select t.is((select count(*) from public.placements where owner_id = :ed and space_id = 'wbshared001'), 0, 'removal drops his placements');
select t.is((select count(*) from public.placements where owner_id = :olive and space_id = 'wbshared001' and folder_id = 'folder0idea'), 1,
  'Olive''s placements stay when she removes Ed');
-- Ed joins once more: nothing stale comes back to him.
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
insert into public.invites (space_id) values ('wbshared001');
reset role;
truncate shared_codes;
insert into shared_codes select code from public.invites where space_id = 'wbshared001' and used_at is null;
set role authenticated;
select set_config('request.jwt.claim.sub', :ed, false);
select public.join_space((select code from shared_codes), 'Ed');
select t.is((select count(*) from jsonb_array_elements(public.pull_whole('0')->'placements') p where p->>'space_id' = 'wbshared001'), 0,
  'after re-joining, Ed''s pull has no old placements');
select t.is((select count(*) from public.spaces where id = 'wbshared001'), 1, 'Ed is back in');
reset role;

-- A Space you've just joined sends your placements in it whole (as with its content).
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
insert into public.placements (space_id, folder_id) values ('wbsoonmine1', 'folder0soon');
reset role;
create temp table olive_cursor as select '0'::text as cur;
grant select, update on olive_cursor to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
update olive_cursor set cur = public.pull_whole('0')->>'cursor';
reset role;
-- (Made as the database: Olive re-joins wbsoonmine1 after her cursor, as if from a fresh membership.)
update public.members set joined_txid = pg_current_xact_id() where space_id = 'wbsoonmine1' and user_id = :olive;
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
select t.is((select count(*) from jsonb_array_elements(public.pull_whole((select cur from olive_cursor))->'placements') p
  where p->>'folder_id' = 'folder0soon'), 1, 'pull: a fresh join sends its placements whole');
reset role;

-- ── Deleting a Space deletes its placements ──────────────────────────────────────────────────────────────────
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
delete from public.spaces where id = 'wbshared001';
reset role;
select t.is((select count(*) from public.spaces where id = 'wbshared001'), 0, 'owner deletes the Space');
select t.is((select count(*) from public.placements where space_id = 'wbshared001'), 0, '…and its placements go with it');
select t.is((select count(*) from public.placements where space_id = 'wbsoonmine1'), 1, '…and no other Space''s');
-- Deleting the account deletes the rest.
delete from auth.users where id = :olive;
select t.is((select count(*) from public.placements where owner_id = :olive), 0, 'deleting the account deletes its placements');

-- ── Turning whole-Budge off: one step, so no other phone pulls a half-finished state ──────────────────────────
-- Olive again, with two personal Spaces, her unsorted one, and a Space S shared with Ed. (Fixtures made as the
-- database, with Olive as the caller, so the ids read well.)
insert into auth.users (id) values (:olive);
select set_config('request.jwt.claim.sub', :olive, false);
insert into public.spaces (id, name, color, personal) values ('wboffpers01', 'P1', 't', true), ('wboffpers02', 'P2', 't', true);
insert into public.spaces (id, name, color, personal, unsorted) values ('wboffunsort', 'Unsorted', 't', true, true);
insert into public.spaces (id, name, color) values ('wboffshare1', 'S', 't');
insert into public.members (space_id, user_id, role) values ('wboffshare1', :ed, 'editor');
insert into public.folders (id, space_id, title, created_at, touched_at) values
  ('folder0off1', 'wboffpers01', 'p1', 1, 1), ('folder0off2', 'wboffpers02', 'p2', 1, 1),
  ('folder0off3', 'wboffunsort', 'u', 1, 1), ('folder0offs', 'wboffshare1', 's', 1, 1);
insert into public.blocks (id, space_id, folder_id, kind, body, position) values
  ('block0off01', 'wboffpers01', 'folder0off1', 'text', 'a', 1), ('block0off03', 'wboffunsort', 'folder0off3', 'text', 'c', 1),
  ('block0offs1', 'wboffshare1', 'folder0offs', 'text', 's', 1);
insert into public.placements (space_id, folder_id) values
  ('wboffpers01', 'folder0off1'), ('wboffpers02', 'folder0off1'), ('wboffunsort', 'folder0off3'), ('wboffshare1', 'folder0offs');
-- Ed's own things: a folder and a placement in S, and a personal Space of his.
select set_config('request.jwt.claim.sub', :ed, false);
insert into public.folders (id, space_id, title, created_at, touched_at) values ('folder0offe', 'wboffshare1', 'ed', 1, 1);
insert into public.placements (space_id, folder_id) values ('wboffshare1', 'folder0offe');
insert into public.spaces (id, name, color, personal) values ('wboffedpers', 'Ed''s', 't', true);
select t.is((select count(*) from public.spaces where owner_id = :olive), 4, 'Olive has 4 Spaces');
select t.is((select count(*) from public.placements where owner_id = :olive), 4, 'and 4 placements');

-- Signed out, or anon: refused.
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select t.fails($$select public.disable_whole()$$, 'anon can''t turn it off');
reset role;
select t.is(has_function_privilege('anon', 'public.disable_whole()', 'execute')::int, 0, 'disable_whole: not anon');
select t.is(has_function_privilege('authenticated', 'public.disable_whole()', 'execute')::int, 1, 'disable_whole: authenticated');
set role authenticated;
select t.refused($$select public.disable_whole()$$, '28000', 'not signed in', 'no one signed in: refused');
-- Ed turning his off touches none of Olive's things (and does remove his own personal Space).
select set_config('request.jwt.claim.sub', :ed, false);
select public.disable_whole();
reset role;
select t.is((select count(*) from public.spaces where owner_id = :olive), 4, 'Ed''s turn-off leaves Olive''s Spaces');
select t.is((select count(*) from public.placements where owner_id = :olive), 4, '…and her placements');
select t.is((select count(*) from public.spaces where id = 'wboffedpers'), 0, '…and removes his own personal Space');
select t.is((select count(*) from public.placements where owner_id = :ed and space_id = 'wboffshare1'), 0, '…and his placements');
-- Ed places again, so Olive's turn-off can be seen to leave his alone.
set role authenticated;
select set_config('request.jwt.claim.sub', :ed, false);
insert into public.placements (space_id, folder_id) values ('wboffshare1', 'folder0offe');
-- Olive turns hers off.
select set_config('request.jwt.claim.sub', :olive, false);
select public.disable_whole();
reset role;
select t.is((select count(*) from public.spaces where owner_id = :olive and personal), 0, 'her personal and unsorted Spaces are gone');
select t.is((select count(*) from public.folders where space_id in ('wboffpers01', 'wboffpers02', 'wboffunsort')), 0, '…with their folders');
select t.is((select count(*) from public.blocks where space_id in ('wboffpers01', 'wboffpers02', 'wboffunsort')), 0, '…and lines');
select t.is((select count(*) from public.members where space_id in ('wboffpers01', 'wboffpers02', 'wboffunsort')), 0, '…and members');
select t.is((select count(*) from public.placements where owner_id = :olive), 0, 'all her placements are gone, S''s too');
select t.is((select count(*) from public.spaces where id = 'wboffshare1'), 1, 'S stays');
select t.is((select count(*) from public.folders where space_id = 'wboffshare1'), 2, '…with its folders');
select t.is((select count(*) from public.blocks where space_id = 'wboffshare1'), 1, '…and lines');
select t.is((select count(*) from public.members where space_id = 'wboffshare1' and user_id = :ed), 1, '…and Ed in it');
select t.is((select count(*) from public.placements where owner_id = :ed and space_id = 'wboffshare1'), 1, '…and Ed''s placement');
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
create temp table off_pull as select public.pull_whole('0') as j;
select t.is((select count(*) from off_pull, jsonb_array_elements(j->'spaces') s where s->>'id' = 'wboffshare1'), 1, 'pull: S is listed');
select t.is((select count(*) from off_pull, jsonb_array_elements(j->'spaces') s where (s->>'personal')::boolean), 0,
  'pull: no personal or unsorted Space');
select t.is((select jsonb_array_length(j->'placements') from off_pull), 0, 'pull: no placements');
reset role;

-- ── What the phone's sync engine sends (src/sync/remote.ts), as the API would run it ───────────────────────────
-- place(): an upsert on (owner_id, space_id, folder_id) that also brings a placement back from a tombstone.
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
insert into public.placements (space_id, folder_id, deleted_at) values ('wboffshare1', 'folder0offs', null)
  on conflict (owner_id, space_id, folder_id) do update
  set space_id = excluded.space_id, folder_id = excluded.folder_id, deleted_at = excluded.deleted_at;
-- unplace(): a tombstone (each idea's placement in each of these Spaces, in one write).
update public.placements set deleted_at = now() where space_id in ('wboffshare1') and folder_id in ('folder0offs');
select t.is((select count(*) from public.placements where folder_id = 'folder0offs' and deleted_at is not null), 1, 'unplace: a tombstone');
insert into public.placements (space_id, folder_id, deleted_at) values ('wboffshare1', 'folder0offs', null)
  on conflict (owner_id, space_id, folder_id) do update
  set space_id = excluded.space_id, folder_id = excluded.folder_id, deleted_at = excluded.deleted_at;
select t.is((select count(*) from public.placements where folder_id = 'folder0offs' and deleted_at is null), 1, 'place: back from a tombstone');
-- Stopping sharing with whole-Budge on: the owner removes everyone else, then makes it personal (removeOthers, then
-- updateSpace({ personal: true })).
delete from public.members where space_id = 'wboffshare1' and user_id <> :olive;
update public.spaces set personal = true where id = 'wboffshare1';
reset role;
select t.is((select count(*) from public.members where space_id = 'wboffshare1'), 1, 'stop sharing, kept: only Olive is left');
select t.is((select count(*) from public.spaces where id = 'wboffshare1' and personal), 1, '…and it''s hers alone');
select t.is((select count(*) from public.placements where owner_id = :ed and space_id = 'wboffshare1'), 0, '…Ed''s placements went with him');
select t.is((select count(*) from public.folders where space_id = 'wboffshare1'), 2, '…and its ideas stay on the server');

-- ── Stopping sharing, kept as yours: its unused invites go, so sharing it again never brings an old code back ───
select set_config('request.jwt.claim.sub', :olive, false);
insert into public.spaces (id, name, color) values ('wbinvites01', 'Inv', 't');
set role authenticated;
insert into public.invites (space_id) values ('wbinvites01');
reset role;
create temp table stop_codes as select code from public.invites where space_id = 'wbinvites01';
grant select on stop_codes to authenticated;
select t.is((select count(*) from stop_codes), 1, 'an invite to the shared Space');
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
update public.spaces set personal = true where id = 'wbinvites01';
reset role;
select t.is((select count(*) from public.invites where space_id = 'wbinvites01'), 0, 'made hers alone: its invites are gone');
set role authenticated;
select public.share_personal('wbinvites01');
select set_config('request.jwt.claim.sub', :mal, false);
select t.refused($$select public.join_space((select code from stop_codes))$$, 'P0001', 'invite not valid',
  'shared again: a code from before doesn''t let anyone in');
reset role;
select t.is((select count(*) from public.members where space_id = 'wbinvites01'), 1, 'still only Olive');

-- ── Sharing one of your own Spaces in place (share_personal): what was deleted there is blanked first ──────────
-- Olive's personal Space P: an idea she keeps (with a line), and an idea, a line, a time and a check-in she deleted;
-- and a line Ed wrote back when P was shared, which she deleted (its history holds his words).
select set_config('request.jwt.claim.sub', :olive, false);
insert into public.spaces (id, name, color, personal) values ('wbsharepers', 'P', 't', true);
insert into public.folders (id, space_id, title, created_at, touched_at) values
  ('folder0keep', 'wbsharepers', 'kept idea', 1, 1), ('folder0gone', 'wbsharepers', 'my private deleted idea', 5, 6);
insert into public.blocks (id, space_id, folder_id, kind, body, position) values
  ('block0keep1', 'wbsharepers', 'folder0keep', 'text', 'kept line', 1),
  ('block0gone1', 'wbsharepers', 'folder0keep', 'check', 'my deleted line', 2);
insert into public.schedules (id, space_id, folder_id, recur, days, start_minute, duration_minutes, assigned_to) values
  ('sched0gone1', 'wbsharepers', 'folder0keep', 'weekly', '1', 600, 30, :olive);
insert into public.occurrences (id, space_id, folder_id, schedule_id, date, start_minute, duration_minutes, origin, status, assigned_to) values
  ('occur0gone1', 'wbsharepers', 'folder0keep', 'sched0gone1', '2026-12-14', 600, 30, 'user', 'done', :olive);
select set_config('request.jwt.claim.sub', :ed, false);
insert into public.blocks (id, space_id, folder_id, kind, body, position) values ('block0ed001', 'wbsharepers', 'folder0keep', 'text', 'ed''s old words', 3);
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
create temp table share_c0 as select public.pull_whole('0')->>'cursor' as cur;
update public.folders set deleted_at = now() where id = 'folder0gone';
update public.blocks set deleted_at = now() where id in ('block0gone1', 'block0ed001');
update public.schedules set deleted_at = now() where id = 'sched0gone1';
update public.occurrences set deleted_at = now() where id = 'occur0gone1';
create temp table share_c1 as select public.pull_whole('0')->>'cursor' as cur;
reset role;
select t.is((select count(*) from public.history where space_id = 'wbsharepers' and row_id = 'block0ed001'), 1, 'the history of Ed''s line');
create temp table share_stamps as
  select 'folders' as tbl, id, txid, updated_at, updated_by from public.folders where space_id = 'wbsharepers' and deleted_at is not null
  union all select 'blocks', id, txid, updated_at, updated_by from public.blocks where space_id = 'wbsharepers' and deleted_at is not null
  union all select 'schedules', id, txid, updated_at, updated_by from public.schedules where space_id = 'wbsharepers' and deleted_at is not null
  union all select 'occurrences', id, txid, updated_at, updated_by from public.occurrences where space_id = 'wbsharepers' and deleted_at is not null;
select t.is((select count(*) from share_stamps), 5, 'five things deleted in P');
-- Only its owner, signed in; never the unsorted Space (above); not anon.
reset role;
select t.is(has_function_privilege('anon', 'public.share_personal(text)', 'execute')::int, 0, 'share_personal: not anon');
select t.is(has_function_privilege('authenticated', 'public.share_personal(text)', 'execute')::int, 1, 'share_personal: authenticated');
set role authenticated;
select set_config('request.jwt.claim.sub', '', false);
select t.refused($$select public.share_personal('wbsharepers')$$, '28000', 'not signed in', 'share_personal: no one signed in');
select set_config('request.jwt.claim.sub', :mal, false);
select t.refused($$select public.share_personal('wbsharepers')$$, '42501', 'only the owner can change personal', 'Mal can''t share Olive''s Space');
select t.refused($$select public.share_personal('nosuchspace')$$, '42501', 'only the owner can change personal', 'nor a Space that isn''t there');
reset role;
select t.is((select count(*) from public.spaces where id = 'wbsharepers' and personal), 1, 'P is still hers alone');
select t.is((select count(*) from public.folders where id = 'folder0gone' and title = 'my private deleted idea'), 1, '…untouched');
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
select public.share_personal('wbsharepers');
reset role;
select t.is((select count(*) from public.spaces where id = 'wbsharepers' and not personal), 1, 'shared: P isn''t personal now');
select t.is((select count(*) from public.folders where id = 'folder0gone' and title = '' and color is null and gravity is null
  and created_at = 0 and touched_at = 0 and deleted_at is not null), 1, 'the deleted idea: blank, still deleted');
select t.is((select count(*) from public.blocks where id in ('block0gone1', 'block0ed001') and body = '' and checked = 0
  and deleted_at is not null and folder_id = 'folder0keep'), 2, 'the deleted lines: blank, still deleted, still its idea''s');
select t.is((select count(*) from public.schedules where id = 'sched0gone1' and days is null and start_minute is null
  and assigned_to is null and deleted_at is not null), 1, 'the deleted time: blank');
select t.is((select count(*) from public.occurrences where id = 'occur0gone1' and date = '' and start_minute = 0 and status = ''
  and assigned_to is null and deleted_at is not null), 1, 'the deleted check-in: blank');
select t.is((select count(*) from share_stamps st where st.txid = case st.tbl
  when 'folders' then (select r.txid from public.folders r where r.space_id = 'wbsharepers' and r.id = st.id)
  when 'blocks' then (select r.txid from public.blocks r where r.space_id = 'wbsharepers' and r.id = st.id)
  when 'schedules' then (select r.txid from public.schedules r where r.space_id = 'wbsharepers' and r.id = st.id)
  else (select r.txid from public.occurrences r where r.space_id = 'wbsharepers' and r.id = st.id) end), 5,
  'each keeps its stamp (txid): nothing to send again to phones that have the delete');
select t.is((select count(*) from share_stamps st join public.blocks r on r.space_id = 'wbsharepers' and r.id = st.id
  where r.updated_at = st.updated_at and r.updated_by is not distinct from st.updated_by), 2, '…and its updated_at and updated_by');
select t.is((select count(*) from public.folders where id = 'folder0keep' and title = 'kept idea' and deleted_at is null), 1, 'the kept idea is as it was');
select t.is((select count(*) from public.blocks where id = 'block0keep1' and body = 'kept line'), 1, '…and its line');
select t.is((select count(*) from public.history where space_id = 'wbsharepers' and row_id = 'block0ed001'), 0, 'the deleted line''s history is gone');
-- Olive's other phone, last synced before the deletes, still gets them; one synced after them gets nothing again.
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
create temp table share_other as select public.pull_whole((select cur from share_c0)) as j;
select t.is((select count(*) from share_other, jsonb_array_elements(j->'folders') f where f->>'id' = 'folder0gone' and f->>'deleted_at' is not null), 1,
  'Olive''s other phone gets the deleted idea''s tombstone');
select t.is((select count(*) from share_other, jsonb_array_elements(j->'blocks') b where b->>'deleted_at' is not null and b->>'folder_id' = 'folder0keep'), 2,
  '…and the deleted lines'' (with their idea)');
-- (Sharing it in place sends its live rows to her phones once more, for one that skipped it: whole_followups.test.sql.)
create temp table share_again as select public.pull_whole((select cur from share_c1)) as j;
select t.is((select count(*) from share_again, jsonb_array_elements(j->'folders') r where r->>'space_id' = 'wbsharepers' and r->>'deleted_at' is not null)
  + (select count(*) from share_again, jsonb_array_elements(j->'blocks') r where r->>'space_id' = 'wbsharepers' and r->>'deleted_at' is not null)
  + (select count(*) from share_again, jsonb_array_elements(j->'schedules') r where r->>'space_id' = 'wbsharepers' and r->>'deleted_at' is not null)
  + (select count(*) from share_again, jsonb_array_elements(j->'occurrences') r where r->>'space_id' = 'wbsharepers' and r->>'deleted_at' is not null), 0,
  'one that already had them gets no tombstone again');
insert into public.invites (space_id) values ('wbsharepers');
reset role;
create temp table share_codes as select code from public.invites where space_id = 'wbsharepers';
grant select on share_codes to authenticated;
-- Ed joins: nothing that was deleted reaches him, by pull or by reading the tables.
set role authenticated;
select set_config('request.jwt.claim.sub', :ed, false);
select public.join_space((select code from share_codes), 'Ed');
create temp table share_ed as select public.pull_whole('0') as j, public.pull('0') as old;
select t.is((select (j::text ~ 'private deleted|deleted line|old words|2026-12-14' or old::text ~ 'private deleted|deleted line|old words|2026-12-14')::int from share_ed), 0,
  'Ed''s pull has none of what was deleted in P');
select t.is((select count(*) from share_ed, jsonb_array_elements(j->'folders') f where f->>'id' = 'folder0gone' and f->>'deleted_at' is not null), 1,
  '…just its tombstone');
select t.is((select count(*) from share_ed, jsonb_array_elements(j->'folders') f where f->>'title' = 'kept idea'), 1, '…and the idea she kept');
select t.is((select count(*) from public.folders where id = 'folder0gone' and title <> ''), 0, 'Ed reads nothing of the deleted idea');
select t.is((select count(*) from public.history where space_id = 'wbsharepers'), 0, 'nor any history of what was deleted');
reset role;

-- ── pull (older builds) leaves out your own Spaces; pull_whole has everything ─────────────────────────────────
select set_config('request.jwt.claim.sub', :olive, false);
insert into public.spaces (id, name, color, personal) values ('wbpullpers1', 'Own', 't', true);
insert into public.spaces (id, name, color, personal, unsorted) values ('wbpullunso1', 'Unsorted', 't', true, true);
insert into public.folders (id, space_id, title, created_at, touched_at) values
  ('folder0pull', 'wbpullpers1', 'own idea', 1, 1), ('folder0unso', 'wbpullunso1', 'loose idea', 1, 1);
insert into public.blocks (id, space_id, folder_id, kind, body, position) values ('block0pull1', 'wbpullpers1', 'folder0pull', 'text', 'own line', 1);
insert into public.placements (space_id, folder_id) values ('wbpullpers1', 'folder0pull'), ('wbsharepers', 'folder0pull');
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
create temp table pulls as select public.pull('0') as old, public.pull_whole('0') as j;
select t.is((select count(*) from pulls, jsonb_array_elements(old->'spaces') s where (s->>'personal')::boolean), 0, 'pull: no Space of hers alone');
select t.is((select count(*) from pulls, jsonb_array_elements(old->'spaces') s where s->>'id' = 'wbsharepers'), 1, 'pull: the shared one is there');
select t.is((select count(*) from pulls, jsonb_array_elements(old->'members') m where m->>'space_id' in ('wbpullpers1', 'wbpullunso1')), 0, 'pull: no members of them');
select t.is((select count(*) from pulls, jsonb_array_elements(old->'folders') f where f->>'space_id' in ('wbpullpers1', 'wbpullunso1')), 0, 'pull: no ideas in them');
select t.is((select count(*) from pulls, jsonb_array_elements(old->'blocks') f where f->>'space_id' = 'wbpullpers1'), 0, 'pull: no lines in them');
select t.is((select (old ? 'placements')::int from pulls), 0, 'pull: no placements');
select t.is((select count(*) from pulls, jsonb_array_elements(j->'spaces') s where s->>'id' in ('wbpullpers1', 'wbpullunso1', 'wbsharepers')), 3, 'pull_whole: every Space');
select t.is((select count(*) from pulls, jsonb_array_elements(j->'folders') f where f->>'id' in ('folder0pull', 'folder0unso')), 2, 'pull_whole: their ideas');
select t.is((select count(*) from pulls, jsonb_array_elements(j->'blocks') f where f->>'id' = 'block0pull1'), 1, 'pull_whole: their lines');
select t.is((select count(*) from pulls, jsonb_array_elements(j->'placements') p where p->>'folder_id' = 'folder0pull'), 2, 'pull_whole: her placements');
reset role;
select t.is(has_function_privilege('anon', 'public.pull_whole(text)', 'execute')::int, 0, 'pull_whole: not anon');
select t.is(has_function_privilege('authenticated', 'public.pull_whole(text)', 'execute')::int, 1, 'pull_whole: authenticated');
set role authenticated;
select set_config('request.jwt.claim.sub', '', false);
select t.refused($$select public.pull_whole('0')$$, '28000', 'not signed in', 'pull_whole: no one signed in');

-- ── is_personal answers only for a Space you're in ───────────────────────────────────────────────────────────
select set_config('request.jwt.claim.sub', :olive, false);
select t.is(public.is_personal('wbpullpers1')::int, 1, 'Olive: her own Space is personal');
select set_config('request.jwt.claim.sub', :mal, false);
select t.is(public.is_personal('wbpullpers1')::int, 0, 'Mal: no answer about a Space he isn''t in');
reset role;
