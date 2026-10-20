-- Budge 2 — shared Spaces (spec docs/superpowers/specs/2026-10-14-shared-spaces.md).
-- Budge 2's own Supabase project (`budge-2`), never Budge's. Only Spaces a person chooses to share live here; private
-- Spaces never leave the phone. Never edit a shipped migration — add the next one.
--
-- Founder's decisions (2026-10-19): owner + editors only; points can be assigned to a member; up to 10 members.
--
-- Shape: every synced row carries its space_id and is keyed (space_id, id), so one rule — "you're a member of that
-- Space" — guards every table, and nobody outside a Space can probe or take its ids. Children point at their parent
-- within the same Space (composite foreign keys). A row never changes Space. Members never hard-delete content: a
-- delete is a tombstone (deleted_at), so a phone that was offline still hears about it, and the history keeps it.
-- updated_at / updated_by / txid are set here, never trusted from the phone.
--
-- Sync: pull(since) returns every row whose writing transaction is in [since, horizon), and the new cursor
-- horizon = the oldest transaction still running. Every transaction below the horizon has finished, and every one
-- that finishes later is at or above it — so no edit is ever skipped, however commits overlap. (A plain counter
-- isn't safe: a slow commit can land below a cursor that's already moved past it.) No Realtime yet: Postgres
-- Changes sends deleted rows' keys to every listener, unfiltered. Phones pull on open, on return, after pushing,
-- and every so often; private Broadcast channels can come later.

-- ── Spaces and who's in them ────────────────────────────────────────────────────────────────────────────────────

-- The server makes a Space's id (so nobody can take or probe one); the phone remembers which of its Spaces it is.
create table public.spaces (
  id text primary key default encode(extensions.gen_random_bytes(12), 'hex'),
  name text not null check (length(name) <= 200),
  color text not null check (length(color) <= 40),
  symbol text check (length(symbol) <= 80),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  txid xid8 not null default pg_current_xact_id()
);
create index spaces_owner on public.spaces (owner_id);

create table public.members (
  space_id text not null references public.spaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'editor')),
  display_name text not null default '' check (length(display_name) <= 80),
  joined_at timestamptz not null default now(),
  txid xid8 not null default pg_current_xact_id(),
  -- When you joined: a pull sends a Space's whole content once, the first time after this.
  joined_txid xid8 not null default pg_current_xact_id(),
  primary key (space_id, user_id)
);
create index members_user on public.members (user_id);

-- An invite is a random code (made here, not by the phone), single-use, gone after 7 days.
create table public.invites (
  code text primary key default encode(extensions.gen_random_bytes(12), 'hex'),
  space_id text not null references public.spaces (id) on delete cascade,
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_by uuid references auth.users (id) on delete set null,
  used_at timestamptz
);
create index invites_space on public.invites (space_id);
create index invites_created_by on public.invites (created_by);
create index invites_used_by on public.invites (used_by);

-- ── What's in a Space (mirrors the phone's tables; pins and drafts stay personal, on the phone) ────────────────

create table public.folders (
  space_id text not null references public.spaces (id) on delete cascade,
  id text not null check (length(id) between 8 and 40),
  title text not null default '' check (length(title) <= 2000),
  color text, symbol text, gravity integer,
  created_at bigint not null, touched_at bigint not null, completed_at bigint,
  created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  txid xid8 not null default pg_current_xact_id(), deleted_at timestamptz,
  primary key (space_id, id)
);

create table public.blocks (
  space_id text not null,
  id text not null check (length(id) between 8 and 40),
  folder_id text not null,
  kind text not null check (kind in ('text', 'heading', 'check', 'schedule')),
  body text not null default '' check (length(body) <= 20000),
  checked integer not null default 0 check (checked in (0, 1)),
  position double precision not null,
  created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  txid xid8 not null default pg_current_xact_id(), deleted_at timestamptz,
  primary key (space_id, id),
  foreign key (space_id, folder_id) references public.folders (space_id, id) on delete cascade
);

create table public.schedules (
  space_id text not null,
  id text not null check (length(id) between 8 and 40),
  folder_id text not null,
  recur text not null check (recur in ('once', 'daily', 'weekly')),
  days text, date text, start_minute integer, duration_minutes integer, travel_minutes integer, travel_source text,
  assigned_to uuid,
  created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  txid xid8 not null default pg_current_xact_id(), deleted_at timestamptz,
  primary key (space_id, id),
  foreign key (space_id, folder_id) references public.folders (space_id, id) on delete cascade,
  foreign key (space_id, assigned_to) references public.members (space_id, user_id) on delete set null (assigned_to)
);

