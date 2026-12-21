-- Whole-Budge sync, follow-ups (plan docs/superpowers/plans/2026-12-21-whole-budge-followups.md). Never edit a shipped
-- migration — add the next one.
--
-- Lines under a deleted idea. When an idea is deleted, or moves to another Space, its row in the Space it was in is
-- marked deleted, but its lines, times and check-ins there can stay live. Sharing a Space in place blanked only the
-- rows that were themselves deleted, and joining a Space blanked nothing, so whoever came in could read those lines
-- and their history. Now both first delete and blank them (blank_orphans), and their history goes.
--
-- A Space shared in place reaches every phone whole. Its rows keep their old stamps, so a phone of its owner's that
-- skipped it while it was hers alone (an older build, or one with whole-Budge sync off) heard of the Space but got only
-- what changed after its cursor. Now the pull sends all its live rows once (shared_txid). Live rows only: what was
-- deleted there still goes only by its own stamp, as share_personal meant. A phone of hers that already heard of a
-- delete must never be sent a stale one again (it could take an idea that has since moved on for one deleted), and a
-- phone that skipped the Space never had those rows, so it needs no tombstones.
--
-- One personal Space per phone Space. Two phones turning whole-Budge sync on at once could each make a server copy of
-- the same Space. Now a second one is refused (23505), and that phone finds the first by its tag (src/sync/whole.ts).

-- ── Lines under a deleted idea ──────────────────────────────────────────────────────────────────────────────────

