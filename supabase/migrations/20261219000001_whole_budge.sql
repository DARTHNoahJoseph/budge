-- Whole-Budge sync, part 1 (plan docs/superpowers/plans/2026-12-19-whole-budge-sync.md; spec
-- docs/superpowers/specs/2026-12-19-budge-ai-station-design.md). A person can keep every Space on the server, not only
-- the ones they share. Never edit a shipped migration — add the next one.
--
-- Personal Space: owner-only. It can never be invited to or joined, and it can't become personal while anyone else is
-- in it. Only its owner turns that on or off.
-- Unsorted Space: one per person, always personal, for ideas in no Space. It never stops (or starts) being unsorted.
-- Placements: which of your Spaces each idea is in. Owner-only, even in a Space shared with others. A placement's
-- space_id is the Space the idea is shown in; the idea's own row lives in its home Space, which can be another one, so
-- there's no foreign key to folders.

-- ── Personal and unsorted Spaces ────────────────────────────────────────────────────────────────────────────────

alter table public.spaces
  add column personal boolean not null default false,
  add column unsorted boolean not null default false,
  add constraint spaces_unsorted_is_personal check (not unsorted or personal);
-- Two phones turning this on at once, or a lost answer and a retry, still make one.
create unique index spaces_one_unsorted on public.spaces (owner_id) where unsorted;

-- security definer so it sees the Space and every member, whoever is asking (and with no recursion through RLS).
-- Becoming personal also deletes the Space's invites: one made while it was shared must never let anyone in once it's
-- shared again. Stopping being personal goes only through share_personal() (below), which first blanks what was
-- deleted there.
create function public.guard_personal() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.unsorted is distinct from old.unsorted then
    raise exception 'unsorted cannot change' using errcode = '42501';
  end if;
  if new.personal is distinct from old.personal then
    if old.owner_id is distinct from auth.uid() then
      raise exception 'only the owner can change personal' using errcode = '42501';
    end if;
    if new.personal then
      -- A join locks this Space's row first (join_space), so it can't slip in between this count and the commit.
      if (select count(*) from public.members m where m.space_id = old.id) > 1 then
        raise exception 'space has other members' using errcode = '42501';
      end if;
      delete from public.invites i where i.space_id = old.id;
    elsif current_setting('budge.sharing_personal', true) is distinct from old.id then
      raise exception 'share it with share_personal' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger guard_personal before update on public.spaces for each row execute function public.guard_personal();

-- Only for a Space you're in (anyone else learns nothing about a Space id).
create function public.is_personal(sid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.personal from public.spaces s where s.id = sid and public.is_member(sid)), false);
$$;

alter policy invites_create on public.invites
  with check (public.is_owner(space_id) and created_by = (select auth.uid()) and not public.is_personal(space_id));

-- join_space as before (20261019000001_shared_spaces.sql), plus: a personal Space can't be joined, whatever the code.
-- The check reads the Space's row after locking it, so it sees a change to personal that committed meanwhile.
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
  insert into public.members (space_id, user_id, role, display_name)
  values (inv.space_id, auth.uid(), 'editor', left(coalesce(name, ''), 80));
  update public.invites set used_by = auth.uid(), used_at = now() where code = invite_code;
  return inv.space_id;
end $$;

-- ── Placements ──────────────────────────────────────────────────────────────────────────────────────────────────

-- Never hard-deleted by a phone while syncing: removing an idea from a Space is a tombstone (deleted_at), so another
-- phone hears about it. Deleting the Space or the account deletes them.
create table public.placements (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  space_id text not null references public.spaces (id) on delete cascade,
  folder_id text not null check (length(folder_id) between 8 and 40),
  deleted_at timestamptz,
  updated_at timestamptz not null default now(),
  txid xid8 not null default pg_current_xact_id(),
  primary key (owner_id, space_id, folder_id)
);
create index placements_pull on public.placements (owner_id, txid);
create index placements_space on public.placements (space_id);

-- Stamps every write; a placement never changes whose it is, its Space or its idea (moving it would vanish it from the
-- first Space without a tombstone). An upsert setting them to the same values is fine.
create function public.stamp_placement() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.txid := pg_current_xact_id();
  if tg_op = 'UPDATE' then
    if new.owner_id is distinct from old.owner_id or new.space_id is distinct from old.space_id
       or new.folder_id is distinct from old.folder_id then
      raise exception 'a placement can''t move' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger stamp before insert or update on public.placements for each row execute function public.stamp_placement();