create table public.occurrences (
  space_id text not null,
  id text not null check (length(id) between 8 and 80),
  folder_id text not null,
  schedule_id text,
  date text not null, start_minute integer not null, duration_minutes integer not null,
  origin text not null, status text not null, completed_at text, recovery_choice text,
  assigned_to uuid,
  created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  txid xid8 not null default pg_current_xact_id(), deleted_at timestamptz,
  primary key (space_id, id),
  foreign key (space_id, folder_id) references public.folders (space_id, id) on delete cascade,
  foreign key (space_id, schedule_id) references public.schedules (space_id, id) on delete set null (schedule_id),
  foreign key (space_id, assigned_to) references public.members (space_id, user_id) on delete set null (assigned_to)
);

create index spaces_pull on public.spaces (txid);
create index members_pull on public.members (space_id, txid);
create index folders_pull on public.folders (space_id, txid);
create index blocks_pull on public.blocks (space_id, txid);
create index blocks_folder on public.blocks (space_id, folder_id);
create index schedules_pull on public.schedules (space_id, txid);
create index schedules_folder on public.schedules (space_id, folder_id);
create index schedules_assigned on public.schedules (space_id, assigned_to);
create index occurrences_pull on public.occurrences (space_id, txid);
create index occurrences_folder on public.occurrences (space_id, folder_id);
create index occurrences_schedule on public.occurrences (space_id, schedule_id);
create index occurrences_assigned on public.occurrences (space_id, assigned_to);

-- ── Triggers ────────────────────────────────────────────────────────────────────────────────────────────────────

-- Stamps every write: who, when, which transaction. created_by can't be forged or changed; a row never changes Space
-- or id (moving would vanish it from the old Space without a tombstone).
create function public.stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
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
create trigger stamp before insert or update on public.spaces for each row execute function public.stamp();
create trigger stamp before insert or update on public.folders for each row execute function public.stamp();
create trigger stamp before insert or update on public.blocks for each row execute function public.stamp();
create trigger stamp before insert or update on public.schedules for each row execute function public.stamp();
create trigger stamp before insert or update on public.occurrences for each row execute function public.stamp();

-- A member row's change (rename) is pulled like any other.
create function public.stamp_member() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.txid := pg_current_xact_id();
  return new;
end $$;
create trigger stamp before update on public.members for each row execute function public.stamp_member();

-- A Space's owner is whoever shared it, for good.
create function public.keep_owner() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.owner_id := auth.uid();
  else
    new.owner_id := old.owner_id;
  end if;
  return new;
end $$;
create trigger keep_owner before insert or update on public.spaces for each row execute function public.keep_owner();

-- Whoever shares a Space is its owner member.
create function public.add_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.members (space_id, user_id, role) values (new.id, new.owner_id, 'owner');
  return new;
end $$;
create trigger add_owner after insert on public.spaces for each row execute function public.add_owner();

-- ── History: the replaced side of someone else's edit is kept (spec: "the other is kept in the line's history") ─

create table public.history (
  id bigint generated always as identity primary key,
  space_id text not null references public.spaces (id) on delete cascade,
  tbl text not null, row_id text not null,
  old jsonb not null, replaced_by uuid, replaced_at timestamptz not null default now()
);
create index history_row on public.history (space_id, tbl, row_id);

create function public.keep_history() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Only when someone else's edit is replaced; your own edits in a row don't pile up history.
  if old.updated_by is distinct from auth.uid() then
    insert into public.history (space_id, tbl, row_id, old, replaced_by)
    values (old.space_id, tg_table_name, old.id, to_jsonb(old), auth.uid());
  end if;
  return new;
end $$;
create trigger keep_history after update on public.folders for each row execute function public.keep_history();
create trigger keep_history after update on public.blocks for each row execute function public.keep_history();
create trigger keep_history after update on public.schedules for each row execute function public.keep_history();
create trigger keep_history after update on public.occurrences for each row execute function public.keep_history();

-- ── Row-level security ──────────────────────────────────────────────────────────────────────────────────────────

-- security definer so the membership check doesn't itself go through members' row-level security (no recursion).
create function public.is_member(sid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.space_id = sid and m.user_id = (select auth.uid()));
$$;

create function public.is_owner(sid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.space_id = sid and m.user_id = (select auth.uid()) and m.role = 'owner');
$$;

