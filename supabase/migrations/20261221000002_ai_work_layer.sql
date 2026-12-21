-- The AI work layer, part 1: the safety line (plan docs/superpowers/plans/2026-12-21-ai-work-layer.md; spec
-- docs/superpowers/specs/2026-12-19-budge-ai-station-design.md). Never edit a shipped migration — add the next one.
--
-- The safety line. A person can connect AI apps (Claude, ChatGPT, a model on their own computer) to their Budge. Each
-- app signs in through Supabase's OAuth server and gets a token with the same rights as the person's own session, plus
-- a client_id claim naming the app. Left alone, such a token could skip Budge's tools and write straight to the
-- tables. So, for any token that carries a client_id:
--   - It writes nothing directly. Every synced table is read-only to it: no row added, changed or deleted, through the
--     table API or through a function that runs as the caller (push_batch, disable_whole). Nor can it share a Space,
--     join one, invite anyone, connect another AI, or let AIs into a Space.
--   - It reads only while its connection is live. An app the person disconnected reads nothing at all, even with a
--     token that hasn't run out yet.
--   - It reads only what it may: its person's own Spaces, and a Space shared with others only once that Space's owner
--     has turned on "AIs can work here". Connecting an AI never shows it someone else's things without their Space's
--     owner choosing it.
-- An AI's work goes only through functions made for it (security definer), which check its connection, keep to the
-- rules and log what it did. A person's own session (no client_id) keeps exactly the rights it had.
--
-- The rules on the synced tables below are restrictive: Postgres requires each on top of the table's existing rules, so
-- they can only take rights away, and for a person's session they always hold.

-- ── Who's asking ────────────────────────────────────────────────────────────────────────────────────────────────

-- An AI app's token: Supabase's OAuth access tokens carry the app's client_id; a person's own session has none.
create function public.is_ai() returns boolean
language sql stable set search_path = '' as $$
  select (auth.jwt() ->> 'client_id') is not null
$$;

-- ── Connections ─────────────────────────────────────────────────────────────────────────────────────────────────

-- One AI app one person connected (one OAuth client): the same app connected by two people is two connections. One
-- that's disconnected stays, marked revoked, so the log still says who did what; the same app connecting again later
-- is a new connection. Only the functions below write here.
create table public.connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id text not null check (length(client_id) <= 200),
  name text not null check (length(name) between 1 and 60),
  kind text not null default 'other' check (kind in ('claude', 'chatgpt', 'local', 'other')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz
);
-- One live connection per app per person, so the app signing in again finds the same one.
create unique index connections_live on public.connections (user_id, client_id) where revoked_at is null;
create index connections_user on public.connections (user_id);

-- The live connection of the AI asking, or null: for a person's session, for an app the person disconnected, and for
-- one never connected. security definer so it reads connections past their row-level security, which itself asks
-- this. Never raises: the rules below call it.
create function public.ai_conn() returns uuid
language sql stable security definer set search_path = '' as $$
  select c.id from public.connections c
  where public.is_ai() and c.user_id = (select auth.uid()) and c.client_id = (auth.jwt() ->> 'client_id')
    and c.revoked_at is null
$$;

-- ── "AIs can work here" ─────────────────────────────────────────────────────────────────────────────────────────

-- Whether the owner of a shared Space lets AIs work in it: the AIs of everyone in it, the owner's and the other
-- members'. Off until the owner turns it on, and only set_ai_allowed() changes it (it's in no grant). Phones pull it
-- with the Space; one that doesn't know it yet ignores it.
alter table public.spaces add column ai_allowed boolean not null default false;

-- Whether the caller may read Space sid: they're in it, and, for an AI, its connection is live and the Space is its
-- person's own (personal, unsorted included) or its owner lets AIs work there. security definer so it reads the Space
-- past the Space's own row-level security, which itself asks this. Never raises: the rules below call it.
create function public.ai_can_see(sid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_member(sid) and (not public.is_ai() or (public.ai_conn() is not null
    and exists (select 1 from public.spaces s where s.id = sid and (s.personal or s.ai_allowed))))
$$;

-- For what only a person may do: sharing, joining, connecting AIs, letting them into a Space. Internal: the security
-- definer functions that need it call it first.
create function public.not_ai() returns void
language plpgsql stable set search_path = '' as $$
begin
  if public.is_ai() then raise exception 'not for AI connections' using errcode = '42501'; end if;
end $$;

-- The connection of the AI asking, for the functions an AI works through: refuses an AI that isn't connected (or was
-- disconnected), and notes that it was seen. A person's session gets null. Internal.
-- Noting it takes the connection's row lock until the AI's call ends, so a disconnect waits for a call already under
-- way; and the update checks the row again once it has the lock, so a call that started after a disconnect is refused.
create function public.me_conn() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  c uuid;
begin
  if not public.is_ai() then return null; end if;
  c := public.ai_conn();
  update public.connections set last_seen_at = now() where id = c and revoked_at is null;
  if not found then raise exception 'this AI isn''t connected' using errcode = '42501'; end if;
  return c;