-- Leaving a Space, or being removed from it, takes your placements in it with you. Otherwise they'd stay on the server
-- where you can't see or delete them (the rule below needs membership), and a re-join would send the stale ones back.
create function public.drop_placements() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.placements p where p.owner_id = old.user_id and p.space_id = old.space_id;
  return old;
end $$;
create trigger drop_placements after delete on public.members for each row execute function public.drop_placements();

alter table public.placements enable row level security;
create policy placements_own on public.placements for all to authenticated
  using (owner_id = (select auth.uid()) and public.is_member(space_id))
  with check (owner_id = (select auth.uid()) and public.is_member(space_id));

-- ── Grants (Supabase gives a new table to the API roles whole; start from nothing) ───────────────────────────────

revoke all on public.placements from anon, authenticated;
grant select, delete on public.placements to authenticated;
grant insert (space_id, folder_id, deleted_at) on public.placements to authenticated;
-- space_id and folder_id only so an upsert (supabase-js sets every sent column again on conflict) works; the
-- stamp_placement trigger refuses any real change to them.
grant update (space_id, folder_id, deleted_at) on public.placements to authenticated;
grant insert (personal, unsorted) on public.spaces to authenticated;
grant update (personal) on public.spaces to authenticated;
grant execute on function public.is_personal(text) to authenticated;

-- ── Turning it off ──────────────────────────────────────────────────────────────────────────────────────────────

-- Deletes your server copy in one transaction: all your placements, and every personal Space you own (unsorted is
-- always personal) with everything in it. Spaces shared with others stay. One step, so another phone of yours never
-- pulls a half-finished state (a personal Space gone while unsorted is still there would read as "deleted").
-- Runs as you: row-level security lets an owner delete their own Spaces and placements, and the cascades do the rest.
create function public.disable_whole() returns void
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  delete from public.placements p where p.owner_id = auth.uid();
  delete from public.spaces s where s.owner_id = auth.uid() and s.personal;
end $$;
revoke execute on function public.disable_whole() from public, anon, authenticated;
grant execute on function public.disable_whole() to authenticated;

-- ── Sharing one of your own Spaces in place ─────────────────────────────────────────────────────────────────────

-- A personal Space can hold what its owner deleted (and old copies a move left behind), still on the server as
-- tombstones, and, if it was shared once before, things others wrote and someone deleted. Whoever joins it gets its
-- rows whole, so before it's shared those tombstones are blanked: keys, space, folder and deleted_at stay (and their
-- stamps, below), so a phone that hasn't heard of a delete yet still applies it; everything else goes. The history of
-- those rows goes too. One transaction with the flip, and the only way back from personal (guard_personal).
-- security definer: the flag below is set here and nowhere else. Unsorted is never shared.
create function public.share_personal(sid text) returns void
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
  update public.spaces set personal = false where id = sid;
  perform set_config('budge.sharing_personal', '', true);
end $$;
revoke execute on function public.share_personal(text) from public, anon, authenticated;
grant execute on function public.share_personal(text) to authenticated;

-- stamp() as before (20261019000001_shared_spaces.sql), plus: a tombstone share_personal blanks keeps its stamp. The
-- phones that have the delete have nothing new to hear (and one that pulls it again mustn't take a stale move for a
-- delete); a phone that hasn't pulled it yet still gets it, by its old txid.
create or replace function public.stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and tg_table_name <> 'spaces' then
    if old.deleted_at is not null and new.deleted_at is not distinct from old.deleted_at
       and current_setting('budge.sharing_personal', true) is not distinct from old.space_id then
      if new.id is distinct from old.id or new.space_id is distinct from old.space_id then
        raise exception 'a row can''t change id or Space' using errcode = '42501';
      end if;
      new.updated_at := old.updated_at;
      new.updated_by := old.updated_by;
      new.txid := old.txid;
      new.created_by := old.created_by;
      return new;
    end if;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  new.txid := pg_current_xact_id();
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
  else
    if new.id is distinct from old.id then
      raise exception 'a row can''t change id' using errcode = '42501';
    end if;
    if tg_table_name <> 'spaces' then
      if new.space_id is distinct from old.space_id then
        raise exception 'a row can''t change Space' using errcode = '42501';
      end if;
    end if;
    new.created_by := old.created_by;
  end if;
  return new;
end $$;

-- keep_history() as before, plus: blanking a tombstone (share_personal) keeps no history of it.
create or replace function public.keep_history() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('budge.sharing_personal', true) is not distinct from old.space_id then
    return new;
  end if;
  -- Only when someone else's edit is replaced; your own edits in a row don't pile up history.
  if old.updated_by is distinct from auth.uid() then
    insert into public.history (space_id, tbl, row_id, old, replaced_by)
    values (old.space_id, tg_table_name, old.id, to_jsonb(old), auth.uid());
  end if;
  return new;