-- Every live line, time and check-in in Space sid whose idea's row there is deleted is deleted too, and blanked as
-- share_personal blanks what was deleted (keys, folder and deleted_at stay). Each gets a fresh stamp: it's an ordinary
-- delete, and a phone whose copy of it lives in another Space now (its idea moved) leaves that copy alone. None of it
-- is kept in history, and the history it had goes too: every member of the Space can read history.
-- Internal: only share_personal and join_space call it.
create function public.blank_orphans(sid text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b text[];
  s text[];
  o text[];
begin
  perform set_config('budge.blanking', sid, true);
  with x as (
    update public.blocks r set deleted_at = now(), kind = 'text', body = '', checked = 0, position = 0, created_at = null,
      edited_at = null, pinned = 0
    from public.folders f
    where r.space_id = sid and r.deleted_at is null and f.space_id = sid and f.id = r.folder_id and f.deleted_at is not null
    returning r.id)
  select coalesce(array_agg(x.id), '{}') into b from x;
  with x as (
    update public.schedules r set deleted_at = now(), recur = 'once', days = null, date = null, start_minute = null,
      duration_minutes = null, travel_minutes = null, travel_source = null, assigned_to = null, block_id = null
    from public.folders f
    where r.space_id = sid and r.deleted_at is null and f.space_id = sid and f.id = r.folder_id and f.deleted_at is not null
    returning r.id)
  select coalesce(array_agg(x.id), '{}') into s from x;
  with x as (
    update public.occurrences r set deleted_at = now(), date = '', start_minute = 0, duration_minutes = 0, origin = '',
      status = '', completed_at = null, recovery_choice = null, assigned_to = null
    from public.folders f
    where r.space_id = sid and r.deleted_at is null and f.space_id = sid and f.id = r.folder_id and f.deleted_at is not null
    returning r.id)
  select coalesce(array_agg(x.id), '{}') into o from x;
  -- After the blanking, so an edit that slipped in before it took the row can't leave its history behind.
  delete from public.history h where h.space_id = sid and (
    (h.tbl = 'blocks' and h.row_id = any (b))
    or (h.tbl = 'schedules' and h.row_id = any (s))
    or (h.tbl = 'occurrences' and h.row_id = any (o)));
  perform set_config('budge.blanking', '', true);
end $$;
revoke execute on function public.blank_orphans(text) from public, anon, authenticated;

-- keep_history() as before (20261219000001_whole_budge.sql), plus: blank_orphans keeps no history of what it blanks.
create or replace function public.keep_history() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('budge.sharing_personal', true) is not distinct from old.space_id
     or current_setting('budge.blanking', true) is not distinct from old.space_id then
    return new;
  end if;
  -- Only when someone else's edit is replaced; your own edits in a row don't pile up history.
  if old.updated_by is distinct from auth.uid() then
    insert into public.history (space_id, tbl, row_id, old, replaced_by)
    values (old.space_id, tg_table_name, old.id, to_jsonb(old), auth.uid());
  end if;
  return new;
end $$;

-- ── A Space shared in place reaches every phone whole ───────────────────────────────────────────────────────────

-- The transaction that last shared it in place (share_personal). Set only there; no phone can write it.
alter table public.spaces add column shared_txid xid8;

-- share_personal() as before (20261219000001_whole_budge.sql), plus: lines under a deleted idea are deleted and
-- blanked first (so the blanking below covers them too), and the flip stamps shared_txid.
create or replace function public.share_personal(sid text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  sp public.spaces;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  select * into sp from public.spaces s where s.id = sid for update;
  if not found or sp.owner_id is distinct from auth.uid() then
    raise exception 'only the owner can change personal' using errcode = '42501';
  end if;
  if sp.unsorted then raise exception 'unsorted cannot change' using errcode = '42501'; end if;
  if not sp.personal then return; end if; -- already shared (another phone of yours did it)
  perform set_config('budge.sharing_personal', sid, true);
  perform public.blank_orphans(sid);
  update public.folders set title = '', color = null, symbol = null, gravity = null, created_at = 0, touched_at = 0,
    completed_at = null, kind = null, notes_custom = 0
    where space_id = sid and deleted_at is not null;
  update public.blocks set kind = 'text', body = '', checked = 0, position = 0, created_at = null, edited_at = null, pinned = 0
    where space_id = sid and deleted_at is not null;
  update public.schedules set recur = 'once', days = null, date = null, start_minute = null, duration_minutes = null,
    travel_minutes = null, travel_source = null, assigned_to = null, block_id = null
    where space_id = sid and deleted_at is not null;
  update public.occurrences set date = '', start_minute = 0, duration_minutes = 0, origin = '', status = '',
    completed_at = null, recovery_choice = null, assigned_to = null
    where space_id = sid and deleted_at is not null;
  delete from public.history h where h.space_id = sid and (
    (h.tbl = 'folders' and exists (select 1 from public.folders r where r.space_id = sid and r.id = h.row_id and r.deleted_at is not null))
    or (h.tbl = 'blocks' and exists (select 1 from public.blocks r where r.space_id = sid and r.id = h.row_id and r.deleted_at is not null))
    or (h.tbl = 'schedules' and exists (select 1 from public.schedules r where r.space_id = sid and r.id = h.row_id and r.deleted_at is not null))
    or (h.tbl = 'occurrences' and exists (select 1 from public.occurrences r where r.space_id = sid and r.id = h.row_id and r.deleted_at is not null)));
  update public.spaces set personal = false, shared_txid = pg_current_xact_id() where id = sid;
  perform set_config('budge.sharing_personal', '', true);
end $$;

-- join_space() as before (20261219000001_whole_budge.sql), plus: lines under a deleted idea are deleted and blanked
-- before the joiner is in, so nothing of them reaches them.
create or replace function public.join_space(invite_code text, name text default '') returns text
language plpgsql security definer set search_path = '' as $$
declare
  inv public.invites;
  n integer;
  space_is_personal boolean;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  select * into inv from public.invites where code = invite_code for update;
  if inv is null or inv.used_at is not null or inv.expires_at < now() then
    raise exception 'invite not valid' using errcode = 'P0001';
  end if;
  select s.personal into space_is_personal from public.spaces s where s.id = inv.space_id for update;
  if not found then raise exception 'invite not valid' using errcode = 'P0001'; end if;
  if space_is_personal then raise exception 'invite not valid' using errcode = 'P0001'; end if;
  if exists (select 1 from public.members where space_id = inv.space_id and user_id = auth.uid()) then
    return inv.space_id; -- already in; the invite stays for someone else
  end if;
  select count(*) into n from public.members where space_id = inv.space_id;
  if n >= 10 then raise exception 'space full' using errcode = 'P0001'; end if;
  perform public.blank_orphans(inv.space_id);
  insert into public.members (space_id, user_id, role, display_name)
  values (inv.space_id, auth.uid(), 'editor', left(coalesce(name, ''), 80));
  update public.invites set used_by = auth.uid(), used_at = now() where code = invite_code;
  return inv.space_id;
end $$;

-- pull(since) as before (20261219000001_whole_budge.sql), plus: a Space shared in place in [lo, hi) sends all its live
-- rows (a Space you joined then is still sent whole, tombstones too). shared_txid stays on the server, like txid.
create or replace function public.pull(since text) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  lo xid8 := since::xid8;
  hi xid8 := pg_snapshot_xmin(pg_current_snapshot());
  me uuid := auth.uid();
  mine text[];
  fresh text[];
  shared text[];
begin
  if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
  select coalesce(array_agg(m.space_id), '{}'),
         coalesce(array_agg(m.space_id) filter (where m.joined_txid >= lo and m.joined_txid < hi), '{}'),
         coalesce(array_agg(m.space_id) filter (where s.shared_txid >= lo and s.shared_txid < hi), '{}')
    into mine, fresh, shared
    from public.members m join public.spaces s on s.id = m.space_id where m.user_id = me and not s.personal;
  -- A row is sent if it changed in [lo, hi), or its Space is one you joined in [lo, hi) (then it's all sent), or it's
  -- live and its Space was shared in place in [lo, hi).
  return jsonb_build_object(
    'cursor', hi::text,
    'spaces', coalesce((select jsonb_agg(to_jsonb(s) - 'txid' - 'shared_txid') from public.spaces s where s.id = any (mine)), '[]'),
    'members', coalesce((select jsonb_agg(to_jsonb(m) - 'txid' - 'joined_txid') from public.members m where m.space_id = any (mine)), '[]'),
    'folders', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.folders r
      where r.space_id = any (mine) and r.txid < hi and (r.txid >= lo or r.space_id = any (fresh) or (r.space_id = any (shared) and r.deleted_at is null))), '[]'),
    'blocks', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.blocks r
      where r.space_id = any (mine) and r.txid < hi and (r.txid >= lo or r.space_id = any (fresh) or (r.space_id = any (shared) and r.deleted_at is null))), '[]'),
    'schedules', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.schedules r
      where r.space_id = any (mine) and r.txid < hi and (r.txid >= lo or r.space_id = any (fresh) or (r.space_id = any (shared) and r.deleted_at is null))), '[]'),
    'occurrences', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.occurrences r
      where r.space_id = any (mine) and r.txid < hi and (r.txid >= lo or r.space_id = any (fresh) or (r.space_id = any (shared) and r.deleted_at is null))), '[]')
  );
