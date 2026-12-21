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
--
-- Each batch of changes in one transaction. A phone sent its changes as separate requests, table by table, so another
-- phone of yours that pulled between two of them could see half a change (an idea's new home row without its old
-- home's tombstone) and end up with two live copies. Now a phone sends each batch in one call (push_batch), and a pull
-- sees all of it or none of it. Older builds keep sending the separate requests; nothing about those changes.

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

-- ── Each batch of changes in one transaction ────────────────────────────────────────────────────────────────────
-- push_batch(ops): a phone's batch of writes, applied in order in one transaction. It runs as the caller (security
-- invoker), so row-level security, column grants and every trigger apply exactly as they do to the same writes sent
-- one by one, as older builds still send them (the table API: upsert, update). Each op is undone alone if the server
-- refuses it for good (a rule or a constraint, SQLSTATE 23…, 22… or 42…, the phone's isPermanent): it's reported and
-- the rest still land, as a refused request was dropped alone before. Any other error undoes the whole call, so nothing
-- lands and the phone keeps the batch to send again.
--
-- Something this server doesn't know yet is held, not refused: an op kind, a table not on the list below, or a key
-- that isn't one of the table's columns fails the whole call (0A000, outside those classes). A newer phone may send
-- something this server doesn't know yet; holding it keeps the write on the phone until the server catches up (a
-- migration), and then it all goes. Refused, it would be dropped from the phone's queue for good. (The table API held
-- an unknown column the same way.)
--
-- ops, each one of (the phone's BatchOp, src/sync/engine.ts):
--   {op: upsert, table, rows}: insert, or on conflict (space_id, id) update exactly the keys each row has.
--   {op: patch, table, space_id, id, fields}: update those keys, only while the row is live.
--   {op: tombstone, table, space_id, ids}: mark them deleted.
--   {op: space, id, fields}: a Space's name, color and symbol.
--   {op: place, rows: [{space_id, folder_id}]}: your placements, made, or back from a tombstone.
--   {op: restamp, rows: [{space_id, folder_id}]}: your placements stamped again, only those still live. A phone sends
--     your placement again when an idea's home moves out of a Space it stays in, so your other phones keep it there; a
--     re-send that lands after you took the idea out of that Space on another phone must never put it back.
--   {op: unplace, space_ids, folder_ids}: your placements of these ideas in these Spaces, marked deleted.
-- table is folders, blocks, schedules or occurrences; any other is held, and so is a key that isn't a column of the
-- table it's for (a Space's fields: spaces; a placement's row: placements).
-- Returns {results: [...]}, one per op, in order: {ok: true}, with count (rows changed) for a single update, or with
-- refused (the indexes of the rows that didn't land) for an upsert or place of several rows that was refused and
-- tried again row by row; or {ok: false, code}.
create function public.push_batch(ops jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  op jsonb;
  item jsonb;
  kind text;
  tbl text;
  cols text[];
  keys text[];
  stmts text[];
  res jsonb;
  results jsonb := '[]';
  refused jsonb;
  n bigint;
  k integer;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  if jsonb_typeof(ops) is distinct from 'array' then raise exception 'ops must be an array' using errcode = '22023'; end if;
  for op in select e.value from jsonb_array_elements(ops) with ordinality as e (value, i) order by e.i loop
    begin
      kind := op->>'op';
      -- What this server doesn't know yet is held (0A000, see above): the whole call fails before anything lands.
      if kind is null or kind not in ('upsert', 'patch', 'tombstone', 'space', 'place', 'restamp', 'unplace') then
        raise exception 'push_batch: no op %', coalesce(kind, '(none)') using errcode = '0A000';
      end if;
      tbl := case when kind in ('upsert', 'patch', 'tombstone') then op->>'table' when kind = 'space' then 'spaces'
        when kind in ('place', 'restamp') then 'placements' end;
      if kind in ('upsert', 'patch', 'tombstone') and (tbl is null or tbl not in ('folders', 'blocks', 'schedules', 'occurrences')) then
        raise exception 'push_batch: no writes to %', coalesce(tbl, '(no table)') using errcode = '0A000';
      end if;
      cols := null;
      if tbl is not null then
        select array_agg(a.attname::text) into cols from pg_catalog.pg_attribute a
          where a.attrelid = format('public.%I', tbl)::regclass and a.attnum > 0 and not a.attisdropped;
      end if;
      -- Every key a row or a change carries must be a column there.
      for item in select e.value from jsonb_array_elements(case when kind in ('upsert', 'place', 'restamp') then op->'rows'
          when kind in ('patch', 'space') then jsonb_build_array(coalesce(op->'fields', '{}')) else '[]' end) as e (value) loop
        select array_agg(c order by c) into keys from jsonb_object_keys(item) as c where c <> all (cols);
        if keys is not null then raise exception 'push_batch: % has no column %', tbl, keys[1] using errcode = '0A000'; end if;
      end loop;
      case kind
      when 'upsert' then
        -- One statement per row, each with that row's own keys (a key not sent never overwrites a column).
        stmts := '{}';
        for item in select e.value from jsonb_array_elements(op->'rows') with ordinality as e (value, i) order by e.i loop
          select array_agg(c) into keys from jsonb_object_keys(item) as c;
          if keys is null then raise exception 'push_batch: an empty row' using errcode = '22023'; end if;
          stmts := stmts || format(
            'insert into public.%1$I (%2$s) select %2$s from jsonb_populate_record(null::public.%1$I, $1) on conflict (space_id, id) do update set %3$s',
            tbl,
            (select string_agg(format('%I', c), ', ') from unnest(keys) as c),
            (select string_agg(format('%1$I = excluded.%1$I', c), ', ') from unnest(keys) as c));
        end loop;
        begin
          for k in 1 .. coalesce(array_length(stmts, 1), 0) loop
            execute stmts[k] using op->'rows'->(k - 1);
          end loop;
          res := '{"ok": true}';
        exception when others then
          if left(sqlstate, 2) not in ('23', '22', '42') or array_length(stmts, 1) < 2 then raise; end if;
          -- One bad row can't hold up the rest: each is tried again on its own.
          refused := '[]';
          for k in 1 .. array_length(stmts, 1) loop
            begin
              execute stmts[k] using op->'rows'->(k - 1);
            exception when others then
              if left(sqlstate, 2) not in ('23', '22', '42') then raise; end if;
              refused := refused || to_jsonb(k - 1);
            end;
          end loop;
          res := jsonb_build_object('ok', true, 'refused', refused);
        end;
      when 'patch' then
        select array_agg(c) into keys from jsonb_object_keys(op->'fields') as c;
        if keys is null then raise exception 'push_batch: nothing to change' using errcode = '22023'; end if;
        -- Only a live row: a change for one deleted meanwhile counts 0, and the phone sends the row whole.
        execute format(
          'update public.%1$I t set %2$s from jsonb_populate_record(null::public.%1$I, $1) as r where t.space_id = $2 and t.id = $3 and t.deleted_at is null',
          tbl, (select string_agg(format('%1$I = r.%1$I', c), ', ') from unnest(keys) as c))
          using op->'fields', op->>'space_id', op->>'id';
        get diagnostics n = row_count;
        res := jsonb_build_object('ok', true, 'count', n);
      when 'tombstone' then
        execute format('update public.%I set deleted_at = now() where space_id = $1 and id = any ($2)', tbl)
          using op->>'space_id', array(select jsonb_array_elements_text(op->'ids'));
        get diagnostics n = row_count;
        res := jsonb_build_object('ok', true, 'count', n);
      when 'space' then
        select array_agg(c) into keys from jsonb_object_keys(op->'fields') as c;
        if keys is null then raise exception 'push_batch: nothing to change' using errcode = '22023'; end if;
        -- Whether it's personal goes only by its own calls (and the rules behind them), never in a batch.
        if not keys <@ array['name', 'color', 'symbol'] then
          raise exception 'push_batch: only a Space''s name, color and symbol' using errcode = '42501';
        end if;
        execute format('update public.spaces s set %s from jsonb_populate_record(null::public.spaces, $1) as r where s.id = $2',
          (select string_agg(format('%1$I = r.%1$I', c), ', ') from unnest(keys) as c))
          using op->'fields', op->>'id';
        get diagnostics n = row_count;
        res := jsonb_build_object('ok', true, 'count', n);
      when 'place' then
        -- Owner is the caller (the column's default); one that's there comes back from a tombstone.
        begin
          insert into public.placements (space_id, folder_id, deleted_at)
            select distinct x.space_id, x.folder_id, null::timestamptz from jsonb_to_recordset(op->'rows') as x (space_id text, folder_id text)
            on conflict (owner_id, space_id, folder_id) do update
              set space_id = excluded.space_id, folder_id = excluded.folder_id, deleted_at = excluded.deleted_at;
          res := '{"ok": true}';
        exception when others then
          if left(sqlstate, 2) not in ('23', '22', '42') or jsonb_array_length(op->'rows') < 2 then raise; end if;
          refused := '[]';
          for k in 0 .. jsonb_array_length(op->'rows') - 1 loop
            begin
              insert into public.placements (space_id, folder_id, deleted_at)
                select x.space_id, x.folder_id, null::timestamptz from jsonb_to_record(op->'rows'->k) as x (space_id text, folder_id text)
                on conflict (owner_id, space_id, folder_id) do update
                  set space_id = excluded.space_id, folder_id = excluded.folder_id, deleted_at = excluded.deleted_at;
            exception when others then
              if left(sqlstate, 2) not in ('23', '22', '42') then raise; end if;
              refused := refused || to_jsonb(k);
            end;
          end loop;
          res := jsonb_build_object('ok', true, 'refused', refused);
        end;
      when 'restamp' then
        -- Never inserts, never revives: a placement that's missing or deleted stays as it is.
        update public.placements p set deleted_at = null
          from (select distinct x.space_id, x.folder_id from jsonb_to_recordset(op->'rows') as x (space_id text, folder_id text)) as x
          where p.owner_id = auth.uid() and p.space_id = x.space_id and p.folder_id = x.folder_id and p.deleted_at is null;
        get diagnostics n = row_count;
        res := jsonb_build_object('ok', true, 'count', n);
      when 'unplace' then
        update public.placements p set deleted_at = now()
          where p.space_id = any (array(select jsonb_array_elements_text(op->'space_ids')))
            and p.folder_id = any (array(select jsonb_array_elements_text(op->'folder_ids')));
        get diagnostics n = row_count;
        res := jsonb_build_object('ok', true, 'count', n);
      end case;
    exception when others then
      -- Held (0A000) or any other error that isn't a refusal: the whole call fails, nothing lands.
      if left(sqlstate, 2) not in ('23', '22', '42') then raise; end if;
      res := jsonb_build_object('ok', false, 'code', sqlstate);
    end;
    results := results || jsonb_build_array(res);
  end loop;
  return jsonb_build_object('results', results);
end $$;
revoke execute on function public.push_batch(jsonb) from public, anon, authenticated;
grant execute on function public.push_batch(jsonb) to authenticated;