end $$;

-- ── The activity log ────────────────────────────────────────────────────────────────────────────────────────────

-- Who did what, a person or one of their AIs, for the Station. Append-only, never editable by anyone. A row in a Space
-- is read by whoever may read that Space (its members, and AIs where they may); a row in no Space (an AI disconnected)
-- is its person's own, and no AI reads it. Only functions write here.
create table public.activity (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade, -- whose log it is
  space_id text references public.spaces (id) on delete cascade,
  folder_id text,
  actor_user uuid,
  actor_conn uuid references public.connections (id) on delete set null,
  action text not null,
  summary text not null check (length(summary) <= 500),
  ref jsonb,
  at timestamptz not null default now()
);
create index activity_space on public.activity (space_id, at);
create index activity_user on public.activity (user_id, at);
create index activity_conn on public.activity (actor_conn);

-- Refuses every change to a row of the log, and emptying it, from anyone, the table's owner included. Only a cascade
-- from a foreign key gets through, as it must: deleting a Space or an account takes its log with it ("Delete
-- everything", turning whole-Budge sync off, stopping sharing), and deleting a connection leaves its rows naming none.
-- Postgres runs a cascade from inside the foreign key's own trigger, so this trigger is then nested in it
-- (pg_trigger_depth() 2 or more), where a direct update or delete reaches it at depth 1. Even nested, an update may only
-- clear actor_conn: that's all a cascade does here.
create function public.guard_activity() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op <> 'TRUNCATE' and pg_trigger_depth() > 1 then
    if tg_op = 'DELETE' then return old; end if;
    if new.actor_conn is null and to_jsonb(new) - 'actor_conn' = to_jsonb(old) - 'actor_conn' then return new; end if;
  end if;
  raise exception 'the activity log can''t be changed' using errcode = '42501';
end $$;
create trigger guard_activity before update or delete on public.activity
  for each row execute function public.guard_activity();
create trigger guard_activity_truncate before truncate on public.activity
  for each statement execute function public.guard_activity();

-- ── A person's own: connecting, renaming, disconnecting, letting AIs in ─────────────────────────────────────────

-- Connects an AI app for the person asking (when they approve its sign-in), under the name they give it. The same app
-- connecting again while connected is the same connection, renamed. Returns the connection's id.
create function public.connect_ai(client_id text, name text, kind text default 'other') returns uuid
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  cid uuid;
begin
  perform public.not_ai();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  if coalesce(connect_ai.client_id, '') = '' then raise exception 'no client_id' using errcode = '22023'; end if;
  insert into public.connections as c (user_id, client_id, name, kind)
    values (auth.uid(), connect_ai.client_id, btrim(connect_ai.name), coalesce(connect_ai.kind, 'other'))
    on conflict (user_id, client_id) where revoked_at is null do update set name = excluded.name
    returning c.id into cid;
  return cid;
end $$;

-- Renames one of the person's own connections (a disconnected one too: the log shows it by this name).
create function public.rename_ai(id uuid, name text) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform public.not_ai();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  update public.connections c set name = btrim(rename_ai.name) where c.id = rename_ai.id and c.user_id = auth.uid();
  if not found then raise exception 'no such connection' using errcode = '42501'; end if;
end $$;

-- Cuts an AI off: its connection is marked revoked, so from now on it reads nothing and does nothing, even with a token
-- that hasn't run out yet, and the person's log says so. The row stays, so the log still names it. Disconnecting one
-- that already is changes nothing. Its row is locked first, so nothing it does can slip in between.
create function public.disconnect_ai(id uuid) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  conn public.connections;
begin
  perform public.not_ai();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  select * into conn from public.connections c where c.id = disconnect_ai.id and c.user_id = auth.uid() for update;
  if not found then raise exception 'no such connection' using errcode = '42501'; end if;
  if conn.revoked_at is not null then return; end if;
  update public.connections c set revoked_at = now() where c.id = conn.id;
  insert into public.activity (user_id, actor_user, action, summary, ref)
    values (conn.user_id, auth.uid(), 'disconnected', conn.name || ' was disconnected', jsonb_build_object('connection', conn.id));
end $$;

-- "AIs can work here", on or off, for a shared Space: only its owner, a person, turns it on or off. A personal Space
-- is always open to its owner's AIs, so it has nothing to turn on. A change is logged in the Space, where every member
-- sees it; asking for what it already is changes nothing.
create function public.set_ai_allowed(sid text, allowed boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  sp public.spaces;
begin
  perform public.not_ai();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  if allowed is null then raise exception 'allowed must be true or false' using errcode = '22004'; end if;
  select * into sp from public.spaces s where s.id = sid for update;
  if not found or sp.owner_id is distinct from auth.uid() then
    raise exception 'only the owner can let AIs work here' using errcode = '42501';
  end if;
  if sp.personal then raise exception 'only for a shared Space' using errcode = '42501'; end if;
  if sp.ai_allowed = allowed then return; end if;
  update public.spaces s set ai_allowed = allowed where s.id = sid;
  insert into public.activity (user_id, space_id, actor_user, action, summary, ref)
    values (auth.uid(), sid, auth.uid(), 'ai_allowed',
      case when allowed then 'AIs can work here' else 'AIs can no longer work here' end, jsonb_build_object('allowed', allowed));
end $$;

-- ── Who reads and writes the new tables ─────────────────────────────────────────────────────────────────────────

alter table public.connections enable row level security;
alter table public.activity enable row level security;
-- Supabase gives a new table to the API roles whole; start from nothing. They only read: functions write.
revoke all on public.connections, public.activity from anon, authenticated;
revoke all on sequence public.activity_id_seq from anon, authenticated;
grant select on public.connections, public.activity to authenticated;
-- A person sees their own connections; their AI sees them too, but only while it's connected itself.
create policy connections_own on public.connections for select to authenticated
  using (user_id = (select auth.uid()) and (not (select public.is_ai()) or (select public.ai_conn()) is not null));
create policy activity_read on public.activity for select to authenticated
  using ((space_id is not null and public.ai_can_see(space_id))
    or (space_id is null and user_id = (select auth.uid()) and not (select public.is_ai())));

-- ── AI tokens on the synced tables: read only what they may, write nothing ──────────────────────────────────────

-- Reading: a person as before; an AI only in a Space it may see, and never invites. Adding, changing and deleting:
-- never an AI. (A security definer function runs as the tables' owner, past these rules: that's how the functions an
-- AI works through write, each checking first.)
create policy spaces_ai_read on public.spaces as restrictive for select to authenticated
  using (not (select public.is_ai()) or public.ai_can_see(id));
create policy spaces_no_ai_insert on public.spaces as restrictive for insert to authenticated
  with check (not (select public.is_ai()));
create policy spaces_no_ai_update on public.spaces as restrictive for update to authenticated
  using (not (select public.is_ai())) with check (not (select public.is_ai()));
create policy spaces_no_ai_delete on public.spaces as restrictive for delete to authenticated
  using (not (select public.is_ai()));

create policy members_ai_read on public.members as restrictive for select to authenticated
  using (not (select public.is_ai()) or public.ai_can_see(space_id));
create policy members_no_ai_insert on public.members as restrictive for insert to authenticated
  with check (not (select public.is_ai()));
create policy members_no_ai_update on public.members as restrictive for update to authenticated
  using (not (select public.is_ai())) with check (not (select public.is_ai()));
create policy members_no_ai_delete on public.members as restrictive for delete to authenticated
  using (not (select public.is_ai()));

create policy invites_ai_read on public.invites as restrictive for select to authenticated
  using (not (select public.is_ai()));
create policy invites_no_ai_insert on public.invites as restrictive for insert to authenticated
  with check (not (select public.is_ai()));
create policy invites_no_ai_update on public.invites as restrictive for update to authenticated
  using (not (select public.is_ai())) with check (not (select public.is_ai()));
create policy invites_no_ai_delete on public.invites as restrictive for delete to authenticated
  using (not (select public.is_ai()));

create policy folders_ai_read on public.folders as restrictive for select to authenticated
  using (not (select public.is_ai()) or public.ai_can_see(space_id));
create policy folders_no_ai_insert on public.folders as restrictive for insert to authenticated
  with check (not (select public.is_ai()));
create policy folders_no_ai_update on public.folders as restrictive for update to authenticated
  using (not (select public.is_ai())) with check (not (select public.is_ai()));
create policy folders_no_ai_delete on public.folders as restrictive for delete to authenticated
  using (not (select public.is_ai()));

create policy blocks_ai_read on public.blocks as restrictive for select to authenticated
  using (not (select public.is_ai()) or public.ai_can_see(space_id));
create policy blocks_no_ai_insert on public.blocks as restrictive for insert to authenticated
  with check (not (select public.is_ai()));
create policy blocks_no_ai_update on public.blocks as restrictive for update to authenticated
  using (not (select public.is_ai())) with check (not (select public.is_ai()));
create policy blocks_no_ai_delete on public.blocks as restrictive for delete to authenticated
  using (not (select public.is_ai()));

create policy schedules_ai_read on public.schedules as restrictive for select to authenticated
  using (not (select public.is_ai()) or public.ai_can_see(space_id));
create policy schedules_no_ai_insert on public.schedules as restrictive for insert to authenticated
  with check (not (select public.is_ai()));
create policy schedules_no_ai_update on public.schedules as restrictive for update to authenticated
  using (not (select public.is_ai())) with check (not (select public.is_ai()));
create policy schedules_no_ai_delete on public.schedules as restrictive for delete to authenticated
  using (not (select public.is_ai()));

create policy occurrences_ai_read on public.occurrences as restrictive for select to authenticated
  using (not (select public.is_ai()) or public.ai_can_see(space_id));
create policy occurrences_no_ai_insert on public.occurrences as restrictive for insert to authenticated
  with check (not (select public.is_ai()));
create policy occurrences_no_ai_update on public.occurrences as restrictive for update to authenticated
  using (not (select public.is_ai())) with check (not (select public.is_ai()));
create policy occurrences_no_ai_delete on public.occurrences as restrictive for delete to authenticated
  using (not (select public.is_ai()));

create policy history_ai_read on public.history as restrictive for select to authenticated
  using (not (select public.is_ai()) or public.ai_can_see(space_id));
create policy history_no_ai_insert on public.history as restrictive for insert to authenticated
  with check (not (select public.is_ai()));
create policy history_no_ai_update on public.history as restrictive for update to authenticated
  using (not (select public.is_ai())) with check (not (select public.is_ai()));
create policy history_no_ai_delete on public.history as restrictive for delete to authenticated
  using (not (select public.is_ai()));

create policy placements_ai_read on public.placements as restrictive for select to authenticated
  using (not (select public.is_ai()) or public.ai_can_see(space_id));
create policy placements_no_ai_insert on public.placements as restrictive for insert to authenticated
  with check (not (select public.is_ai()));
create policy placements_no_ai_update on public.placements as restrictive for update to authenticated
  using (not (select public.is_ai())) with check (not (select public.is_ai()));
create policy placements_no_ai_delete on public.placements as restrictive for delete to authenticated
  using (not (select public.is_ai()));

-- ── Sharing and joining stay a person's ─────────────────────────────────────────────────────────────────────────

-- share_personal() as before (20261221000001_whole_followups.sql), plus: an AI can't share. It's security definer, so
-- the rules above don't reach it.
create or replace function public.share_personal(sid text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  sp public.spaces;
begin
  perform public.not_ai();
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

-- join_space() as before (20261221000001_whole_followups.sql), plus: an AI can't join, with any code. It's security
-- definer, so the rules above don't reach it.
create or replace function public.join_space(invite_code text, name text default '') returns text
language plpgsql security definer set search_path = '' as $$
declare
  inv public.invites;
  n integer;
  space_is_personal boolean;
begin
  perform public.not_ai();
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

-- ── Who may call what ───────────────────────────────────────────────────────────────────────────────────────────

revoke execute on function public.is_ai(), public.ai_conn(), public.ai_can_see(text), public.not_ai(), public.me_conn(),
  public.guard_activity(), public.connect_ai(text, text, text), public.rename_ai(uuid, text), public.disconnect_ai(uuid),
  public.set_ai_allowed(text, boolean) from public, anon, authenticated;
-- The rules above call these as the caller.
grant execute on function public.is_ai(), public.ai_conn(), public.ai_can_see(text) to authenticated;
-- A person's own (each refuses an AI).
grant execute on function public.connect_ai(text, text, text), public.rename_ai(uuid, text), public.disconnect_ai(uuid),
  public.set_ai_allowed(text, boolean) to authenticated;