end $$;

-- pull_whole(since) as before (20261219000001_whole_budge.sql), plus: a Space shared in place in [lo, hi) sends all its
-- live rows and your live placements in it (a Space you joined then is still sent whole, tombstones too). shared_txid
-- stays on the server, like txid.
create or replace function public.pull_whole(since text) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  lo xid8 := since::xid8;
  hi xid8 := pg_snapshot_xmin(pg_current_snapshot());
  me uuid := auth.uid();
  mine text[];
  fresh text[];
  shared text[];
begin
  if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
  select coalesce(array_agg(m.space_id), '{}'),
         coalesce(array_agg(m.space_id) filter (where m.joined_txid >= lo and m.joined_txid < hi), '{}'),
         coalesce(array_agg(m.space_id) filter (where s.shared_txid >= lo and s.shared_txid < hi), '{}')
    into mine, fresh, shared
    from public.members m join public.spaces s on s.id = m.space_id where m.user_id = me;
  -- A row is sent if it changed in [lo, hi), or its Space is one you joined in [lo, hi) (then it's all sent), or it's
  -- live and its Space was shared in place in [lo, hi).
  return jsonb_build_object(
    'cursor', hi::text,
    'spaces', coalesce((select jsonb_agg(to_jsonb(s) - 'txid' - 'shared_txid') from public.spaces s where s.id = any (mine)), '[]'),
    'members', coalesce((select jsonb_agg(to_jsonb(m) - 'txid' - 'joined_txid') from public.members m where m.space_id = any (mine)), '[]'),
    'folders', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.folders r
      where r.space_id = any (mine) and r.txid < hi and (r.txid >= lo or r.space_id = any (fresh) or (r.space_id = any (shared) and r.deleted_at is null))), '[]'),
    'blocks', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.blocks r
      where r.space_id = any (mine) and r.txid < hi and (r.txid >= lo or r.space_id = any (fresh) or (r.space_id = any (shared) and r.deleted_at is null))), '[]'),
    'schedules', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.schedules r
      where r.space_id = any (mine) and r.txid < hi and (r.txid >= lo or r.space_id = any (fresh) or (r.space_id = any (shared) and r.deleted_at is null))), '[]'),
    'occurrences', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.occurrences r
      where r.space_id = any (mine) and r.txid < hi and (r.txid >= lo or r.space_id = any (fresh) or (r.space_id = any (shared) and r.deleted_at is null))), '[]'),
    'placements', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.placements r
      where r.owner_id = me and r.space_id = any (mine) and r.txid < hi and (r.txid >= lo or r.space_id = any (fresh) or (r.space_id = any (shared) and r.deleted_at is null))), '[]')
  );
end $$;

-- ── One personal Space per phone Space ──────────────────────────────────────────────────────────────────────────

-- client_ref on a personal Space is the phone id it was made from (whole.ts), the same on every phone of yours.
create unique index spaces_personal_ref on public.spaces (owner_id, client_ref) where personal and client_ref is not null;
