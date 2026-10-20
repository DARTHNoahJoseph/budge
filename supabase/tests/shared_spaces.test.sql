-- Shared Spaces: who can see and do what. Runs as the real API role (authenticated / anon) with a JWT "sub", so
-- row-level security is exercised exactly as on Supabase. Any failed check raises and stops the run.

create schema t;
grant usage on schema t to anon, authenticated;
-- Runs a statement and requires it to fail (permission, RLS, constraint or a raised error).
create function t.fails(stmt text, what text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    return;
  end;
  raise exception 'FAIL: % — should have been refused: %', what, stmt;
end $$;
create function t.is(got bigint, want bigint, what text) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception 'FAIL: % — got %, want %', what, got, want; end if;
end $$;
grant execute on all functions in schema t to anon, authenticated;

-- People: Olive (owner), Ed (editor), Sam (joins later), Mal (outsider), plus 9 extras for the size limit.
insert into auth.users (id) select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid from generate_series(1, 20) n;
\set olive '\'00000000-0000-0000-0000-000000000001\''
\set ed    '\'00000000-0000-0000-0000-000000000002\''
\set sam   '\'00000000-0000-0000-0000-000000000003\''
\set mal   '\'00000000-0000-0000-0000-000000000004\''

-- ── Olive shares a Space ─────────────────────────────────────────────────────────────────────────────────────
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
-- The phone shares a Space; the server makes its id.
insert into public.spaces (name, color) values ('Scratch', 'teal');
select t.is((select count(*) from public.spaces where name = 'Scratch' and length(id) = 24), 1, 'server makes the Space id');
select t.fails($$insert into public.spaces (id, name, color) values ('space000mine', 'Mine', 'red')$$, 'phone can''t choose a Space id');
-- (Named fixtures below are made as the database, with Olive as the caller, so the ids read well.)
reset role;
insert into public.spaces (id, name, color) values ('space000home', 'Home', 'teal');
set role authenticated;
select t.is((select count(*) from public.members where space_id = 'space000home' and role = 'owner'), 1, 'sharer is owner');
select t.fails($$insert into public.spaces (name, color, owner_id) values ('Mine', 'red', '00000000-0000-0000-0000-000000000004')$$,
  'can''t make a Space owned by someone else');
insert into public.folders (id, space_id, title, created_at, touched_at) values ('folder0groc', 'space000home', 'Groceries', 1, 1);
insert into public.blocks (id, space_id, folder_id, kind, body, position) values ('block00milk', 'space000home', 'folder0groc', 'check', 'Milk', 1);
select t.is((select count(*) from public.folders where id = 'folder0groc' and created_by = :olive and updated_by = :olive and txid > '0'::xid8), 1, 'stamped on insert');
select t.fails($$insert into public.members (space_id, user_id, role) values ('space000home', '00000000-0000-0000-0000-000000000004', 'editor')$$,
  'nobody adds members directly');
insert into public.invites (space_id) values ('space000home');
select t.is((select count(*) from public.invites where space_id = 'space000home' and length(code) = 24), 1, 'invite code made by the server');
select t.fails($$insert into public.invites (space_id, code) values ('space000home', 'guessable')$$, 'phone can''t choose the code');
select t.fails($$insert into public.invites (space_id, expires_at) values ('space000home', now() + interval '10 years')$$, 'phone can''t choose expiry');
reset role;
create temp table codes as select code from public.invites;
grant select, insert, delete, truncate on codes to authenticated;

-- ── Mal, outside, sees and changes nothing ──────────────────────────────────────────────────────────────────
set role authenticated;
select set_config('request.jwt.claim.sub', :mal, false);
select t.is((select count(*) from public.spaces), 0, 'outsider sees no Spaces');
select t.is((select count(*) from public.folders), 0, 'outsider sees no folders');
select t.is((select count(*) from public.invites), 0, 'outsider sees no invites');
select t.is((select count(*) from public.members), 0, 'outsider sees no members');
update public.folders set title = 'hacked' where id = 'folder0groc';
select t.fails($$delete from public.blocks where id = 'block00milk'$$, 'outsider can''t delete');
select t.fails($$insert into public.folders (id, space_id, title, created_at, touched_at) values ('folder0evil', 'space000home', 'x', 1, 1)$$,
  'outsider can''t add to a Space');
select t.fails($$insert into public.invites (space_id) values ('space000home')$$, 'outsider can''t invite');
select t.fails($$select public.join_space('not-a-code')$$, 'bad code refused');
reset role;
select t.is((select count(*) from public.folders where title = 'Groceries'), 1, 'outsider''s update did nothing');
select t.is((select count(*) from public.blocks), 1, 'outsider''s delete did nothing');

-- Signed out: nothing at all.
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select t.fails($$select count(*) from public.folders$$, 'anon reads nothing');
select t.fails($$select public.join_space((select code from codes))$$, 'anon can''t join');
reset role;

-- ── Ed joins with the code and edits ─────────────────────────────────────────────────────────────────────────
set role authenticated;
select set_config('request.jwt.claim.sub', :ed, false);
select t.is((select count(*) from public.spaces), 0, 'before joining, nothing');
reset role;
create temp table ed_cursor (cur text);
grant select, insert on ed_cursor to authenticated;
set role authenticated;
insert into ed_cursor select public.pull('0')->>'cursor';
select public.join_space((select code from codes), 'Ed');
select t.is((select count(*) from public.members where space_id = 'space000home'), 2, 'Ed is in');
select t.is((select count(*) from public.members where user_id = :ed and role = 'editor' and display_name = 'Ed'), 1, 'as editor');
select t.is((select count(*) from public.folders), 1, 'Ed sees the folder');
-- His phone had pulled before (its cursor is past the folder); the first pull after joining still brings it all.
reset role;
set role authenticated;
select t.is((select jsonb_array_length(public.pull((select cur from ed_cursor))->'folders')), 1, 'joining sends what was already there');
select t.is((select count(*) from public.invites), 0, 'editors don''t see invites');
update public.blocks set checked = 1 where id = 'block00milk';
select t.is((select count(*) from public.blocks where checked = 1 and updated_by = :ed), 1, 'Ed ticks the milk');
select t.fails($$update public.members set role = 'owner' where user_id = '00000000-0000-0000-0000-000000000002'$$, 'can''t promote yourself');
select t.fails($$update public.spaces set owner_id = '00000000-0000-0000-0000-000000000002' where id = 'space000home'$$, 'owner can''t be taken');
select t.is((select count(*) from public.spaces where owner_id = :olive and id = 'space000home'), 1, 'owner unchanged');
-- Editors change content, but only by tombstone, never moving it; the Space's name yes, its life no.
select t.fails($$delete from public.blocks where id = 'block00milk'$$, 'members don''t hard-delete content');
select t.fails($$delete from public.folders where id = 'folder0groc'$$, 'members don''t hard-delete folders');
update public.spaces set name = 'Our home' where id = 'space000home';
select t.is((select count(*) from public.spaces where name = 'Our home'), 1, 'editor renames the Space');
select t.fails($$update public.spaces set id = 'space000moved' where id = 'space000home'$$, 'Space id can''t change');
update public.blocks set created_by = :mal, updated_by = :mal where id = 'block00milk';
select t.is((select count(*) from public.blocks where created_by = :olive and updated_by = :ed), 1, 'who-did-it can''t be forged');
delete from public.members where user_id = :olive;
select t.is((select count(*) from public.members where user_id = :olive), 1, 'editor can''t remove the owner');
delete from public.spaces where id = 'space000home';
select t.is((select count(*) from public.spaces where id = 'space000home'), 1, 'editor can''t delete the Space');
-- A block can't be filed under a folder of another Space.
reset role;
select set_config('request.jwt.claim.sub', :mal, false);
insert into public.spaces (id, name, color) values ('space0other', 'Other', 'red');
insert into public.folders (id, space_id, title, created_at, touched_at) values ('folder0othr', 'space0other', 'Mal''s', 1, 1);
set role authenticated;
select set_config('request.jwt.claim.sub', :ed, false);
select t.fails($$insert into public.blocks (id, space_id, folder_id, kind, position) values ('block00evil', 'space000home', 'folder0othr', 'text', 1)$$,
  'can''t attach to another Space''s folder');
select t.fails($$update public.folders set space_id = 'space0other' where id = 'folder0groc'$$, 'can''t move a folder into a Space you''re not in');
reset role;
-- Even between two Spaces you're in, a row never moves (it would vanish from the first without a tombstone).
insert into public.members (space_id, user_id, role) values ('space0other', :ed, 'editor');
set role authenticated;
select set_config('request.jwt.claim.sub', :ed, false);
insert into public.folders (id, space_id, title, created_at, touched_at) values ('folder0edmv', 'space000home', 'Empty', 1, 1);
select t.fails($$update public.folders set space_id = 'space0other' where id = 'folder0edmv'$$, 'no moving between your Spaces');
-- Ids are per Space: someone elsewhere using the same id neither collides nor blocks anything.
insert into public.folders (id, space_id, title, created_at, touched_at) values ('folder0groc', 'space0other', 'Same id, other Space', 1, 1);
select t.is((select count(*) from public.folders where id = 'folder0groc'), 2, 'same id, two Spaces, no clash');
reset role;
delete from public.members where space_id = 'space0other' and user_id = :ed;

-- The used code can't be used again.
set role authenticated;
select set_config('request.jwt.claim.sub', :sam, false);
select t.fails($$select public.join_space((select code from codes))$$, 'invite is single-use');
reset role;
-- An expired code can't be used.
update public.invites set used_at = null, used_by = null, expires_at = now() - interval '1 minute';
set role authenticated;
select set_config('request.jwt.claim.sub', :sam, false);
select t.fails($$select public.join_space((select code from codes))$$, 'expired invite refused');
reset role;

-- ── Pull: everything since the cursor in your Spaces, members and Spaces whole ────────────────────────────────
set role authenticated;
select set_config('request.jwt.claim.sub', :ed, false);
create temp table p0 as select public.pull('0') as j;
select t.is((select jsonb_array_length(j->'spaces') from p0), 1, 'pull: my one Space');
select t.is((select jsonb_array_length(j->'members') from p0), 2, 'pull: its members');
select t.is((select jsonb_array_length(j->'folders') from p0), 2, 'pull: its folders only (not the other Space''s)');
select t.is((select count(*) from p0, jsonb_array_elements(j->'folders') f where f ? 'txid'), 0, 'pull: no txid in rows');
update public.blocks set body = 'Milk, 2' where id = 'block00milk';
create temp table p1 as select public.pull((select j->>'cursor' from p0)) as j;
select t.is((select jsonb_array_length(j->'blocks') from p1), 1, 'pull: only what changed since');
select t.is((select jsonb_array_length(j->'folders') from p1), 0, 'pull: nothing else');
reset role;
set role anon;
select t.fails($$select public.pull('0')$$, 'anon can''t pull');
reset role;

-- ── History: Olive's edit replaced by Ed is kept ─────────────────────────────────────────────────────────────
select t.is((select count(*) from public.history where row_id = 'block00milk' and replaced_by = :ed and old->>'checked' = '0'), 1, 'history kept');
set role authenticated;
select set_config('request.jwt.claim.sub', :ed, false);
select t.fails($$insert into public.history (space_id, tbl, row_id, old) values ('space000home', 'blocks', 'x', '{}')$$, 'history is read-only');
update public.blocks set body = 'Oat milk' where id = 'block00milk';
reset role;
select t.is((select count(*) from public.history where row_id = 'block00milk'), 1, 'your own follow-up edit adds no history');

-- ── Assigning: only to a member of that Space ───────────────────────────────────────────────────────────────
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
insert into public.schedules (id, space_id, folder_id, recur, assigned_to) values ('sched00kids', 'space000home', 'folder0groc', 'daily', :ed);
select t.fails($$insert into public.schedules (id, space_id, folder_id, recur, assigned_to) values ('sched00evil', 'space000home', 'folder0groc', 'daily', '00000000-0000-0000-0000-000000000004')$$,
  'can''t assign to a non-member');
insert into public.occurrences (id, space_id, folder_id, schedule_id, date, start_minute, duration_minutes, origin, status, assigned_to)
values ('occur00kids', 'space000home', 'folder0groc', 'sched00kids', '2026-10-19', 900, 30, 'schedule', 'planned', :ed);
-- Olive removes Ed: his assignments clear, his edits stay.
delete from public.members where user_id = :ed and space_id = 'space000home';
select t.is((select count(*) from public.schedules where id = 'sched00kids' and assigned_to is null), 1, 'removed member unassigned');
select t.is((select count(*) from public.occurrences where id = 'occur00kids' and assigned_to is null), 1, 'occurrence unassigned too');
select t.is((select count(*) from public.blocks where updated_by = :ed), 1, 'their edits stay');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :ed, false);
select t.is((select count(*) from public.folders), 0, 'removed member sees nothing');
reset role;