end $$;

-- ── Pulling ─────────────────────────────────────────────────────────────────────────────────────────────────────

-- pull(since), which builds from before whole-Budge sync call: as before (20261019000001_shared_spaces.sql), but
-- leaving out Spaces of yours alone (personal and unsorted), everything in them, and placements. An older build would
-- take such a Space for one of its own and show it (a second phone of yours runs old code at least once before an
-- update applies). Shared Spaces are as before.
create or replace function public.pull(since text) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  lo xid8 := since::xid8;
  hi xid8 := pg_snapshot_xmin(pg_current_snapshot());
  me uuid := auth.uid();
  mine text[];
  fresh text[];
begin
  if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
  select coalesce(array_agg(m.space_id), '{}'),
         coalesce(array_agg(m.space_id) filter (where m.joined_txid >= lo and m.joined_txid < hi), '{}')
    into mine, fresh
    from public.members m join public.spaces s on s.id = m.space_id where m.user_id = me and not s.personal;
  -- A row is sent if it changed in [lo, hi), or its Space is one you joined in [lo, hi) (then it's all sent).
  return jsonb_build_object(
    'cursor', hi::text,
    'spaces', coalesce((select jsonb_agg(to_jsonb(s) - 'txid') from public.spaces s where s.id = any (mine)), '[]'),
    'members', coalesce((select jsonb_agg(to_jsonb(m) - 'txid' - 'joined_txid') from public.members m where m.space_id = any (mine)), '[]'),
    'folders', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.folders r
      where r.space_id = any (mine) and r.txid < hi and (r.txid >= lo or r.space_id = any (fresh))), '[]'),
    'blocks', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.blocks r
      where r.space_id = any (mine) and r.txid < hi and (r.txid >= lo or r.space_id = any (fresh))), '[]'),
    'schedules', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.schedules r
      where r.space_id = any (mine) and r.txid < hi and (r.txid >= lo or r.space_id = any (fresh))), '[]'),
    'occurrences', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.occurrences r
      where r.space_id = any (mine) and r.txid < hi and (r.txid >= lo or r.space_id = any (fresh))), '[]')
  );
end $$;

-- pull_whole(since), which builds with whole-Budge sync always call (whether it's on or not): every Space you're in,
-- your own included, as pull was before, plus 'placements': your own, in your Spaces, in the same window and with the
-- same fresh-join rule as the content.
create function public.pull_whole(since text) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  lo xid8 := since::xid8;
  hi xid8 := pg_snapshot_xmin(pg_current_snapshot());
  me uuid := auth.uid();
  mine text[];
  fresh text[];
begin
  if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
  select coalesce(array_agg(m.space_id), '{}'),
         coalesce(array_agg(m.space_id) filter (where m.joined_txid >= lo and m.joined_txid < hi), '{}')
    into mine, fresh
    from public.members m where m.user_id = me;
  -- A row is sent if it changed in [lo, hi), or its Space is one you joined in [lo, hi) (then it's all sent).
  return jsonb_build_object(
    'cursor', hi::text,
    'spaces', coalesce((select jsonb_agg(to_jsonb(s) - 'txid') from public.spaces s where s.id = any (mine)), '[]'),
    'members', coalesce((select jsonb_agg(to_jsonb(m) - 'txid' - 'joined_txid') from public.members m where m.space_id = any (mine)), '[]'),
    'folders', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.folders r
      where r.space_id = any (mine) and r.txid < hi and (r.txid >= lo or r.space_id = any (fresh))), '[]'),
    'blocks', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.blocks r
      where r.space_id = any (mine) and r.txid < hi and (r.txid >= lo or r.space_id = any (fresh))), '[]'),
    'schedules', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.schedules r
      where r.space_id = any (mine) and r.txid < hi and (r.txid >= lo or r.space_id = any (fresh))), '[]'),
    'occurrences', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.occurrences r
      where r.space_id = any (mine) and r.txid < hi and (r.txid >= lo or r.space_id = any (fresh))), '[]'),
    'placements', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.placements r
      where r.owner_id = me and r.space_id = any (mine) and r.txid < hi and (r.txid >= lo or r.space_id = any (fresh))), '[]')
  );
end $$;
revoke execute on function public.pull_whole(text) from public, anon, authenticated;
grant execute on function public.pull_whole(text) to authenticated;