alter table public.spaces enable row level security;
alter table public.members enable row level security;
alter table public.invites enable row level security;
alter table public.folders enable row level security;
alter table public.blocks enable row level security;
alter table public.schedules enable row level security;
alter table public.occurrences enable row level security;
alter table public.history enable row level security;

-- Start from nothing; grant back exactly what each role needs. (Supabase grants the API roles everything by default.)
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from anon, authenticated, public;
-- Later migrations' functions aren't callable by anyone until granted (PUBLIC's EXECUTE is a global default, so it's
-- revoked globally for this role; anon and authenticated per schema).
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon, authenticated;

-- Spaces: members see them and change name, colour and symbol; anyone signed in can share one (becoming owner);
-- only the owner stops sharing (deletes it, with everything in it).
grant select, delete on public.spaces to authenticated;
grant insert (name, color, symbol) on public.spaces to authenticated;
grant update (name, color, symbol) on public.spaces to authenticated;
create policy spaces_read on public.spaces for select to authenticated using (public.is_member(id));
create policy spaces_create on public.spaces for insert to authenticated with check (owner_id = (select auth.uid()));
create policy spaces_edit on public.spaces for update to authenticated using (public.is_member(id)) with check (public.is_member(id));
create policy spaces_delete on public.spaces for delete to authenticated using (public.is_owner(id));

-- Members: see who else is in your Spaces; set your own display name; leave; the owner removes others.
-- Joining goes only through join_space(); the owner row comes from add_owner.
grant select, delete on public.members to authenticated;
grant update (display_name) on public.members to authenticated;
create policy members_read on public.members for select to authenticated using (public.is_member(space_id));
create policy members_rename on public.members for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy members_leave on public.members for delete to authenticated
  using ((user_id = (select auth.uid()) and role <> 'owner') or (public.is_owner(space_id) and user_id <> (select auth.uid())));

-- Invites: the owner makes, sees and revokes them; redeeming goes through join_space().
grant select, delete on public.invites to authenticated;
grant insert (space_id) on public.invites to authenticated;
create policy invites_read on public.invites for select to authenticated using (public.is_owner(space_id));
create policy invites_create on public.invites for insert to authenticated
  with check (public.is_owner(space_id) and created_by = (select auth.uid()));
create policy invites_revoke on public.invites for delete to authenticated using (public.is_owner(space_id));

-- Content: members (owner and editors alike) read, add and change — and delete only by tombstone.
grant select, insert, update on public.folders, public.blocks, public.schedules, public.occurrences to authenticated;
create policy folders_member on public.folders for all to authenticated
  using (public.is_member(space_id)) with check (public.is_member(space_id));
create policy blocks_member on public.blocks for all to authenticated
  using (public.is_member(space_id)) with check (public.is_member(space_id));
create policy schedules_member on public.schedules for all to authenticated
  using (public.is_member(space_id)) with check (public.is_member(space_id));
create policy occurrences_member on public.occurrences for all to authenticated
  using (public.is_member(space_id)) with check (public.is_member(space_id));

grant select on public.history to authenticated;
create policy history_read on public.history for select to authenticated using (public.is_member(space_id));

-- ── Joining ─────────────────────────────────────────────────────────────────────────────────────────────────────

-- Redeems an invite: unused, unexpired, Space not full (10). Returns the space id. Locks the Space row so two people
-- redeeming at once can't make it 11.
create function public.join_space(invite_code text, name text default '') returns text
language plpgsql security definer set search_path = '' as $$
declare
  inv public.invites;
  n integer;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  select * into inv from public.invites where code = invite_code for update;
  if inv is null or inv.used_at is not null or inv.expires_at < now() then
    raise exception 'invite not valid' using errcode = 'P0001';
  end if;
  perform 1 from public.spaces where id = inv.space_id for update;
  if not found then raise exception 'invite not valid' using errcode = 'P0001'; end if;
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

-- ── Pulling ─────────────────────────────────────────────────────────────────────────────────────────────────────

-- Everything that changed in your Spaces since your cursor (a transaction id, as text; '0' the first time), and the
-- next cursor. Runs as you, so row-level security decides what's in it. `spaces` and `members` are always whole:
-- a Space you've left, or that stopped being shared, is simply absent — that's how a phone hears about it.
create function public.pull(since text) returns jsonb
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
      where r.space_id = any (mine) and r.txid < hi and (r.txid >= lo or r.space_id = any (fresh))), '[]')
  );
end $$;

grant execute on function public.join_space(text, text), public.pull(text) to authenticated;
grant execute on function public.is_member(text), public.is_owner(text) to authenticated;