-- ── Size: 10 members at most ─────────────────────────────────────────────────────────────────────────────────
-- Olive + 9 more = 10; the 11th is refused.
truncate codes;
set role authenticated;
select set_config('request.jwt.claim.sub', :olive, false);
insert into public.invites (space_id) select 'space000home' from generate_series(1, 10);
reset role;
insert into codes select code from public.invites where used_at is null and expires_at > now();
do $$
declare c text; n int := 0;
begin
  for c in select code from codes loop
    n := n + 1;
    exit when n > 10;
    perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-' || lpad((n + 4)::text, 12, '0'), false);
    set local role authenticated;
    if n <= 9 then
      perform public.join_space(c);
    else
      perform t.fails(format('select public.join_space(%L)', c), '11th member refused');
    end if;
    reset role;
  end loop;
end $$;
select t.is((select count(*) from public.members where space_id = 'space000home'), 10, 'exactly 10');

-- ── Leaving, and deleting an account ────────────────────────────────────────────────────────────────────────
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000005', false);
delete from public.members where space_id = 'space000home' and user_id = auth.uid();
select t.is((select count(*) from public.spaces where id = 'space000home'), 0, 'left: nothing visible');
reset role;
select set_config('request.jwt.claim.sub', :olive, false);
set role authenticated;
delete from public.members where space_id = 'space000home' and user_id = auth.uid();
select t.is((select count(*) from public.members where user_id = :olive and space_id = 'space000home'), 1, 'owner can''t just leave');
reset role;
delete from auth.users where id = :olive;
select t.is((select count(*) from public.spaces where id = 'space000home'), 0, 'deleting the owner''s account deletes their Spaces');
select t.is((select count(*) from public.folders where space_id = 'space000home'), 0, '…and everything in them');
select t.is((select count(*) from public.history where space_id = 'space000home'), 0, '…and their history');

-- ── A function a later migration adds is callable by nobody until it's granted ──────────────────────────────────
create function public.later_one() returns int language sql as 'select 1';
select t.is(has_function_privilege('anon', 'public.later_one()', 'execute')::int, 0, 'later function: not anon');
select t.is(has_function_privilege('authenticated', 'public.later_one()', 'execute')::int, 0, 'later function: not authenticated');
drop function public.later_one();

-- ── What the app does in one request: share a Space and read back its id; make an invite and read its code ──────
insert into auth.users (id) values ('00000000-0000-0000-0000-000000000099');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000099', false);
create temp table made as with s as (insert into public.spaces (name, color) values ('Ret', 't') returning id) select id from s;
select t.is((select count(*) from made), 1, 'insert … returning id works');
create temp table code as with i as (insert into public.invites (space_id) select id from made returning code) select code from i;
select t.is((select count(*) from code), 1, 'invite … returning code works');
-- upsert (insert … on conflict update), as the phone sends rows
insert into public.folders (space_id, id, title, created_at, touched_at) select id, 'folderupsrt', 'one', 1, 1 from made
  on conflict (space_id, id) do update set title = excluded.title;
insert into public.folders (space_id, id, title, created_at, touched_at) select id, 'folderupsrt', 'two', 1, 1 from made
  on conflict (space_id, id) do update set title = excluded.title;
select t.is((select count(*) from public.folders where id = 'folderupsrt' and title = 'two'), 1, 'upsert updates');
reset role;

-- ── A phone tags the Space it shares; the tag comes back in the pull ───────────────────────────────────────────
insert into auth.users (id) values ('00000000-0000-0000-0000-000000000098');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000098', false);
insert into public.spaces (name, color, client_ref) values ('Tagged', 't', 'ref-123');
select t.is((select count(*) from jsonb_array_elements(public.pull('0')->'spaces') x where x->>'client_ref' = 'ref-123'), 1, 'tag comes back');
select t.fails($$update public.spaces set client_ref = 'other' where name = 'Tagged'$$, 'tag can''t be changed');
reset role;
