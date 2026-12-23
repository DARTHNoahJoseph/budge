-- The AI work layer (plan docs/superpowers/plans/2026-12-21-ai-work-layer.md; spec
-- docs/superpowers/specs/2026-12-19-budge-ai-station-design.md): the safety line, then holding tasks. Never edit a
-- shipped migration — add the next one.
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
--
-- Holding tasks. An AI claims a task before working on it, so others see who's on it; a claim runs out after 30
-- minutes unless renewed, and the task drops back to open. A task is handed on to another of the person's AIs or to the
-- person, with a message to the receiver's inbox; anyone can ping the person or one of their AIs. Every step is in the
-- log. A person's own session uses the same functions and acts as themself; a person's hold never runs out.
--
-- Adding freely. An AI logs a task and adds a note without asking. Each line says which AI wrote it, each addition is
-- in the log, and the person can undo it from there.
--
-- A copy that stays. The same idea can be live in two Spaces. When one copy goes, by anyone's doing, the others are
-- sent to phones again with it, so a phone that was showing the one that went never sends it over one that stayed. And
-- each copy says since when it's been live, so the phone can tell an idea that moved from another copy of it.
--
-- Edits ask. Changing, finishing or deleting something that exists is a suggestion: nothing changes until the person
-- approves it, and one about something that has changed meanwhile is out of date and changes nothing. Only what an AI
-- added itself, moments ago, and nobody has touched, may it fix at once.
--
-- What's next. An AI reads what to do next, finds ideas, and reads one in full; and it reads who else is here, and what
-- the person says each is good at, so it knows whom to hand a task to. The person reads what needs them. Whatever an AI
-- wrote comes back marked with its name.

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
  client_id text not null check (length(client_id) between 1 and 200),
  name text not null check (length(name) between 1 and 60),
  kind text not null default 'other' check (kind in ('claude', 'chatgpt', 'local', 'other')),
  -- What to give this AI, in the person's own words ("App development and code"). Not a score: nothing ranks AIs by it.
  good_at text check (length(good_at) between 1 and 500),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz
);
-- One live connection per app per person, so the app signing in again finds the same one.
create unique index connections_live on public.connections (user_id, client_id) where revoked_at is null;
create index connections_user on public.connections (user_id);

-- The live connection of the AI asking, or null: for a person's session, for an app the person disconnected, and for
-- one never connected. Also null for a token issued before the app was last disconnected. The same app connecting
-- again is a new connection under the same client_id, so without this a token the person meant to cut off would work
-- again the moment the app came back. A token says when it was issued (iat, in seconds since 1970); one that doesn't,
-- or says it in a way that can't be read, counts as old. It's compared with when the old connection was cut off, never
-- with when the new one was made, so a token issued after the disconnect (the app's new sign-in) always works.
-- security definer so it reads connections past their row-level security, which itself asks this. Never raises: the
-- rules below call it.
create function public.ai_conn() returns uuid
language sql stable security definer set search_path = '' as $$
  with token as (
    select auth.jwt() ->> 'client_id' as client,
      case when jsonb_typeof(auth.jwt() -> 'iat') = 'number' and (auth.jwt() ->> 'iat') ~ '^[0-9]{1,11}(\.[0-9]+)?$'
        then to_timestamp((auth.jwt() ->> 'iat')::double precision) end as issued)
  select c.id from public.connections c, token
  where token.client is not null and c.user_id = (select auth.uid()) and c.client_id = token.client
    and c.revoked_at is null
    and not exists (select 1 from public.connections r where r.user_id = c.user_id and r.client_id = c.client_id
      and r.revoked_at is not null and (token.issued is null or r.revoked_at > token.issued))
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
-- Every function an AI works through calls this first, so each takes its locks in the same order: its connection,
-- then the tasks it touches.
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
-- What an AI did lately, of any kind (ai_claim).
create index activity_conn on public.activity (actor_conn, at);
-- What an AI added lately (check_pace), and what was done on an idea (last_print).
create index activity_adds on public.activity (actor_conn, at)
  where action in ('log_task', 'add_note', 'ping', 'hand_off', 'edit_own', 'propose');
create index activity_idea on public.activity (space_id, folder_id, id);

-- Refuses every change to a row of the log, and emptying it, from anyone, the table's owner included. Only a cascade
-- from a foreign key gets through, as it must: deleting a Space or an account takes its log with it ("Delete
-- everything", turning whole-Budge sync off, stopping sharing), and deleting a connection leaves its rows naming none.
-- Postgres runs a cascade from inside the foreign key's own trigger, so this trigger is then nested in it
-- (pg_trigger_depth() 2 or more), where a direct update or delete reaches it at depth 1. Being nested isn't enough on
-- its own, since any trigger nests: a delete gets through only once the row's Space or its person is gone, and an
-- update only once the connection it names is gone, and then it may only clear that (all a cascade does here).
-- security definer so it sees every Space, person and connection, whoever's statement it's nested in.
create function public.guard_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'TRUNCATE' and pg_trigger_depth() > 1 then
    if tg_op = 'DELETE' then
      if (old.space_id is not null and not exists (select 1 from public.spaces s where s.id = old.space_id))
         or not exists (select 1 from auth.users u where u.id = old.user_id) then
        return old;
      end if;
    elsif old.actor_conn is not null and new.actor_conn is null
       and to_jsonb(new) - 'actor_conn' = to_jsonb(old) - 'actor_conn'
       and not exists (select 1 from public.connections c where c.id = old.actor_conn) then
      return new;
    end if;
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

-- What to give one of the person's own live connections, in their words, for their other AIs to read (ai_who_is_here).
-- Nothing, or only spaces, clears it. An AI can't say this of itself or another: it could pull work to itself, or push
-- it away.
create function public.set_good_at(conn uuid, words text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  w text := nullif(btrim(words, E' \t\r\n'), '');
begin
  perform public.not_ai();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  if length(w) > 500 then raise exception 'what it''s good at is up to 500 characters' using errcode = '22023'; end if;
  update public.connections c set good_at = w where c.id = conn and c.user_id = auth.uid() and c.revoked_at is null;
  if not found then raise exception 'no such connection' using errcode = 'P0002'; end if;
end $$;

-- Cuts an AI off: its connection is marked revoked, so from now on it reads nothing and does nothing, even with a token
-- that hasn't run out yet, and the person's log says so. Every task it held is left with nobody on it, and every
-- suggestion of its still waiting is withdrawn, so nothing waits on an AI that's gone, or because of it. The row stays,
-- so the log still names it. Disconnecting one that already is changes nothing.
-- Its row is locked first, so nothing it does can slip in between: the lock is the one each of its calls takes
-- (me_conn), so a call under way finishes first and one that starts meanwhile waits, then is refused. It's not the
-- strongest lock, which would also hold up every write that merely points at the connection (a log line naming it, a
-- ping to it) until the disconnect commits. It then frees tasks just as every call does (expire_claims: claims that
-- ran out, then the holds nobody can work on any more, its own now among them), so it locks them in the same order as
-- every call; freeing its holds alone, in another order, could leave it and a call waiting on each other.
create function public.disconnect_ai(id uuid) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  conn public.connections;
begin
  perform public.not_ai();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  select * into conn from public.connections c where c.id = disconnect_ai.id and c.user_id = auth.uid()
    for no key update;
  if not found then raise exception 'no such connection' using errcode = '42501'; end if;
  if conn.revoked_at is not null then return; end if;
  update public.connections c set revoked_at = now() where c.id = conn.id;
  perform public.expire_claims();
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

-- ── Holding tasks ───────────────────────────────────────────────────────────────────────────────────────────────

-- An idea's row is found by its id alone wherever it lives (its Space can change when it moves), so it needs an index.
create index folders_by_id on public.folders (id);

-- Who holds a task, and since when. One row per idea the AI layer has touched (a claim, a handoff, a logged task
-- makes one), in each Space it was worked on in: a row never moves with its idea. Holder is an actor: holder_user
-- with holder_conn is that person's AI, holder_user alone is the person, neither is nobody. A claim runs out at
-- claim_expires_at; a person's never does, and a handoff waits on its receiver with no end until they claim it.
-- expired_at says the last claim ran out (until it's claimed again). since is when it took its current state and
-- holder. Whether a task is done is its idea's to say (completed_at): phones finish ideas and bring them back knowing
-- nothing of this table, so a row here can lag behind until the next call that loads it (task_work, drop_holds). Read by
-- whoever may read its Space; only the functions below write it.
create table public.work (
  space_id text not null references public.spaces (id) on delete cascade,
  folder_id text not null,
  state text not null check (state in ('open', 'claimed', 'waiting', 'done')),
  holder_user uuid,
  holder_conn uuid references public.connections (id) on delete set null,
  claim_expires_at timestamptz,
  expired_at timestamptz,
  since timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (space_id, folder_id)
);
create index work_due on public.work (claim_expires_at) where state = 'claimed';
create index work_folder on public.work (folder_id);
create index work_conn on public.work (holder_conn);
-- What's held, for the sweep every call makes (drop_holds): it reads only these.
create index work_held on public.work (space_id, folder_id) where state in ('claimed', 'waiting');

-- Pings and handoffs, to the person (to_conn null) or to one of their AIs. Every item belongs to one person's inbox
-- system (user_id): the person reads all of it, each of their AIs only what's addressed to it, and nobody else any of
-- it. A message about an idea names it, and its Space. Only the functions below write here, and nothing deletes an
-- item but its account (or its Space) going.
create table public.inbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  to_conn uuid references public.connections (id) on delete cascade,
  from_user uuid,
  from_conn uuid references public.connections (id) on delete set null,
  space_id text references public.spaces (id) on delete cascade,
  folder_id text,
  message text not null check (length(message) between 1 and 2000),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  done_at timestamptz
);
create index inbox_user on public.inbox (user_id, created_at);
create index inbox_to on public.inbox (to_conn);
create index inbox_from on public.inbox (from_conn);
create index inbox_space on public.inbox (space_id);

-- How the log names an actor: an AI by the name its person gave it; a person by the name they go by in that Space,
-- else "Someone". (plpgsql keeps its plans, where sql would plan it again for every item of a list.) Internal.
create function public.actor_name(u uuid, c uuid, sid text) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  return coalesce(
    case when c is not null then (select x.name from public.connections x where x.id = c)
      else (select nullif(btrim(m.display_name), '') from public.members m where m.space_id = sid and m.user_id = u) end,
    'Someone');
end $$;

-- Writes one row of the log: whose log it is, its Space (null: the person's own) and idea, and who did it (an AI is
-- its person and its connection; both null is nobody, as when a claim runs out). The summary starts with the actor's
-- name, and is cut short if it's longer than the log keeps. A row whose person's account is gone goes in the Space
-- owner's log instead, so tidying up after them never fails. Internal.
create function public.log(whose uuid, sid text, fid text, by_user uuid, by_conn uuid, action text, what text,
  ref jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.activity (user_id, space_id, folder_id, actor_user, actor_conn, action, summary, ref)
  values (
    coalesce((select u.id from auth.users u where u.id = log.whose), (select s.owner_id from public.spaces s where s.id = log.sid)),
    log.sid, log.fid, log.by_user, log.by_conn, log.action,
    left(case when log.by_user is null and log.by_conn is null then log.what
      else public.actor_name(log.by_user, log.by_conn, log.sid) || ' ' || log.what end, 500),
    log.ref);
end $$;

-- The live row of idea folder_id that the caller may see (an AI only in a Space it may work in), in Space `space` if
-- it's given. An idea's id is its phone's to choose, so one id can be live in two Spaces the caller sees: a move half
-- pulled, or anyone in a shared Space bringing back its old row of an idea that has moved on. Then the caller must say
-- which: picking one for them would let someone else's edit choose where an AI acts and what it logs. And they must when
-- the only live one is in a shared Space while the person deleted one in a Space of their own: that id was theirs alone
-- until it moved, or was parted from the shared copy (then their own has a new id), and what's meant for the private
-- one would land where others read it. Internal: every function that works on a task asks this first.
create function public.task_row(folder_id text, space text default null) returns public.folders
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  f public.folders;
begin
  select * into strict f from public.folders r
    where r.id = task_row.folder_id and (task_row.space is null or r.space_id = task_row.space)
      and r.deleted_at is null and public.ai_can_see(r.space_id);
  if task_row.space is null and exists (select 1 from public.spaces s where s.id = f.space_id and not s.personal)
     and exists (select 1 from public.folders r join public.spaces s on s.id = r.space_id
       where r.id = f.id and r.deleted_at is not null and s.personal and s.owner_id = auth.uid()) then
    raise exception 'this idea may have moved: look it up again and name its Space' using errcode = '22023';
  end if;
  return f;
exception
  when no_data_found then raise exception 'no such idea' using errcode = 'P0002';
  when too_many_rows then raise exception 'this idea is in more than one Space, so say which' using errcode = '22023';
end $$;

-- Whether idea fid in Space sid is done: live there, and marked done. Internal.
create function public.idea_done(sid text, fid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.folders x where x.space_id = sid and x.id = fid and x.deleted_at is null and x.completed_at is not null)
$$;

-- The work row of idea f, locked for this call: the one it has in its Space, else a new one (open, nobody on it).
-- A work row never moves to another Space, even when its idea does. Everyone in a Space reads its work rows, so a row
-- carried out of someone's own Space would show the others who held the task there, since when and until when; and
-- anyone can give an idea of their own any id, so an idea elsewhere with this one's id proves nothing. The row left
-- behind is freed by drop_holds.
-- Its state is done when the idea is, and a row left done by an idea since brought back is open again. The idea is asked
-- once the row is locked, not taken from f: an approval this call waited for may have just marked it done. Internal.
create function public.task_work(f public.folders) returns public.work
language plpgsql security definer set search_path = '' as $$
declare
  w public.work;
begin
  select * into w from public.work x where x.space_id = f.space_id and x.folder_id = f.id for update;
  if not found then
    insert into public.work (space_id, folder_id, state) values (f.space_id, f.id, 'open') on conflict do nothing;
    select * into w from public.work x where x.space_id = f.space_id and x.folder_id = f.id for update;
  end if;
  if public.idea_done(w.space_id, w.folder_id) then
    w.state := 'done';
  elsif w.state = 'done' then
    update public.work x set state = 'open', since = now(), updated_at = now()
      where x.space_id = w.space_id and x.folder_id = w.folder_id returning * into w;
  end if;
  return w;
end $$;

-- Whether person u (through their AI c, if c is given) can still work in Space sid: they're in it, and an AI is still
-- connected and the Space is open to AIs (its person's own, or a shared one its owner lets them into). Unlike
-- ai_can_see, it asks about anyone, not the caller. Internal.
create function public.can_work(sid text, u uuid, c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.space_id = sid and m.user_id = u)
    and (c is null or exists (select 1 from public.connections x, public.spaces s
      where x.id = c and x.user_id = u and x.revoked_at is null and s.id = sid and (s.personal or s.ai_allowed)))
$$;

-- Frees every hold whose holder can't work in its Space any more: an AI that was disconnected, or whose Space was
-- closed to AIs (its owner turned them off, or it was shared again, which closes it); a person, or an AI's person,
-- who left the Space, was removed, or whose account is gone. And every hold on an idea that left its Space (moved to
-- another, or deleted): its row there is no longer live. Nothing else would ever free such a task: nobody else may
-- take what someone holds, and a handoff waits with no end. And every hold on an idea that's done. Each is left open
-- (or done, if its idea is) with nobody on it, logged in its Space (in its owner's log if the holder's account is
-- gone). Every call runs this (through expire_claims), so a hold outlives its holder's right to work there only until
-- the next call by anyone; it reads only what's held (work_held). Tasks are locked in key order, as expire_claims locks
-- them, so two calls never wait on each other in a circle. Waiting for a task's lock can take a while, and what was
-- true when the sweep looked may not be by then (the idea was brought back, say): so each is looked at again once it's
-- locked, and left alone if nothing is wrong with it any more.
-- Then, the same way, it ends every suggestion still waiting that has nothing left to wait for: withdrawn when its AI
-- can't work in its Space any more, so nothing from an AI that was shut out waits on a person; out of date when its idea
-- is no longer live there (a line or a time can be left as it was when its idea goes, and then nothing else ends what
-- was suggested about it). Internal.
create function public.drop_holds() returns void
language plpgsql security definer set search_path = '' as $$
declare
  w public.work;
  able boolean;
  here boolean; -- the idea is live there
  done boolean;
  p record;
begin
  for w in select * from public.work x
      where x.state in ('claimed', 'waiting') and (public.idea_done(x.space_id, x.folder_id)
        or not public.can_work(x.space_id, x.holder_user, x.holder_conn)
        or not exists (select 1 from public.folders d where d.space_id = x.space_id and d.id = x.folder_id and d.deleted_at is null))
      order by x.space_id, x.folder_id for update loop
    done := public.idea_done(w.space_id, w.folder_id);
    able := public.can_work(w.space_id, w.holder_user, w.holder_conn);
    here := exists (select 1 from public.folders d where d.space_id = w.space_id and d.id = w.folder_id and d.deleted_at is null);
    if able and here and not done then continue; end if;
    update public.work x set state = case when done then 'done' else 'open' end, holder_user = null, holder_conn = null,
      claim_expires_at = null, since = now(), updated_at = now()
      where x.space_id = w.space_id and x.folder_id = w.folder_id;
    perform public.log(w.holder_user, w.space_id, w.folder_id, null, null, 'dropped',
      public.actor_name(w.holder_user, w.holder_conn, w.space_id)
        || case when done then ' isn''t on this any more: it''s done'
          when able then ' can''t work here any more: the idea left this Space, so nobody is on this'
          else ' can''t work here any more, so nobody is on this' end,
      jsonb_build_object('user', w.holder_user, 'connection', w.holder_conn));
  end loop;
  for p in select * from public.proposals x where x.status = 'pending' and (not public.can_work(x.space_id, x.user_id, x.conn_id)
        or not exists (select 1 from public.folders d where d.space_id = x.space_id and d.id = x.folder_id and d.deleted_at is null))
      order by x.id for update loop
    able := public.can_work(p.space_id, p.user_id, p.conn_id);
    here := exists (select 1 from public.folders d where d.space_id = p.space_id and d.id = p.folder_id and d.deleted_at is null);
    if able and here then continue; end if;
    if able then
      perform public.end_proposal(p.id, 'stale',
        public.idea_name(public.target_row('folders', p.space_id, p.folder_id)->>'title') || ' was changed, so your suggestion is out of date');
    else
      perform public.end_proposal(p.id, 'withdrawn');
      perform public.log(p.user_id, p.space_id, p.folder_id, null, null, 'withdraw',
        public.actor_name(p.user_id, p.conn_id, p.space_id) || ' can''t work here any more, so its suggestion was withdrawn',
        jsonb_build_object('proposal_id', p.id, 'connection', p.conn_id));
    end if;
  end loop;
end $$;

-- Claims that ran out drop back to open, with nobody on them, each logged in its Space ("Claude's claim ran out").
-- Nothing runs on a timer: every function an AI works through calls this first, so a claim is gone by the time anyone
-- looks. Then frees every hold nobody can work on any more (drop_holds), and every one on an idea that's done, whose
-- claim is left to it even if it ran out: what's done isn't open. Tasks are locked in key order, so calls running at
-- once queue rather than deadlock. Internal.
create function public.expire_claims() returns void
language plpgsql security definer set search_path = '' as $$
declare
  w public.work;
begin
  for w in select * from public.work x where x.state = 'claimed' and x.claim_expires_at <= now()
      and not public.idea_done(x.space_id, x.folder_id) order by x.space_id, x.folder_id for update loop
    update public.work x set state = 'open', holder_user = null, holder_conn = null, claim_expires_at = null,
      expired_at = now(), since = now(), updated_at = now()
      where x.space_id = w.space_id and x.folder_id = w.folder_id;
    perform public.log(w.holder_user, w.space_id, w.folder_id, null, null, 'claim_ran_out',
      public.actor_name(w.holder_user, w.holder_conn, w.space_id) || '''s claim ran out',
      jsonb_build_object('connection', w.holder_conn));
  end loop;
  perform public.drop_holds();
end $$;

-- The functions an AI works through, and a person's own session too (then the actor is the person). Each one, in
-- order: notes who's asking (me_conn, which refuses an AI that's cut off, and takes its connection's lock first),
-- drops claims that ran out, finds the idea as the caller may see it, then locks its work row. None is stable (each
-- writes), and none deletes anything.

-- Claims idea folder_id (in Space `space`, which must be said when the idea is live in more than one) for the caller,
-- for 30 minutes (a person's claim has no end), and returns its work row. Claiming what you hold renews it, from now,
-- and isn't logged. Refused while anyone else holds it: a live claim, a person's, or a handoff waiting on someone else.
-- But a person may take over what one of their own AIs holds: the AIs work for them.
-- An AI with 1,000 rows in the log from the last hour is refused: claiming and letting go in a loop would fill the log
-- its Space reads. Only claiming is: refused to let go, it would keep the task from everyone else.
create function public.ai_claim(folder_id text, space text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  c uuid;
  f public.folders;
  w public.work;
  was public.work;
  mine boolean;
  over boolean;
begin
  c := public.me_conn();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform public.expire_claims();
  if c is not null and (select count(*) from (select 1 from public.activity a
      where a.actor_conn = c and a.at > now() - interval '1 hour' limit 1000) x) >= 1000 then
    raise exception 'that''s a lot at once: wait a little and try again' using errcode = 'P0001';
  end if;
  f := public.task_row(ai_claim.folder_id, ai_claim.space);
  w := public.task_work(f);
  if w.state = 'done' then raise exception 'this is done' using errcode = 'P0001'; end if;
  mine := coalesce(w.holder_user = auth.uid() and w.holder_conn is not distinct from c, false);
  over := coalesce(c is null and w.holder_conn is not null and w.holder_user = auth.uid(), false);
  if not mine and not over and (w.holder_user is not null or w.holder_conn is not null) then
    raise exception '% is on this', public.actor_name(w.holder_user, w.holder_conn, w.space_id) using errcode = 'P0001';
  end if;
  if mine and w.state = 'claimed' then
    update public.work x set claim_expires_at = case when c is null then null else now() + interval '30 minutes' end,
      updated_at = now()
      where x.space_id = w.space_id and x.folder_id = w.folder_id returning * into w;
    return to_jsonb(w);
  end if;
  was := w;
  update public.work x set state = 'claimed', holder_user = auth.uid(), holder_conn = c,
    claim_expires_at = case when c is null then null else now() + interval '30 minutes' end,
    expired_at = null, since = now(), updated_at = now()
    where x.space_id = w.space_id and x.folder_id = w.folder_id returning * into w;
  if over then
    perform public.log(auth.uid(), w.space_id, w.folder_id, auth.uid(), c, 'claim',
      'took this over from ' || public.actor_name(was.holder_user, was.holder_conn, w.space_id),
      jsonb_build_object('from_user', was.holder_user, 'from_conn', was.holder_conn));
  else
    perform public.log(auth.uid(), w.space_id, w.folder_id, auth.uid(), c, 'claim', 'claimed this');
  end if;
  return to_jsonb(w);
end $$;

-- Lets go of idea folder_id (in Space `space`, as ai_claim), and then it's open with nobody on it. Its holder can; so
-- can a person, of what one of their own AIs holds, and a Space's owner, of any hold in it, so nothing waits for good
-- on someone who isn't coming back to it. Each is logged. A note, if there is one, goes into the log line and becomes a
-- line on the idea, just as ai_add_note adds one (so it can be undone).
create function public.ai_release(folder_id text, note text default null, space text default null) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  c uuid;
  f public.folders;
  w public.work;
  n text := nullif(btrim(ai_release.note, E' \t\r\n'), '');
  mine boolean;
begin
  c := public.me_conn();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform public.expire_claims();
  if length(n) > 20000 then raise exception 'a note is 1 to 20,000 characters' using errcode = '22023'; end if;
  f := public.task_row(ai_release.folder_id, ai_release.space);
  w := public.task_work(f);
  if w.state = 'done' then raise exception 'this is done' using errcode = 'P0001'; end if;
  if w.holder_user is null and w.holder_conn is null then
    raise exception 'nobody is on this' using errcode = 'P0001';
  end if;
  mine := coalesce(w.holder_user = auth.uid() and w.holder_conn is not distinct from c, false);
  if not mine and not (c is null and (coalesce(w.holder_user = auth.uid() and w.holder_conn is not null, false)
      or exists (select 1 from public.spaces s where s.id = w.space_id and s.owner_id = auth.uid()))) then
    raise exception '% is on this', public.actor_name(w.holder_user, w.holder_conn, w.space_id) using errcode = 'P0001';
  end if;
  update public.work x set state = 'open', holder_user = null, holder_conn = null, claim_expires_at = null,
    since = now(), updated_at = now()
    where x.space_id = w.space_id and x.folder_id = w.folder_id;
  if mine then
    perform public.log(auth.uid(), w.space_id, w.folder_id, auth.uid(), c, 'release',
      case when n is null then 'let this go' else 'let this go: ' || n end);
  else
    perform public.log(auth.uid(), w.space_id, w.folder_id, auth.uid(), c, 'release',
      'took ' || public.actor_name(w.holder_user, w.holder_conn, w.space_id) || ' off this' || coalesce(': ' || n, ''),
      jsonb_build_object('from_user', w.holder_user, 'from_conn', w.holder_conn));
  end if;
  if n is not null then perform public.add_note_line(f, c, n); end if;
end $$;

-- Hands idea folder_id (in Space `space`, as ai_claim) to another of the person's live AIs (to_conn), or to the person
-- (null), with a message to their inbox. Only its holder hands it on, or anyone while nobody's on it. It then waits on
-- the receiver, with no end, until they claim it, so the receiver must be someone else, and able to work in its Space.
-- The log says who handed it to whom; the message stays in the inbox.
create function public.ai_hand_off(folder_id text, message text, to_conn uuid default null, space text default null)
  returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  c uuid;
  m text := btrim(ai_hand_off.message);
  f public.folders;
  w public.work;
  item uuid;
begin
  c := public.me_conn();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform public.expire_claims();
  if m is null or m = '' or length(m) > 2000 then
    raise exception 'a message is 1 to 2,000 characters' using errcode = '22023';
  end if;
  if ai_hand_off.to_conn is not null and not exists (select 1 from public.connections x
      where x.id = ai_hand_off.to_conn and x.user_id = auth.uid() and x.revoked_at is null) then
    raise exception 'no such connection' using errcode = '22023';
  end if;
  if ai_hand_off.to_conn is not distinct from c then
    raise exception 'you can''t hand this to yourself' using errcode = '22023';
  end if;
  perform public.check_pace(c, octet_length(m));
  f := public.task_row(ai_hand_off.folder_id, ai_hand_off.space);
  if not public.can_work(f.space_id, auth.uid(), ai_hand_off.to_conn) then
    raise exception 'that AI can''t work here' using errcode = '22023';
  end if;
  w := public.task_work(f);
  if w.state = 'done' then raise exception 'this is done' using errcode = 'P0001'; end if;
  if (w.holder_user is not null or w.holder_conn is not null)
     and not coalesce(w.holder_user = auth.uid() and w.holder_conn is not distinct from c, false) then
    raise exception '% is on this', public.actor_name(w.holder_user, w.holder_conn, w.space_id) using errcode = 'P0001';
  end if;
  update public.work x set state = 'waiting', holder_user = auth.uid(), holder_conn = ai_hand_off.to_conn,
    claim_expires_at = null, expired_at = null, since = now(), updated_at = now()
    where x.space_id = w.space_id and x.folder_id = w.folder_id;
  insert into public.inbox (user_id, to_conn, from_user, from_conn, space_id, folder_id, message)
    values (auth.uid(), ai_hand_off.to_conn, auth.uid(), c, w.space_id, w.folder_id, m)
    returning id into item;
  perform public.log(auth.uid(), w.space_id, w.folder_id, auth.uid(), c, 'hand_off',
    'handed this to ' || public.actor_name(auth.uid(), ai_hand_off.to_conn, w.space_id),
    jsonb_build_object('inbox_id', item, 'to_conn', ai_hand_off.to_conn, 'bytes', octet_length(m)));
end $$;

-- Pings the person (to_conn null) or another of their live AIs, maybe about an idea (in Space `space`, as ai_claim);
-- returns the inbox item's id. The log says who pinged whom (in the idea's Space, if it's about one); the message stays
-- in the inbox.
create function public.ai_ping(message text, to_conn uuid default null, folder_id text default null,
  space text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  c uuid;
  m text := btrim(ai_ping.message);
  f public.folders;
  item uuid;
begin
  c := public.me_conn();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform public.expire_claims();
  if m is null or m = '' or length(m) > 2000 then
    raise exception 'a message is 1 to 2,000 characters' using errcode = '22023';
  end if;
  if ai_ping.to_conn is not null and not exists (select 1 from public.connections x
      where x.id = ai_ping.to_conn and x.user_id = auth.uid() and x.revoked_at is null) then
    raise exception 'no such connection' using errcode = '22023';
  end if;
  perform public.check_pace(c, octet_length(m));
  if ai_ping.folder_id is not null then f := public.task_row(ai_ping.folder_id, ai_ping.space); end if;
  insert into public.inbox (user_id, to_conn, from_user, from_conn, space_id, folder_id, message)
    values (auth.uid(), ai_ping.to_conn, auth.uid(), c, f.space_id, f.id, m)
    returning id into item;
  perform public.log(auth.uid(), f.space_id, f.id, auth.uid(), c, 'ping',
    'pinged ' || public.actor_name(auth.uid(), ai_ping.to_conn, f.space_id),
    jsonb_build_object('inbox_id', item, 'bytes', octet_length(m)));
  return item;
end $$;

-- Marks an inbox item read, or done (and so read). Only one addressed to the caller: to an AI, only its own; to the
-- person, only theirs. Any other is "no such message", so nothing can be learned by asking.
create function public.ai_mark_read(id uuid) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  c uuid;
begin
  c := public.me_conn();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform public.expire_claims();
  update public.inbox n set read_at = coalesce(n.read_at, now())
    where n.id = ai_mark_read.id and n.user_id = auth.uid() and n.to_conn is not distinct from c;
  if not found then raise exception 'no such message' using errcode = 'P0002'; end if;
end $$;

create function public.ai_mark_done(id uuid) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  c uuid;
begin
  c := public.me_conn();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform public.expire_claims();
  update public.inbox n set read_at = coalesce(n.read_at, now()), done_at = coalesce(n.done_at, now())
    where n.id = ai_mark_done.id and n.user_id = auth.uid() and n.to_conn is not distinct from c;
  if not found then raise exception 'no such message' using errcode = 'P0002'; end if;
end $$;

-- ── A copy that stays ───────────────────────────────────────────────────────────────────────────────────────────

-- The same idea can be live in several Spaces at once, under one id: someone shares an idea, another person puts it in
-- a Space of their own too, the first deletes it, so the second has it to themself, and then the first has it back. A
-- phone holds one copy of an idea. When the copy it shows goes, and that's all it hears, it keeps the idea wherever else
-- the person has it, and sends what it shows there: over the words of the copy that stayed. So whenever a copy goes,
-- those that stay are sent to phones again, whole, with it. A phone that hears of both at once takes the one that
-- stays, as it does when an idea moves.

-- Sends again every live copy of these ideas, other than Space `gone`'s, in a Space that one of `who` is in: the idea,
-- and its live lines, times and check-ins, since a phone takes only what comes with the idea. Only their txid moves
-- (see stamp), so nothing anyone wrote changes, nor who changed it last: no history is kept, and what's suggested about
-- them still stands. Anyone else in those Spaces gets rows they already have, and nothing that says why.
-- It runs inside a person's own write, whatever phone or build it's from, and never stops it: a phone drops a write
-- that's refused for good (22, 23, 42), so if a copy can't be sent for such a reason, that's let go.
-- It does wait for a row someone else is writing, since a copy that isn't sent can be written over; and then sends the
-- row only if it's still live. Spaces are taken in order, and the rows of each as a phone's batch takes them. Two writes
-- can still wait on each other: Postgres then undoes one whole (40P01), and its phone keeps it all and sends it again.
-- A row this transaction has written or sent already is on its way, and is left alone (stamp would take sending it
-- twice for an edit). Internal.
create function public.send_copies(ideas text[], gone text, who uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  tx constant xid8 := pg_current_xact_id();
  sid text;
  ids text[];
begin
  for sid, ids in select d.space_id, array_agg(d.id) from public.folders d
      where d.id = any (ideas) and d.space_id <> gone and d.deleted_at is null
        and exists (select 1 from public.members m where m.space_id = d.space_id and m.user_id = any (who))
      group by d.space_id order by d.space_id loop
    begin
      update public.folders x set txid = tx where x.space_id = sid and x.id = any (ids) and x.deleted_at is null and x.txid <> tx;
      update public.schedules x set txid = tx where x.space_id = sid and x.folder_id = any (ids) and x.deleted_at is null and x.txid <> tx;
      update public.blocks x set txid = tx where x.space_id = sid and x.folder_id = any (ids) and x.deleted_at is null and x.txid <> tx;
      update public.occurrences x set txid = tx where x.space_id = sid and x.folder_id = any (ids) and x.deleted_at is null and x.txid <> tx;
    exception when data_exception or integrity_constraint_violation or syntax_error_or_access_rule_violation then
      null;
    end;
  end loop;
end $$;

-- Every way a copy can go, for whoever could see it:
--   - its idea's row is deleted, by anything that writes it: for everyone in its Space;
--   - someone is no longer in its Space (they left, or were removed, or it stopped being shared): for them;
--   - its Space is deleted, by its owner or with their account: for everyone in it. That's before the delete, since
--     what's in a Space goes with it, and then nothing says any more what was in it, or who.
-- security definer: whoever makes the write, the copies that stay can be in Spaces they aren't in.
create function public.keep_copies() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'folders' then
    perform public.send_copies(array[old.id], old.space_id,
      (select array_agg(m.user_id) from public.members m where m.space_id = old.space_id));
  elsif tg_table_name = 'members' then
    perform public.send_copies((select array_agg(d.id) from public.folders d where d.space_id = old.space_id and d.deleted_at is null),
      old.space_id, array[old.user_id]);
  else
    perform public.send_copies((select array_agg(d.id) from public.folders d where d.space_id = old.id and d.deleted_at is null),
      old.id, (select array_agg(m.user_id) from public.members m where m.space_id = old.id));
  end if;
  return old;
end $$;
create trigger keep_copies after update on public.folders for each row
  when (old.deleted_at is null and new.deleted_at is not null) execute function public.keep_copies();
create trigger keep_copies after delete on public.members for each row execute function public.keep_copies();
create trigger keep_copies before delete on public.spaces for each row execute function public.keep_copies();

-- Since when a copy has been live: when it was made, or last brought back. A move deletes an idea in one Space and makes
-- it live in the other in one write, so there the old copy's deleted_at is the new one's live_since; a copy that was
-- there all along, or came back by itself, has another. That's how a phone tells the two apart, and it matters: what it
-- hasn't sent yet follows a move, and never goes into someone's other copy. Phones pull it with the idea, and one that
-- doesn't know it yet ignores it. Null on a copy from before this: such a phone takes it for one that was there all
-- along. A deleted copy keeps its own.
alter table public.folders add column live_since timestamptz;

-- Keeps live_since true, whatever a write says. (Triggers run in name order, so it's settled before stamp() looks at
-- what changed.)
create function public.live_since() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.live_since := case when tg_op = 'INSERT' or (old.deleted_at is not null and new.deleted_at is null) then now()
    else old.live_since end;
  return new;
end $$;
create trigger live_since before insert or update on public.folders for each row execute function public.live_since();

-- pull(since) and pull_whole(since) as before (20261221000001_whole_followups.sql), but they send every row they can
-- see that changed since the last pull, not only those from before hi. hi is the oldest write still under way, by
-- anyone; it's the next cursor, so that a write that commits late is never skipped. But the Spaces you're in are
-- listed as they are now, so while any older write was under way a pull could say that a copy or a Space is gone and
-- leave out the copies sent with it, or list a Space you just joined without what's in it. Now what it says goes
-- together. Rows from after hi come again with the next pull, as they are by then, and a phone takes them again.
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
         coalesce(array_agg(m.space_id) filter (where m.joined_txid >= lo), '{}'),
         coalesce(array_agg(m.space_id) filter (where s.shared_txid >= lo), '{}')
    into mine, fresh, shared
    from public.members m join public.spaces s on s.id = m.space_id where m.user_id = me and not s.personal;
  -- A row is sent if it changed since lo, or its Space is one you joined since lo (then it's all sent), or it's live and
  -- its Space was shared in place since lo.
  return jsonb_build_object(
    'cursor', hi::text,
    'spaces', coalesce((select jsonb_agg(to_jsonb(s) - 'txid' - 'shared_txid') from public.spaces s where s.id = any (mine)), '[]'),
    'members', coalesce((select jsonb_agg(to_jsonb(m) - 'txid' - 'joined_txid') from public.members m where m.space_id = any (mine)), '[]'),
    'folders', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.folders r
      where r.space_id = any (mine) and (r.txid >= lo or r.space_id = any (fresh) or (r.space_id = any (shared) and r.deleted_at is null))), '[]'),
    'blocks', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.blocks r
      where r.space_id = any (mine) and (r.txid >= lo or r.space_id = any (fresh) or (r.space_id = any (shared) and r.deleted_at is null))), '[]'),
    'schedules', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.schedules r
      where r.space_id = any (mine) and (r.txid >= lo or r.space_id = any (fresh) or (r.space_id = any (shared) and r.deleted_at is null))), '[]'),
    'occurrences', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.occurrences r
      where r.space_id = any (mine) and (r.txid >= lo or r.space_id = any (fresh) or (r.space_id = any (shared) and r.deleted_at is null))), '[]')
  );
end $$;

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
         coalesce(array_agg(m.space_id) filter (where m.joined_txid >= lo), '{}'),
         coalesce(array_agg(m.space_id) filter (where s.shared_txid >= lo), '{}')
    into mine, fresh, shared
    from public.members m join public.spaces s on s.id = m.space_id where m.user_id = me;
  -- A row is sent if it changed since lo, or its Space is one you joined since lo (then it's all sent), or it's live and
  -- its Space was shared in place since lo.
  return jsonb_build_object(
    'cursor', hi::text,
    'spaces', coalesce((select jsonb_agg(to_jsonb(s) - 'txid' - 'shared_txid') from public.spaces s where s.id = any (mine)), '[]'),
    'members', coalesce((select jsonb_agg(to_jsonb(m) - 'txid' - 'joined_txid') from public.members m where m.space_id = any (mine)), '[]'),
    'folders', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.folders r
      where r.space_id = any (mine) and (r.txid >= lo or r.space_id = any (fresh) or (r.space_id = any (shared) and r.deleted_at is null))), '[]'),
    'blocks', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.blocks r
      where r.space_id = any (mine) and (r.txid >= lo or r.space_id = any (fresh) or (r.space_id = any (shared) and r.deleted_at is null))), '[]'),
    'schedules', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.schedules r
      where r.space_id = any (mine) and (r.txid >= lo or r.space_id = any (fresh) or (r.space_id = any (shared) and r.deleted_at is null))), '[]'),
    'occurrences', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.occurrences r
      where r.space_id = any (mine) and (r.txid >= lo or r.space_id = any (fresh) or (r.space_id = any (shared) and r.deleted_at is null))), '[]'),
    'placements', coalesce((select jsonb_agg(to_jsonb(r) - 'txid') from public.placements r
      where r.owner_id = me and r.space_id = any (mine) and (r.txid >= lo or r.space_id = any (fresh) or (r.space_id = any (shared) and r.deleted_at is null))), '[]')
  );
end $$;

-- ── Adding freely ───────────────────────────────────────────────────────────────────────────────────────────────

-- Which AI wrote a line (null: a person). Phones pull it with the line and ignore it until they know it, and never
-- send it, so an edit from a phone leaves it as it is.
alter table public.blocks add column author_conn uuid references public.connections (id) on delete set null;
create index blocks_author on public.blocks (author_conn) where author_conn is not null;

-- Keeps a line's author true: only the functions below set it. People may write every column of a line, so without
-- this anyone could pass their words off as an AI's, or take the label off an AI's. What a caller sends for it is
-- ignored rather than refused, so no write that worked before can fail; nothing else in the row is touched. A
-- function that runs as the tables' owner, and a connection's deletion clearing it, pass. Not security definer: it
-- must see who is really writing.
create function public.keep_author() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    new.author_conn := case when tg_op = 'UPDATE' then old.author_conn end;
  end if;
  return new;
end $$;
create trigger keep_author before insert or update on public.blocks for each row execute function public.keep_author();

-- An author being cleared is never an edit: it's the connection going with its person's account (or share_personal
-- blanking a deleted line, which keeps its stamp and no history anyway). So it gets no new stamp, which would say
-- nobody changed the line last and send it to every phone again, and no history of an edit nobody made. Every other
-- write is stamped and kept exactly as before (keep_author has already put back what a person sent for the author,
-- since triggers run in name order).
drop trigger stamp on public.blocks;
create trigger stamp before insert on public.blocks for each row execute function public.stamp();
create trigger stamp_update before update on public.blocks for each row
  when (old.author_conn is null or new.author_conn is not null) execute function public.stamp();
drop trigger keep_history on public.blocks;
create trigger keep_history after update on public.blocks for each row
  when (old.author_conn is null or new.author_conn is not null) execute function public.keep_history();

-- stamp() as before (20261219000001_whole_budge.sql), plus: a row can be sent to phones again as it is. An update by one
-- of our own functions that moves a row's txid and nothing else keeps who changed it last, and when: nobody did now, and
-- in a shared Space it would put one member's name on another's lines (send_copies does this for a copy that stays).
-- It's never a phone's write, whatever that sends: a phone may write every column of a row, txid too, but it writes as
-- itself, in push_batch as well, and only a function that runs as the tables' owner passes here. Not security definer:
-- it must see who is really writing.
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
    if current_user not in ('anon', 'authenticated') and new.txid is distinct from old.txid
       and to_jsonb(new) - 'txid' = to_jsonb(old) - 'txid' then
      new.txid := pg_current_xact_id();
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

-- keep_history() as before (20261221000001_whole_followups.sql), plus: a row whose Space is being deleted keeps none.
-- Deleting a Space (or its owner's account) also unassigns the times and check-ins in it as its members go, which is an
-- update of rows whose Space is already gone; history for it has nowhere to be, and trying stopped the deletion.
-- And a row only sent again keeps none: it's by the same person as before (new.updated_by is whoever is writing now,
-- unless stamp left it alone).
create or replace function public.keep_history() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('budge.sharing_personal', true) is not distinct from old.space_id
     or current_setting('budge.blanking', true) is not distinct from old.space_id then
    return new;
  end if;
  -- Only when someone else's edit is replaced; your own edits in a row don't pile up history.
  if old.updated_by is distinct from new.updated_by and exists (select 1 from public.spaces s where s.id = old.space_id) then
    insert into public.history (space_id, tbl, row_id, old, replaced_by)
    values (old.space_id, tg_table_name, old.id, to_jsonb(old), auth.uid());
  end if;
  return new;
end $$;

-- Refuses AI c, about to write `bytes` of text, when it has done 300 things in the last hour (tasks, notes, pings,
-- handoffs, suggestions, fixes to its own), or when this would make more than 1,000,000 bytes of text in that hour. An
-- AI has its own token and can call these functions as fast as it likes, and what it adds is sent to every phone in the
-- Space, so only the database can hold it back. What each call wrote is in its log row, in ref->'bytes' (of a change or a
-- time, all of it as sent, since a number can be any length); a row that says none counts for none. A person (c null) has
-- no limit. One AI's calls run one after another (me_conn holds its connection until each ends), so calls made at once
-- can't slip past it together. Internal.
create function public.check_pace(c uuid, bytes bigint) returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  done bigint;
  written bigint;
begin
  if c is null then return; end if;
  select count(*), coalesce(sum((a.ref->>'bytes')::bigint), 0) into done, written from public.activity a
    where a.actor_conn = c and a.action in ('log_task', 'add_note', 'ping', 'hand_off', 'edit_own', 'propose')
      and a.at > now() - interval '1 hour';
  if done >= 300 or written + bytes > 1000000 then
    raise exception 'that''s a lot at once: wait a little and try again' using errcode = 'P0001';
  end if;
end $$;

-- A row's fingerprint, by what it says: the row without when it was opened (touched_at, which a phone changes just by
-- opening an idea), since when it's been live, and its stamp. Nulls are left out, so a column added later changes none
-- that doesn't use it. But a column added later as not null, with a default, puts a value in every row, and so would
-- change every fingerprint there is: such a column must be left out here, with the others below. Whatever an AI writes,
-- its log row records, in ref->'prints', as {"<table>:<id>": fingerprint} (a placement goes by its idea's id); while a
-- row's fingerprint is still that one, nobody has changed it. Internal.
create function public.row_print(r jsonb) returns text
language sql immutable set search_path = '' as $$
  select md5(jsonb_strip_nulls(r - array['touched_at', 'live_since', 'created_by', 'updated_by', 'updated_at', 'txid'])::text)
$$;

-- The latest fingerprint AI c recorded for a row (key "<table>:<id>") of idea fid in Space sid; null if it never wrote
-- that row. Internal.
create function public.last_print(c uuid, sid text, fid text, key text) returns text
language sql stable security definer set search_path = '' as $$
  select a.ref->'prints'->>last_print.key from public.activity a
    where a.space_id = sid and a.folder_id = fid and a.actor_conn = c and a.ref->'prints' ? last_print.key
    order by a.id desc limit 1
$$;

-- The fingerprints, as above, of idea fid in Space sid and of every live line, time and check-in on it; or, given a line
-- of it (bid), of just that line's own times. It's what goes, besides itself, when a phone deletes the idea or the line.
-- Internal.
create function public.live_prints(sid text, fid text, bid text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.k, public.row_print(x.r)), '{}') from (
    select 'folders:' || r.id, to_jsonb(r) from public.folders r
      where bid is null and r.space_id = sid and r.id = fid and r.deleted_at is null
    union all select 'blocks:' || r.id, to_jsonb(r) from public.blocks r
      where bid is null and r.space_id = sid and r.folder_id = fid and r.deleted_at is null
    union all select 'schedules:' || r.id, to_jsonb(r) from public.schedules r
      where (bid is null or r.block_id = bid) and r.space_id = sid and r.folder_id = fid and r.deleted_at is null
    union all select 'occurrences:' || r.id, to_jsonb(r) from public.occurrences r
      where bid is null and r.space_id = sid and r.folder_id = fid and r.deleted_at is null) x (k, r)
$$;

-- Adds a note to idea f, written by c (null: the person), and logs it; returns the line's id. The row is the one a
-- phone writes for a note dated now: first after the pinned notes when the person keeps their own order, and last by
-- position otherwise, where notes show newest first anyway. The idea is touched first, as a phone does; that also
-- locks it, so two notes at once don't take the same place. Internal: the callers check who's asking and the text.
create function public.add_note_line(f public.folders, c uuid, body text) returns text
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  t bigint := floor(extract(epoch from now()) * 1000)::bigint;
  custom integer;
  first public.blocks; -- the note it goes before, in the person's own order
  before double precision;
  place double precision;
  b public.blocks;
begin
  perform public.check_pace(c, octet_length(add_note_line.body));
  update public.folders r set touched_at = t where r.space_id = f.space_id and r.id = f.id and r.deleted_at is null
    returning r.notes_custom into custom;
  if not found then raise exception 'no such idea' using errcode = 'P0002'; end if;
  if custom = 1 then
    select * into first from public.blocks b where b.space_id = f.space_id and b.folder_id = f.id and b.deleted_at is null
      and b.pinned = 0 order by b.position, b.id limit 1;
  end if;
  select b.position into before from public.blocks b where b.space_id = f.space_id and b.folder_id = f.id
    and b.deleted_at is null and (first.id is null or (b.position, b.id) < (first.position, first.id))
    order by b.position desc, b.id desc limit 1;
  place := case when first.id is null then coalesce(before, 0) + 1024
    when before is null then first.position - 1024
    else (before + first.position) / 2 end;
  insert into public.blocks (space_id, id, folder_id, kind, body, checked, position, created_at, edited_at, pinned, author_conn)
    values (f.space_id, encode(extensions.gen_random_bytes(12), 'hex'), f.id, 'text', add_note_line.body, 0, place, t, null, 0, c)
    returning * into b;
  perform public.log(auth.uid(), f.space_id, f.id, auth.uid(), c, 'add_note', 'added a note',
    jsonb_build_object('block_id', b.id, 'space_id', f.space_id, 'txid', b.txid::text, 'bytes', octet_length(b.body),
      'prints', jsonb_build_object('blocks:' || b.id, public.row_print(to_jsonb(b)))));
  return b.id;
end $$;

-- Adds a note to idea folder_id (in Space `space`, as ai_claim), labelled with the AI that wrote it, and returns
-- {block_id}. Anyone who can see the idea can, whoever is on it: a note takes nothing from anybody.
create function public.ai_add_note(folder_id text, body text, space text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  c uuid;
  n text := btrim(ai_add_note.body, E' \t\r\n');
  f public.folders;
begin
  c := public.me_conn();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform public.expire_claims();
  if n is null or length(n) not between 1 and 20000 then
    raise exception 'a note is 1 to 20,000 characters' using errcode = '22023';
  end if;
  f := public.task_row(ai_add_note.folder_id, ai_add_note.space);
  return jsonb_build_object('block_id', public.add_note_line(f, c, n));
end $$;

-- Checks a time as an AI gives it, {recur: "once", date} or {recur: "weekly", days: [0 to 6, Sunday first]}, with
-- start_minute and duration_minutes if it has them (null is the same as not there), and returns it as its row keeps it:
-- those five columns, days as "1,5". A time a phone would never write is refused here (22023), since the table would
-- take it and a phone could then not show it. Internal.
create function public.check_time(given jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  s jsonb := jsonb_strip_nulls(check_time.given);
  days text := '';
  date text;
begin
  if (case when jsonb_typeof(s) = 'object' then s - array['recur', 'date', 'days', 'start_minute', 'duration_minutes'] <> '{}' else true end) then
    raise exception 'a time is {recur, date, days, start_minute, duration_minutes}' using errcode = '22023';
  end if;
  if s->'recur' = '"once"' then
    begin
      if jsonb_typeof(s->'date') = 'string' and s->>'date' ~ '^\d{4}-\d{2}-\d{2}$' and coalesce(s->'days', '[]') = '[]' then
        date := (s->>'date')::date::text;
      end if;
    exception when datetime_field_overflow or invalid_datetime_format then
      null; -- not a day there is: refused below
    end;
    if date is null then
      raise exception 'a one-time time has a date (YYYY-MM-DD), and no days' using errcode = '22023';
    end if;
  elsif s->'recur' = '"weekly"' then
    -- Asked in steps: a value that isn't an array has no elements to look at. At most 7: what's sent is kept as sent in a
    -- suggestion, so the same day over and over would be stored over and over.
    if jsonb_typeof(s->'days') = 'array' and not s ? 'date' then
      if jsonb_array_length(s->'days') <= 7 and not exists (select 1 from jsonb_array_elements(s->'days') d (v)
          where jsonb_typeof(d.v) <> 'number' or d.v::text !~ '^[0-6]$') then
        select coalesce(string_agg(x.v, ',' order by x.v), '') into days
          from (select distinct d.v from jsonb_array_elements_text(s->'days') d (v)) x;
      end if;
    end if;
    if days = '' then
      raise exception 'a weekly time has days (0 to 6, Sunday first), and no date' using errcode = '22023';
    end if;
  else
    raise exception 'a time repeats once or weekly' using errcode = '22023';
  end if;
  -- Each number is checked as text before it's read as one, in a case: "and" doesn't promise which side runs first.
  -- (In brackets, or plpgsql would take the case's THEN for the if's own.)
  if s ? 'start_minute' and not (case when s->>'start_minute' ~ '^\d{1,4}$' and jsonb_typeof(s->'start_minute') = 'number'
      then (s->>'start_minute')::integer <= 1439 else false end) then
    raise exception 'start_minute is 0 to 1439' using errcode = '22023';
  end if;
  if s ? 'duration_minutes' and not (case when s ? 'start_minute' and s->>'duration_minutes' ~ '^\d{1,4}$'
      and jsonb_typeof(s->'duration_minutes') = 'number'
      then (s->>'duration_minutes')::integer between 1 and 1440 else false end) then
    raise exception 'duration_minutes is 1 to 1440, with a start_minute' using errcode = '22023';
  end if;
  return jsonb_build_object('recur', s->'recur', 'days', days, 'date', date, 'start_minute', s->'start_minute',
    'duration_minutes', s->'duration_minutes');
end $$;

-- Logs a task: a new idea in Space `space` (null: the person's unsorted Space, for ideas in no Space), with a line to
-- tick off for each point, then the note, and maybe a time: {recur: "once", date} or {recur: "weekly", days}, with
-- start_minute and duration_minutes if it has them (check_time). Every row is the one a phone writes for a new idea, so
-- phones take it like any other; only the lines say which AI wrote them. A task holds at most 200 points and 100,000
-- characters: it's sent whole to every phone in the Space, and enough huge ones would stop them all pulling. Returns
-- {folder_id, space_id}.
create function public.ai_log_task(title text, space text default null, points text[] default '{}', note text default null,
  schedule jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  c uuid;
  t bigint := floor(extract(epoch from now()) * 1000)::bigint;
  ttl text := coalesce(btrim(ai_log_task.title, E' \t\r\n'), '');
  n text := nullif(btrim(ai_log_task.note, E' \t\r\n'), '');
  pts text[];
  s jsonb := nullif(jsonb_strip_nulls(ai_log_task.schedule), 'null');
  tm jsonb;
  bytes bigint;
  sid text;
  loose boolean;
  f public.folders;
  ids text[];
  sched text;
  prints jsonb;
begin
  c := public.me_conn();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform public.expire_claims();
  select coalesce(array_agg(btrim(p.v, E' \t\r\n') order by p.i), '{}') into pts
    from unnest(ai_log_task.points) with ordinality p (v, i) where btrim(p.v, E' \t\r\n') <> '';
  if length(ttl) > 2000 then raise exception 'a title is up to 2,000 characters' using errcode = '22023'; end if;
  if ttl = '' and pts = '{}' and n is null and s is null then
    raise exception 'a task needs a title, a line or a time' using errcode = '22023';
  end if;
  if length(n) > 20000 or exists (select 1 from unnest(pts) p (v) where length(p.v) > 20000) then
    raise exception 'a line is up to 20,000 characters' using errcode = '22023';
  end if;
  if cardinality(pts) > 200 then raise exception 'a task has up to 200 points' using errcode = '22023'; end if;
  if length(ttl) + coalesce(length(n), 0) + (select coalesce(sum(length(p.v)), 0) from unnest(pts) p (v)) > 100000 then
    raise exception 'a task is up to 100,000 characters in all' using errcode = '22023';
  end if;
  if s is not null then tm := public.check_time(s); end if;
  if ai_log_task.space is null then
    select x.id into sid from public.spaces x where x.owner_id = auth.uid() and x.unsorted;
    if not found then raise exception 'keep a copy on Budge''s server is off' using errcode = 'P0001'; end if;
  else
    sid := ai_log_task.space;
  end if;
  if not public.ai_can_see(sid) then raise exception 'you can''t work in that Space' using errcode = '42501'; end if;
  select x.unsorted into loose from public.spaces x where x.id = sid;
  bytes := octet_length(ttl) + coalesce(octet_length(n), 0) + (select coalesce(sum(octet_length(p.v)), 0) from unnest(pts) p (v))
    + coalesce(octet_length(ai_log_task.schedule::text), 0);
  perform public.check_pace(c, bytes);

  insert into public.folders (space_id, id, title, color, symbol, gravity, created_at, touched_at, completed_at, kind, notes_custom)
    values (sid, encode(extensions.gen_random_bytes(12), 'hex'), ttl, null, null, null, t, t, null, null, 0)
    returning * into f;
  with x as (
    insert into public.blocks (space_id, id, folder_id, kind, body, checked, position, created_at, edited_at, pinned, author_conn)
      select sid, encode(extensions.gen_random_bytes(12), 'hex'), f.id,
        case when l.i > cardinality(pts) then 'text' else 'check' end, l.v, 0, l.i * 1024, t, null, 0, c
      from unnest(case when n is null then pts else pts || n end) with ordinality l (v, i)
      returning id, position)
  select coalesce(array_agg(x.id order by x.position), '{}') into ids from x;
  if s is not null then
    insert into public.schedules (space_id, id, folder_id, recur, days, date, start_minute, duration_minutes, travel_minutes,
        travel_source, assigned_to, block_id)
      values (sid, encode(extensions.gen_random_bytes(12), 'hex'), f.id, tm->>'recur', tm->>'days', tm->>'date',
        (tm->>'start_minute')::integer, (tm->>'duration_minutes')::integer, null, null, null, null)
      returning id into sched;
  end if;
  -- A phone keeps an idea in no Space without a placement, and one in a Space with its person's own.
  if not loose then insert into public.placements (owner_id, space_id, folder_id) values (auth.uid(), sid, f.id); end if;
  perform public.task_work(f);
  prints := public.live_prints(sid, f.id) || (select coalesce(jsonb_object_agg('placements:' || r.folder_id, public.row_print(to_jsonb(r))), '{}')
    from public.placements r where r.owner_id = auth.uid() and r.space_id = sid and r.folder_id = f.id);
  perform public.log(auth.uid(), sid, f.id, auth.uid(), c, 'log_task', 'logged this',
    jsonb_build_object('folder_id', f.id, 'space_id', sid, 'block_ids', to_jsonb(ids), 'schedule_id', sched, 'txid', f.txid::text,
      'bytes', bytes, 'title', md5(ttl), 'prints', prints));
  return jsonb_build_object('folder_id', f.id, 'space_id', sid);
end $$;

-- An addition is undone once: calls racing to undo it wait on its log row, and this holds whatever they do.
create unique index activity_undo_once on public.activity (((ref->>'activity_id')::bigint)) where action = 'undo';

-- Undoes what one of the person's own AIs added freely, by its row in the person's log: a logged task (the idea, the
-- lines and time it came with, and the person's placement), a note, or a ping (done in the inbox). Only a person, and
-- what an AI that has since been disconnected added can still be undone. Anything else an AI does has its own way back
-- (letting go, handing back).
-- It never takes back anything of a person's, or of another AI's: every row must be live and as the AI left it (by
-- fingerprint, so opening the idea is no change), and a task must have nothing else on it. That AI's own later notes on
-- a task go with it. Otherwise it's refused and nothing is logged, so it can be tried again; a task filed elsewhere is
-- never said to be undone when it isn't. What goes is deleted as a phone deletes (a tombstone), so phones hear of it,
-- and a task is left with nobody on it. Undoing what's undone, on its own or with its task, does nothing.
-- The idea is locked first, then what's in it, deleted rows too (one could be coming back); adding to an idea needs its
-- row, so a new line waits as well. Only then is anything checked. A phone's batch takes placements before ideas, the
-- other way round, so the two can wait on each other: Postgres then rolls one of them back whole (40P01), and whoever
-- called it tries again.
create function public.undo_ai(activity_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  a public.activity;
  sid text;
  fid text;
  lines text[]; -- what goes: every line recorded, and the AI's later notes
  notes jsonb; -- the log rows of those later notes
  changed constant text := 'this has changed since, so delete it on the idea instead';
  gone constant text := 'this has moved or is already gone';
begin
  perform public.not_ai();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform public.expire_claims();
  select * into a from public.activity x where x.id = undo_ai.activity_id and x.user_id = auth.uid()
    and (x.space_id is null or public.ai_can_see(x.space_id)) for update;
  if not found then raise exception 'nothing to undo' using errcode = 'P0002'; end if;
  if a.actor_conn is null or a.action not in ('log_task', 'add_note', 'ping') then
    raise exception 'can''t be undone here' using errcode = '22023';
  end if;
  sid := a.space_id;
  fid := a.folder_id;
  if a.action <> 'ping' then
    perform 1 from public.work x where x.space_id = sid and x.folder_id = fid for update;
    perform 1 from public.folders x where x.space_id = sid and x.id = fid for update;
    perform 1 from public.placements x where x.owner_id = auth.uid() and x.folder_id = fid order by x.space_id for update;
    perform 1 from public.schedules x where x.space_id = sid and x.folder_id = fid order by x.id for update;
    perform 1 from public.blocks x where x.space_id = sid and (x.folder_id = fid
        or x.id in (select jsonb_array_elements_text(a.ref->'block_ids')) or x.id = a.ref->>'block_id') order by x.id for update;
    perform 1 from public.occurrences x where x.space_id = sid and x.folder_id = fid order by x.id for update;
  end if;
  if exists (select 1 from public.activity x where x.action = 'undo' and x.user_id = auth.uid()
      and ((x.ref->>'activity_id')::bigint = a.id
        or (x.space_id = sid and x.folder_id = fid and x.ref->'also' @> to_jsonb(a.id)))) then
    return;
  end if;

  if a.action <> 'ping' then
    -- Moving to another Space is a new row there and this one deleted, not always in one go: either says it moved.
    if not exists (select 1 from public.folders x where x.space_id = sid and x.id = fid and x.deleted_at is null)
       or exists (select 1 from public.folders x where x.id = fid and x.space_id <> sid and x.deleted_at is null
         and public.ai_can_see(x.space_id)) then
      raise exception '%', gone using errcode = 'P0001';
    end if;
  end if;

  if a.action = 'log_task' then
    -- A placement she took away is a tombstone: she filed the idea elsewhere. One that isn't there at all says nothing
    -- (turning whole-Budge sync off removes them all, while the idea stays live in a shared Space).
    if exists (select 1 from jsonb_array_elements_text(a.ref->'block_ids') l (id) where not exists (
          select 1 from public.blocks x where x.space_id = sid and x.id = l.id and x.deleted_at is null))
       or (a.ref->>'schedule_id' is not null and not exists (select 1 from public.schedules x
          where x.space_id = sid and x.id = a.ref->>'schedule_id' and x.deleted_at is null))
       or (a.ref->'prints' ? ('placements:' || fid) and exists (select 1 from public.placements x
          where x.owner_id = auth.uid() and x.space_id = sid and x.folder_id = fid and x.deleted_at is not null)) then
      raise exception '%', gone using errcode = 'P0001';
    end if;
    -- Every live row of the idea must be one this AI wrote, as it last left it. A row it never wrote has no fingerprint
    -- of its, so it's distinct too. Placements are the person's own: whether someone else in a shared Space also keeps
    -- the idea elsewhere is theirs, isn't told, and isn't lost.
    if exists (select 1 from (
        select 'folders:' || x.id, to_jsonb(x) from public.folders x where x.space_id = sid and x.id = fid
        union all select 'blocks:' || x.id, to_jsonb(x) from public.blocks x where x.space_id = sid and x.deleted_at is null
          and (x.folder_id = fid or x.id in (select jsonb_array_elements_text(a.ref->'block_ids')))
        union all select 'schedules:' || x.id, to_jsonb(x) from public.schedules x where x.space_id = sid and x.deleted_at is null
          and (x.folder_id = fid or x.id = a.ref->>'schedule_id')
        union all select 'placements:' || x.folder_id, to_jsonb(x) from public.placements x
          where x.owner_id = auth.uid() and x.folder_id = fid and x.deleted_at is null) l (k, r)
        where public.last_print(a.actor_conn, sid, fid, l.k) is distinct from public.row_print(l.r))
       or exists (select 1 from public.occurrences x where x.space_id = sid and x.folder_id = fid and x.deleted_at is null) then
      raise exception '%', changed using errcode = 'P0001';
    end if;
    select coalesce(array_agg(x.id), '{}') into lines from public.blocks x
      where x.space_id = sid and x.folder_id = fid and x.deleted_at is null;
    select jsonb_agg(x.id order by x.id) into notes from public.activity x where x.space_id = sid and x.folder_id = fid
      and x.actor_conn = a.actor_conn and x.action = 'add_note' and x.ref->>'block_id' = any (lines);
    update public.work x set state = 'open', holder_user = null, holder_conn = null, claim_expires_at = null,
      since = now(), updated_at = now()
      where x.space_id = sid and x.folder_id = fid and (x.state <> 'open' or x.holder_user is not null);
    update public.folders x set deleted_at = now() where x.space_id = sid and x.id = fid;
    update public.placements x set deleted_at = now()
      where x.owner_id = auth.uid() and x.space_id = sid and x.folder_id = fid and x.deleted_at is null;
    update public.schedules x set deleted_at = now() where x.space_id = sid and x.folder_id = fid and x.deleted_at is null;
    update public.blocks x set deleted_at = now() where x.space_id = sid and x.id = any (lines);
  elsif a.action = 'add_note' then
    if not exists (select 1 from public.blocks x where x.space_id = sid and x.id = a.ref->>'block_id' and x.deleted_at is null) then
      raise exception '%', gone using errcode = 'P0001';
    end if;
    if exists (select 1 from public.blocks x where x.space_id = sid and x.id = a.ref->>'block_id'
          and public.last_print(a.actor_conn, sid, fid, 'blocks:' || x.id) is distinct from public.row_print(to_jsonb(x)))
       or exists (select 1 from public.schedules x where x.space_id = sid and x.folder_id = fid
          and x.block_id = a.ref->>'block_id' and x.deleted_at is null) then
      raise exception '%', changed using errcode = 'P0001';
    end if;
    update public.blocks x set deleted_at = now() where x.space_id = sid and x.id = a.ref->>'block_id';
  else
    update public.inbox x set read_at = coalesce(x.read_at, now()), done_at = coalesce(x.done_at, now())
      where x.id = (a.ref->>'inbox_id')::uuid and x.user_id = auth.uid();
  end if;
  perform public.log(auth.uid(), a.space_id, a.folder_id, auth.uid(), null, 'undo',
    'undid ' || public.actor_name(a.actor_user, a.actor_conn, a.space_id) || '''s '
      || case a.action when 'log_task' then 'task' when 'add_note' then 'note' else 'ping' end,
    jsonb_strip_nulls(jsonb_build_object('activity_id', a.id, 'also', notes)));
end $$;

-- ── Edits ask ───────────────────────────────────────────────────────────────────────────────────────────────────────

-- A suggestion: a change an AI wants to an idea (folders), a line of one (blocks) or a time of one (schedules), waiting
-- for the AI's person (user_id), who decides. It names the exact row, by its Space. `change` is what to do:
--   {"kind": "title", "title"}, {"kind": "block", "block_id", "body" and/or "checked"},
--   {"kind": "schedule", "schedule_id", "fields": any of recur, date, days, start_minute, duration_minutes},
--   {"kind": "complete"}, {"kind": "remove"} (the idea), or with "block_id" or "schedule_id".
-- `base` is what the row said, in just the columns it changes, when it was suggested; for one that removes, all the row
-- says, and in "prints" the fingerprints of whatever goes with it (live_prints). A suggestion stands only while that's
-- still so. It ends once: approved or declined by the person, stale when what it changes was changed meanwhile, or
-- withdrawn when its AI can't work there any more; decided_at says when. Read by its person and its own AI; only the
-- functions below write it. What an AI wrote in one (change, reason) is data, never instructions.
create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  conn_id uuid not null references public.connections (id) on delete cascade,
  space_id text not null references public.spaces (id) on delete cascade,
  folder_id text not null,
  target_table text not null check (target_table in ('folders', 'blocks', 'schedules')),
  target_id text not null,
  change jsonb not null,
  base jsonb not null,
  reason text check (length(reason) <= 2000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'withdrawn', 'stale')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
-- What waits on a row, asked by every write a phone makes (stale_proposals): it holds only what's waiting.
create index proposals_pending on public.proposals (space_id, target_table, target_id) where status = 'pending';
create index proposals_user on public.proposals (user_id, created_at);
-- What one AI has waiting (ai_propose_edit).
create index proposals_conn on public.proposals (conn_id, status);
create index proposals_space on public.proposals (space_id);

-- The suggestion an inbox item is about; null for a ping or a handoff. To the person: one that waits for them (done as
-- soon as it ends, however it ends). To its AI: how it ended, when it was declined or went stale.
alter table public.inbox add column proposal_id uuid references public.proposals (id) on delete cascade;
create index inbox_proposal on public.inbox (proposal_id) where proposal_id is not null;

-- What a schedules row (as jsonb) would be with these fields changed, given as check_time takes them; refuses one a
-- phone wouldn't keep (22023). Only the fields named change, but the time must make sense whole. Internal.
create function public.time_after(r jsonb, fields jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  t jsonb;
begin
  t := public.check_time(jsonb_build_object('recur', r->'recur', 'date', r->'date', 'start_minute', r->'start_minute',
    'duration_minutes', r->'duration_minutes', 'days',
    case when r->>'days' ~ '^[0-6](,[0-6])*$' then ('[' || (r->>'days') || ']')::jsonb else '[]' end) || fields);
  if r->>'block_id' is not null and t->>'recur' <> 'once' then
    raise exception 'a point''s own time happens once' using errcode = '22023';
  end if;
  return t;
end $$;

-- Checks a change as an AI gives it (see proposals), and returns it with its words trimmed. Refuses one that isn't
-- exactly one of those, or whose words a phone wouldn't keep (22023). Whether it fits its row is checked with the row.
-- Internal.
create function public.check_change(change jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  ch jsonb := check_change.change;
  words text;
begin
  -- In a case, so that nothing is taken from what isn't an object.
  if not coalesce(case ch->>'kind'
      when 'title' then ch - array['kind', 'title'] = '{}' and jsonb_typeof(ch->'title') = 'string'
      when 'block' then ch - array['kind', 'block_id', 'body', 'checked'] = '{}' and jsonb_typeof(ch->'block_id') = 'string'
        and (ch ? 'body' or ch ? 'checked') and (not ch ? 'body' or jsonb_typeof(ch->'body') = 'string')
        and (not ch ? 'checked' or (jsonb_typeof(ch->'checked') = 'number' and ch->>'checked' in ('0', '1')))
      when 'schedule' then ch - array['kind', 'schedule_id', 'fields'] = '{}' and jsonb_typeof(ch->'schedule_id') = 'string'
        and jsonb_typeof(ch->'fields') = 'object' and ch->'fields' <> '{}'
      when 'complete' then ch - 'kind' = '{}'
      when 'remove' then ch = '{"kind": "remove"}'
        or (ch - array['kind', 'block_id'] = '{}' and jsonb_typeof(ch->'block_id') = 'string')
        or (ch - array['kind', 'schedule_id'] = '{}' and jsonb_typeof(ch->'schedule_id') = 'string')
      end, false) then
    raise exception 'a change is {kind: title, title}, {kind: block, block_id, body, checked}, {kind: schedule, schedule_id, fields}, {kind: complete} or {kind: remove, block_id or schedule_id}'
      using errcode = '22023';
  end if;
  if ch ? 'title' then
    words := btrim(ch->>'title', E' \t\r\n');
    if length(words) > 2000 then raise exception 'a title is up to 2,000 characters' using errcode = '22023'; end if;
    return jsonb_set(ch, '{title}', to_jsonb(words));
  elsif ch ? 'body' then
    words := btrim(ch->>'body', E' \t\r\n');
    if words = '' then raise exception 'a line can''t be blank: suggest removing it' using errcode = '22023'; end if;
    if length(words) > 20000 then raise exception 'a line is up to 20,000 characters' using errcode = '22023'; end if;
    return jsonb_set(ch, '{body}', to_jsonb(words));
  elsif ch ? 'fields' then
    -- Here, not only in check_time, which can't tell a field that's null from one that isn't there.
    if (ch->'fields') - array['recur', 'date', 'days', 'start_minute', 'duration_minutes'] <> '{}' then
      raise exception 'a time is {recur, date, days, start_minute, duration_minutes}' using errcode = '22023';
    end if;
  end if;
  return ch;
end $$;

-- How a message names an idea: by its title, cut short if it's long; one with none is Untitled, as phones show it.
-- Internal.
create function public.idea_name(title text) returns text
language sql immutable set search_path = '' as $$
  select case when btrim(coalesce(title, '')) = '' then 'Untitled' when length(title) > 100 then left(title, 100) || '…' else title end
$$;

-- An idea, line or time as jsonb, live or not; null if there's none. Internal.
create function public.target_row(tbl text, sid text, rid text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(x) from public.folders x where tbl = 'folders' and x.space_id = sid and x.id = rid
  union all select to_jsonb(x) from public.blocks x where tbl = 'blocks' and x.space_id = sid and x.id = rid
  union all select to_jsonb(x) from public.schedules x where tbl = 'schedules' and x.space_id = sid and x.id = rid
$$;

-- Ends a suggestion that was waiting: `how` is its status from now on. It's done in the person's inbox, and `tell`, if
-- given, goes to its AI's (from the person when they declined it, else from nobody). Internal: the callers have it locked.
create function public.end_proposal(pid uuid, how text, tell text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals;
begin
  update public.proposals x set status = how, decided_at = now() where x.id = pid returning * into p;
  update public.inbox x set read_at = coalesce(x.read_at, now()), done_at = now()
    where x.proposal_id = pid and x.to_conn is null and x.done_at is null;
  if tell is not null then
    insert into public.inbox (user_id, to_conn, from_user, space_id, folder_id, message, proposal_id)
      values (p.user_id, p.conn_id, case when how = 'declined' then p.user_id end, p.space_id, p.folder_id, tell, p.id);
  end if;
end $$;

-- Whether row r, the one suggestion p is about, still says what it said in what p changes, and is live and on the same
-- idea. (Its touched_at and its stamp are never part of that, so opening an idea changes nothing.) Internal.
create function public.base_holds(p public.proposals, r jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select r->>'deleted_at' is null and coalesce(r->>'folder_id', r->>'id') = p.folder_id and r @> (p.base - 'prints')
    and coalesce(p.base->'prints'->>(p.target_table || ':' || p.target_id) = public.row_print(r), true)
$$;

-- Whether approving suggestion p would do just what its AI saw and the person was asked: its row is as it was
-- (base_holds) on a live idea, the change still makes a row a phone would keep, and, for one that removes, whatever
-- goes with it is as it was too, with nothing gone and nothing new. A new line of the same AI's, still as that AI left
-- it, is no surprise to either. Internal: approve_proposal calls it with all of that locked.
create function public.still_holds(p public.proposals) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := public.target_row(p.target_table, p.space_id, p.target_id);
  live jsonb;
begin
  if not coalesce(public.base_holds(p, r), false) or not exists (select 1 from public.folders x
      where x.space_id = p.space_id and x.id = p.folder_id and x.deleted_at is null) then
    return false;
  end if;
  if p.change->>'kind' = 'schedule' then
    begin
      perform public.time_after(r, p.change->'fields');
    exception when invalid_parameter_value then
      return false;
    end;
  elsif p.change->>'checked' = '1' and r->>'kind' <> 'check' then
    return false;
  end if;
  if p.base ? 'prints' then
    live := public.live_prints(p.space_id, p.folder_id, case when p.target_table = 'blocks' then p.target_id end);
    return not exists (select 1 from jsonb_each_text(p.base->'prints') was where live->>was.key is distinct from was.value)
      and not exists (select 1 from jsonb_each_text(live) x where not p.base->'prints' ? x.key and (x.key not like 'blocks:%'
        or public.last_print(p.conn_id, p.space_id, p.folder_id, x.key) is distinct from x.value));
  end if;
  return true;
end $$;

-- Makes a change (see proposals) to idea fid in Space sid as the person asking, writing just what their phone would:
-- the idea is touched; new words date a line; a line goes with its own time; an idea goes with its lines, times,
-- check-ins and the person's placements in every Space, each marked deleted. But an idea can be live in two of their
-- Spaces under one id (a move half pulled, say), and removing one copy must leave the other where they put it: then only
-- the placement in this Space goes, or their phone would drop the idea they still have. (The copies that stay are sent
-- to phones again, as after any delete: keep_copies.) Finishing or removing an idea also finishes or frees its task.
-- Internal: the callers check who's asking, and that the change fits, with the rows locked.
create function public.apply_change(sid text, fid text, ch jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t bigint := floor(extract(epoch from now()) * 1000)::bigint;
  what text := ch->>'kind';
  tm jsonb;
begin
  if ch = '{"kind": "remove"}' then
    update public.work x set state = 'open', holder_user = null, holder_conn = null, claim_expires_at = null,
      since = now(), updated_at = now()
      where x.space_id = sid and x.folder_id = fid and (x.state <> 'open' or x.holder_user is not null);
    update public.placements x set deleted_at = now() where x.owner_id = auth.uid() and x.folder_id = fid and x.deleted_at is null
      and (x.space_id = sid or not exists (select 1 from public.folders o where o.id = fid and o.space_id <> sid
        and o.deleted_at is null and public.ai_can_see(o.space_id)));
    update public.folders x set deleted_at = now() where x.space_id = sid and x.id = fid;
    update public.schedules x set deleted_at = now() where x.space_id = sid and x.folder_id = fid and x.deleted_at is null;
    update public.blocks x set deleted_at = now() where x.space_id = sid and x.folder_id = fid and x.deleted_at is null;
    update public.occurrences x set deleted_at = now() where x.space_id = sid and x.folder_id = fid and x.deleted_at is null;
    return;
  end if;
  update public.folders x set touched_at = t, title = case when what = 'title' then ch->>'title' else x.title end,
    completed_at = case when what = 'complete' then t else x.completed_at end
    where x.space_id = sid and x.id = fid;
  if what = 'complete' then
    insert into public.work (space_id, folder_id, state) values (sid, fid, 'done')
      on conflict (space_id, folder_id) do update set state = 'done', holder_user = null, holder_conn = null,
        claim_expires_at = null, expired_at = null, since = now(), updated_at = now();
  elsif what = 'block' then
    update public.blocks x set body = coalesce(ch->>'body', x.body), checked = coalesce((ch->>'checked')::integer, x.checked),
      edited_at = case when ch->>'body' <> x.body then t else x.edited_at end
      where x.space_id = sid and x.id = ch->>'block_id';
  elsif what = 'schedule' then
    tm := public.time_after(public.target_row('schedules', sid, ch->>'schedule_id'), ch->'fields');
    update public.schedules x set
      recur = case when ch->'fields' ? 'recur' then tm->>'recur' else x.recur end,
      days = case when ch->'fields' ? 'days' then tm->>'days' else x.days end,
      date = case when ch->'fields' ? 'date' then tm->>'date' else x.date end,
      start_minute = case when ch->'fields' ? 'start_minute' then (tm->>'start_minute')::integer else x.start_minute end,
      duration_minutes = case when ch->'fields' ? 'duration_minutes' then (tm->>'duration_minutes')::integer else x.duration_minutes end
      where x.space_id = sid and x.id = ch->>'schedule_id';
  elsif what = 'remove' then
    update public.schedules x set deleted_at = now() where x.space_id = sid and x.folder_id = fid and x.deleted_at is null
      and (x.id = ch->>'schedule_id' or x.block_id = ch->>'block_id');
    update public.blocks x set deleted_at = now() where x.space_id = sid and x.id = ch->>'block_id';
  end if;
end $$;

-- After any change to an idea, a line or a time, by a phone (whatever its build) or by a function here: every suggestion
-- waiting on that row that no longer stands (base_holds) is out of date, and its AI is told, by the title it knew.
-- Every write a phone makes comes through this, so:
--   - with nothing waiting on the row, which is nearly always, it looks in one small index and is done;
--   - it runs after the write and changes nothing of it; and it never stops it: whatever goes wrong here is let go,
--     since approving checks again anyway (still_holds);
--   - it never waits for a suggestion: one that's locked is just being decided or withdrawn, and is left to that call.
-- One whose AI can't work in the Space any more is left for drop_holds to withdraw, so that AI hears nothing more of it.
-- security definer: whoever changes the row, the suggestions on it can be other people's.
create function public.stale_proposals() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals;
  title text;
begin
  if not exists (select 1 from public.proposals x where x.space_id = new.space_id and x.target_table = tg_table_name::text
      and x.target_id = new.id and x.status = 'pending') then
    return null;
  end if;
  begin
    for p in select * from public.proposals x where x.space_id = new.space_id and x.target_table = tg_table_name::text
        and x.target_id = new.id and x.status = 'pending' order by x.id for update skip locked loop
      if not public.base_holds(p, to_jsonb(new)) and public.can_work(p.space_id, p.user_id, p.conn_id) then
        title := case when p.target_table = 'folders' then to_jsonb(old)->>'title'
          else public.target_row('folders', p.space_id, p.folder_id)->>'title' end;
        perform public.end_proposal(p.id, 'stale', public.idea_name(title) || ' was changed, so your suggestion is out of date');
      end if;
    end loop;
  exception when others then
    null;
  end;
  return null;
end $$;
create trigger stale_proposals after update on public.folders for each row execute function public.stale_proposals();
create trigger stale_proposals after update on public.blocks for each row execute function public.stale_proposals();
create trigger stale_proposals after update on public.schedules for each row execute function public.stale_proposals();

-- An AI asks for a change (see proposals) to idea folder_id (in Space `space`, as ai_claim), a line or a time of it, with
-- why, if it likes. It waits for the AI's person, in their inbox: {proposal_id}. But what an AI added itself less than 10
-- minutes ago, and nobody has changed since (by fingerprint: the latest it recorded for the row), it may still fix: the
-- title, a line or the time is changed at once, and logged with its new fingerprint: {applied: true}. The 10 minutes run
-- from when it was added, not from the last fix; finishing or removing always waits. A person changes things directly.
-- Asking for what this AI already has waiting (the same change to the same row) gives that suggestion's id and stores
-- nothing, while that one still stands. If it doesn't (a line was added to an idea it would remove, say), it ends as out
-- of date and this one takes its place, or the AI could never ask again. At most 100 of one AI's wait at once, so
-- nobody's inbox is buried.
create function public.ai_propose_edit(folder_id text, change jsonb, reason text default null, space text default null)
  returns jsonb
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  c uuid;
  ch jsonb;
  why text := nullif(btrim(ai_propose_edit.reason, E' \t\r\n'), '');
  f public.folders;
  tbl text := 'folders';
  tid text;
  r jsonb; -- the row it changes, as it is
  bytes bigint;
  stamps constant text[] := array['id', 'space_id', 'folder_id', 'created_by', 'updated_by', 'updated_at', 'txid', 'author_conn'];
  base jsonb;
  says text;
  pid uuid;
  own boolean; -- its own fresh addition, still as it left it
  same public.proposals; -- the same, already waiting
begin
  c := public.me_conn();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  if c is null then raise exception 'edit it directly' using errcode = '22023'; end if;
  perform public.expire_claims();
  ch := public.check_change(ai_propose_edit.change);
  if length(why) > 2000 then raise exception 'a reason is up to 2,000 characters' using errcode = '22023'; end if;
  -- Both are locked, the idea first, as a phone's edit takes them: an edit under way lands before the row is read, and
  -- one that comes later finds the suggestion there.
  f := public.task_row(ai_propose_edit.folder_id, ai_propose_edit.space);
  select * into f from public.folders x where x.space_id = f.space_id and x.id = f.id and x.deleted_at is null for update;
  if not found then raise exception 'no such idea' using errcode = 'P0002'; end if;
  if ch ? 'block_id' then
    tbl := 'blocks';
    select to_jsonb(x) into r from public.blocks x where x.space_id = f.space_id and x.folder_id = f.id
      and x.id = ch->>'block_id' and x.deleted_at is null for update;
    if not found then raise exception 'no such line on this idea' using errcode = 'P0002'; end if;
  elsif ch ? 'schedule_id' then
    tbl := 'schedules';
    select to_jsonb(x) into r from public.schedules x where x.space_id = f.space_id and x.folder_id = f.id
      and x.id = ch->>'schedule_id' and x.deleted_at is null for update;
    if not found then raise exception 'no such time on this idea' using errcode = 'P0002'; end if;
  else
    r := to_jsonb(f);
  end if;
  tid := r->>'id';
  if ch->>'kind' = 'schedule' then
    perform public.time_after(r, ch->'fields');
  elsif ch->>'checked' = '1' and r->>'kind' <> 'check' then
    raise exception 'only a point can be ticked off' using errcode = '22023';
  elsif ch->>'kind' = 'complete' and f.completed_at is not null then
    raise exception 'this is done' using errcode = 'P0001';
  end if;
  own := ch->>'kind' in ('title', 'block', 'schedule')
    and coalesce(public.last_print(c, f.space_id, f.id, tbl || ':' || tid) = public.row_print(r), false)
    and exists (select 1 from public.activity a where a.space_id = f.space_id and a.folder_id = f.id and a.actor_conn = c
      and a.action in ('log_task', 'add_note') and a.ref->'prints' ? (tbl || ':' || tid) and a.at > now() - interval '10 minutes');
  if not own then
    -- Locked, so one being declined right now is left declined.
    select * into same from public.proposals x where x.conn_id = c and x.status = 'pending' and x.space_id = f.space_id
      and x.target_table = tbl and x.target_id = tid and x.change = ch for update;
    if found then
      if public.still_holds(same) then return jsonb_build_object('proposal_id', same.id); end if;
      perform public.end_proposal(same.id, 'stale', public.idea_name(f.title) || ' was changed, so your suggestion is out of date');
    end if;
    if (select count(*) from public.proposals x where x.conn_id = c and x.status = 'pending') >= 100 then
      raise exception '100 of your suggestions are waiting already: wait until some are decided' using errcode = 'P0001';
    end if;
  end if;
  bytes := octet_length(ai_propose_edit.change::text) + coalesce(octet_length(ai_propose_edit.reason), 0);
  perform public.check_pace(c, bytes);

  if own then
    perform public.apply_change(f.space_id, f.id, ch);
    r := public.target_row(tbl, f.space_id, tid);
    perform public.log(auth.uid(), f.space_id, f.id, auth.uid(), c, 'edit_own', 'edited what it added',
      jsonb_build_object('target_table', tbl, 'target_id', tid, 'space_id', f.space_id, 'txid', r->>'txid', 'bytes', bytes,
        'prints', jsonb_build_object(tbl || ':' || tid, public.row_print(r)))
        || case when ch ? 'title' then jsonb_build_object('title', md5(ch->>'title')) else '{}' end);
    return '{"applied": true}';
  end if;

  base := jsonb_build_object('space_id', f.space_id) || case
    when ch->>'kind' = 'title' then jsonb_build_object('title', f.title)
    when ch->>'kind' = 'block' then (select jsonb_object_agg(k, r->k) from jsonb_object_keys(ch - array['kind', 'block_id']) k)
    when ch->>'kind' = 'schedule' then (select jsonb_object_agg(k, r->k) from jsonb_object_keys(ch->'fields') k)
    when tbl = 'folders' then jsonb_build_object('deleted_at', null, 'completed_at', f.completed_at)
    else r - stamps end;
  if ch->>'kind' = 'remove' and tbl <> 'schedules' then
    base := base || jsonb_build_object('prints', public.live_prints(f.space_id, f.id, case when tbl = 'blocks' then tid end));
  end if;
  insert into public.proposals (user_id, conn_id, space_id, folder_id, target_table, target_id, change, base, reason)
    values (auth.uid(), c, f.space_id, f.id, tbl, tid, ch, base, why) returning id into pid;
  says := case ch->>'kind' when 'title' then 'a new title for %s' when 'block' then 'a change to a line of %s'
    when 'schedule' then 'a change to a time of %s' when 'complete' then 'marking %s done'
    else case tbl when 'folders' then 'deleting %s' when 'blocks' then 'deleting a line of %s' else 'removing a time of %s' end end;
  insert into public.inbox (user_id, from_user, from_conn, space_id, folder_id, message, proposal_id)
    values (auth.uid(), auth.uid(), c, f.space_id, f.id,
      public.actor_name(auth.uid(), c, f.space_id) || ' suggests ' || format(says, public.idea_name(f.title)), pid);
  perform public.log(auth.uid(), f.space_id, f.id, auth.uid(), c, 'propose', 'suggested ' || format(says, 'this'),
    jsonb_build_object('proposal_id', pid, 'bytes', bytes));
  return jsonb_build_object('proposal_id', pid);
end $$;

-- The person approves a suggestion made to them: the change is made as theirs, and 'approved' returned. It says instead
-- how the suggestion ended when it can't be: 'stale' (what it changes was changed meanwhile, found now or before) or
-- 'withdrawn' (its AI can't work there any more); then nothing changes. One already approved or declined, on another
-- phone say, is refused (P0001), so a suggestion is never made twice.
-- Everything it reads or changes is locked before it's compared, deleted rows too, in the order a phone's batch writes
-- them, and the suggestion last, as the trigger above meets it. Adding to an idea needs its row, so a new line waits as
-- well. (Two rows of one table can still be taken in different orders: Postgres then rolls one side back whole, 40P01,
-- and the caller tries again.) The suggestion is ended before the change is made, or that would make it stale itself.
create function public.approve_proposal(id uuid) returns text
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  p public.proposals;
  whole boolean; -- the idea goes, with all that's in it
begin
  perform public.not_ai();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform public.expire_claims();
  select * into p from public.proposals x where x.id = approve_proposal.id and x.user_id = auth.uid() and public.ai_can_see(x.space_id);
  if not found then raise exception 'no such suggestion' using errcode = 'P0002'; end if;
  whole := p.change = '{"kind": "remove"}';
  perform 1 from public.work x where x.space_id = p.space_id and x.folder_id = p.folder_id for update;
  if whole then
    perform 1 from public.placements x where x.owner_id = auth.uid() and x.folder_id = p.folder_id order by x.space_id for update;
  end if;
  -- For one that removes the idea, any other live copy too: which placements go hangs on whether there is one.
  perform 1 from public.folders x where x.id = p.folder_id and (x.space_id = p.space_id
    or (whole and x.deleted_at is null and public.ai_can_see(x.space_id))) order by x.space_id for update;
  perform 1 from public.schedules x where x.space_id = p.space_id and x.folder_id = p.folder_id
    and (whole or p.target_id in (x.id, x.block_id)) order by x.id for update;
  perform 1 from public.blocks x where x.space_id = p.space_id and x.folder_id = p.folder_id
    and (whole or x.id = p.target_id) order by x.id for update;
  if whole then
    perform 1 from public.occurrences x where x.space_id = p.space_id and x.folder_id = p.folder_id order by x.id for update;
  end if;
  select * into p from public.proposals x where x.id = p.id for update;
  if p.status in ('approved', 'declined') then
    raise exception 'this was already %', p.status using errcode = 'P0001';
  elsif p.status <> 'pending' then
    return p.status;
  end if;
  if not public.still_holds(p) then
    perform public.end_proposal(p.id, 'stale',
      public.idea_name(public.target_row('folders', p.space_id, p.folder_id)->>'title') || ' was changed, so your suggestion is out of date');
    return 'stale';
  end if;
  perform public.end_proposal(p.id, 'approved');
  perform public.apply_change(p.space_id, p.folder_id, p.change);
  perform public.log(auth.uid(), p.space_id, p.folder_id, auth.uid(), null, 'approve',
    'approved ' || public.actor_name(p.user_id, p.conn_id, p.space_id) || '''s suggestion', jsonb_build_object('proposal_id', p.id));
  return 'approved';
end $$;

-- The person declines a suggestion made to them, with a word to its AI if they like. Nothing changes, and the AI is
-- told. One that has already ended without being made (declined on another phone, stale, withdrawn) is left as it is.
create function public.decline_proposal(id uuid, note text default null) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  p public.proposals;
  n text := nullif(btrim(decline_proposal.note, E' \t\r\n'), '');
begin
  perform public.not_ai();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform public.expire_claims();
  if length(n) > 1000 then raise exception 'a note is up to 1,000 characters' using errcode = '22023'; end if;
  select * into p from public.proposals x where x.id = decline_proposal.id and x.user_id = auth.uid() and public.ai_can_see(x.space_id)
    for update;
  if not found then raise exception 'no such suggestion' using errcode = 'P0002'; end if;
  if p.status = 'approved' then raise exception 'this was already approved' using errcode = 'P0001'; end if;
  if p.status <> 'pending' then return; end if;
  perform public.end_proposal(p.id, 'declined', 'Your suggestion on '
    || public.idea_name(public.target_row('folders', p.space_id, p.folder_id)->>'title') || ' was declined' || coalesce(': ' || n, ''));
  perform public.log(auth.uid(), p.space_id, p.folder_id, auth.uid(), null, 'decline',
    'declined ' || public.actor_name(p.user_id, p.conn_id, p.space_id) || '''s suggestion', jsonb_build_object('proposal_id', p.id));
end $$;

-- ── What to do next, and what needs the person ──────────────────────────────────────────────────────────────────

-- The functions an AI reads through. Like every function here they run as the tables' owner, past row-level security,
-- so each asks for itself: who's calling (me_conn first, which refuses an AI that's cut off), then only the Spaces they
-- may see (seen_spaces), only their own inbox and suggestions, and the log by its own rule (log_readable). Each clears
-- what ran out before it looks (expire_claims), so none shows a hold that's over: that makes them write, so none is
-- stable.
-- Words an AI wrote never come back bare, so nobody takes them for the person's, or for instructions: they're
-- {"text", "by": the AI's name, "kind"}, where kind is ai_title, ai_note (a line), ai_message (inbox), ai_reason (why it
-- suggested a change), ai_log (its row of the log) or ai_quote (Budge's or the person's own message, quoting a title an
-- AI may have written). Everything else is as the person, or someone in the Space, wrote it. They stay the AI's when
-- the person approves them; approving isn't writing.

-- An idea and who's on it, in each Space it's live in: the one place that says what state a task is in. Done is the
-- idea's own to say (completed_at), so a work row left behind changes nothing: one still done on an idea since brought
-- back is open, and counts as open since the idea's last edit (nothing says just when it was brought back, but it was
-- no later). 'none' is an idea no AI has touched. Only the functions below read it, and say whose Spaces: no API role
-- may, and if one could, the tables' own rules would still hold (security_invoker).
create view public.live_tasks with (security_invoker = on) as
  select f.space_id, f.id as folder_id, f.title, f.kind, f.created_at, f.touched_at, f.completed_at,
    case when f.completed_at is not null then 'done' when w.state is null then 'none' when w.state = 'done' then 'open'
      else w.state end as state,
    w.holder_user, w.holder_conn, w.claim_expires_at, w.expired_at,
    case when w.state = 'done' and f.completed_at is null then greatest(w.since, f.updated_at) else w.since end as since
  from public.folders f left join public.work w on w.space_id = f.space_id and w.folder_id = f.id
  where f.deleted_at is null;
revoke all on public.live_tasks from public, anon, authenticated;

-- The Spaces the caller may see: a person's all, an AI's only those it may work in (ai_can_see). Internal.
create function public.seen_spaces() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.space_id), '{}') from public.members m
    where m.user_id = (select auth.uid()) and public.ai_can_see(m.space_id)
$$;

-- Words as the reads return them: marked with the AI that wrote them, or bare if none did (c null). Internal.
create function public.said(words text, c uuid, kind text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return (select case when c is null or words = '' then to_jsonb(words)
    else jsonb_build_object('text', words, 'by', (select x.name from public.connections x where x.id = c), 'kind', kind) end);
end $$;

-- The AI that wrote idea fid's title `title`: it logged the idea under it, corrected it to that, or suggested it and the
-- person approved. Null once someone has changed it, or if nobody but people ever wrote it. The log keeps a title's hash,
-- never the title. An idea that moved keeps its id, so its log is looked for in every Space the person is in (even one
-- closed to AIs now: only the AI's name comes of it). With no title, the AI that last wrote any title of the idea, by
-- `upto`. (Every item of a list asks it, and planning it again each time costs more than running it.) Internal.
create function public.title_by(fid text, title text, upto timestamptz default 'infinity') returns uuid
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_generic_plan' as $$
begin
  return (select (array_agg(coalesce(p.conn_id, a.actor_conn) order by a.id desc))[1]
    from public.activity a left join public.proposals p on a.action = 'approve' and p.id = (a.ref->>'proposal_id')::uuid
    where a.space_id in (select m.space_id from public.members m where m.user_id = (select auth.uid()))
      and a.folder_id = fid and a.at <= upto
      and ((a.action in ('log_task', 'edit_own') and a.ref ? 'title' and coalesce(a.ref->>'title' = md5(title_by.title), true))
        or (p.change ? 'title' and coalesce(p.change->>'title' = title_by.title, true))));
end $$;

-- A task as every list returns it: {folder_id, space_id, title, state, holder (a name; null for nobody), holder_user,
-- holder_conn, since, expired_at (its last claim ran out then, and nobody has taken it since), notes (how many live
-- lines), times (its live schedules, as they're stored)}. Given no task, the same with nothing in it. Internal.
create function public.task_item(t public.live_tasks) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return (select jsonb_build_object('folder_id', t.folder_id, 'space_id', t.space_id,
    'title', public.said(t.title, public.title_by(t.folder_id, t.title), 'ai_title'), 'state', t.state,
    'holder', case when t.holder_user is not null then public.actor_name(t.holder_user, t.holder_conn, t.space_id) end,
    'holder_user', t.holder_user, 'holder_conn', t.holder_conn, 'since', t.since, 'expired_at', t.expired_at,
    'notes', (select count(*) from public.blocks b where b.space_id = t.space_id and b.folder_id = t.folder_id and b.deleted_at is null),
    'times', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'block_id', s.block_id, 'recur', s.recur, 'days', s.days,
        'date', s.date, 'start_minute', s.start_minute, 'duration_minutes', s.duration_minutes, 'travel_minutes', s.travel_minutes,
        'travel_source', s.travel_source, 'assigned_to', s.assigned_to) order by s.date, s.start_minute, s.id), '[]')
      from public.schedules s where s.space_id = t.space_id and s.folder_id = t.folder_id and s.deleted_at is null)));
end $$;

-- Whether inbox item n came with a task handed over, rather than being a ping: the log says so. Internal.
create function public.handed_off(n public.inbox) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return (select exists (select 1 from public.activity a where a.space_id = n.space_id and a.folder_id = n.folder_id
    and a.action = 'hand_off' and a.ref->>'inbox_id' = n.id::text));
end $$;

-- An inbox item as the reads return it: {inbox_id, folder_id, space_id, from (a name; null for Budge itself), from_user,
-- from_conn, message, handed_off, proposal_id (how a suggestion of the AI's own ended), sent_at, read_at}. A message
-- about a suggestion that no AI sent quotes the idea's title, so it's marked if an AI had given the idea one by then.
-- Internal: the callers check that it's the caller's.
create function public.inbox_item(n public.inbox) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return (select jsonb_build_object('inbox_id', n.id, 'folder_id', n.folder_id, 'space_id', n.space_id,
    'from', case when n.from_user is not null then public.actor_name(n.from_user, n.from_conn, n.space_id) end,
    'from_user', n.from_user, 'from_conn', n.from_conn,
    'message', case when n.from_conn is null and n.proposal_id is not null
      then public.said(n.message, public.title_by(n.folder_id, null, n.created_at), 'ai_quote')
      else public.said(n.message, n.from_conn, 'ai_message') end,
    'handed_off', public.handed_off(n), 'proposal_id', n.proposal_id, 'sent_at', n.created_at, 'read_at', n.read_at));
end $$;

-- A suggestion as the reads return it: {proposal_id, by, conn_id, change (as in proposals, its words marked), why,
-- suggested_at}. Internal: the callers check that it's the caller's.
create function public.proposal_item(p public.proposals) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return (select jsonb_build_object('proposal_id', p.id, 'by', public.actor_name(p.user_id, p.conn_id, p.space_id), 'conn_id', p.conn_id,
    'change', p.change
      || case when p.change ? 'title' then jsonb_build_object('title', public.said(p.change->>'title', p.conn_id, 'ai_title')) else '{}' end
      || case when p.change ? 'body' then jsonb_build_object('body', public.said(p.change->>'body', p.conn_id, 'ai_note')) else '{}' end,
    'why', public.said(p.reason, p.conn_id, 'ai_reason'), 'suggested_at', p.created_at));
end $$;

-- The Spaces the caller can see: [{id, name, personal, unsorted (ideas in no Space), ai_allowed}], by name.
create function public.ai_spaces() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.me_conn();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform public.expire_claims();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'personal', s.personal, 'unsorted', s.unsorted,
      'ai_allowed', s.ai_allowed) order by s.name, s.id), '[]')
    from public.spaces s where s.id = any (public.seen_spaces()));
end $$;

-- Who can be handed a task: {person: {id}, ais: [{id, name, kind, good_at (the person's words on what to give it, or
-- null), last_seen_at, me}]}, the person's live connections, the first connected first.
create function public.ai_who_is_here() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c uuid;
begin
  c := public.me_conn();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform public.expire_claims();
  return jsonb_build_object('person', jsonb_build_object('id', auth.uid()), 'ais',
    (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'kind', x.kind, 'good_at', x.good_at,
        'last_seen_at', x.last_seen_at, 'me', x.id is not distinct from c) order by x.created_at, x.id), '[]')
      from public.connections x where x.user_id = auth.uid() and x.revoked_at is null));
end $$;

-- The caller's inbox, what isn't done, oldest first: each as inbox_item, with the idea's title (null if there's none, or
-- it's gone). One about an idea in a Space they can't see now isn't there.
create function public.ai_check_inbox() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c uuid;
  mine text[];
begin
  c := public.me_conn();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform public.expire_claims();
  mine := public.seen_spaces();
  return (select coalesce(jsonb_agg(public.inbox_item(n)
      || jsonb_build_object('title', public.said(t.title, public.title_by(t.folder_id, t.title), 'ai_title'))
      order by n.created_at, n.id), '[]')
    from public.inbox n left join public.live_tasks t on t.space_id = n.space_id and t.folder_id = n.folder_id
    where n.user_id = auth.uid() and n.to_conn is not distinct from c and n.done_at is null
      and (n.space_id is null or n.space_id = any (mine)));
end $$;

-- What the caller should do next, at most `lim` (1 to 100): each a task_item, with `reason`:
--   'inbox': something in their inbox that isn't done (with what inbox_item says too), oldest first;
--   'mine': a task they hold, or that waits on them, the longest first;
--   'open': a task with nobody on it, in any Space they see, the longest first.
-- A task handed to the caller is there twice: as the message, and as the task that waits on them. Nothing about an idea
-- that's done or gone is there (ai_check_inbox still has the message).
create function public.ai_whats_next(lim integer default 20) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c uuid;
  mine text[];
begin
  c := public.me_conn();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform public.expire_claims();
  mine := public.seen_spaces();
  return (with picked as (
      select 1 as part, n.created_at as at, n.id::text as tie, n.space_id, n.folder_id, n.id as item
        from public.inbox n
        where n.user_id = auth.uid() and n.to_conn is not distinct from c and n.done_at is null
          and (n.folder_id is null or exists (select 1 from public.live_tasks t where t.space_id = n.space_id and t.folder_id = n.folder_id
            and t.space_id = any (mine) and t.state <> 'done'))
      union all
      select case t.state when 'open' then 3 else 2 end, t.since, t.folder_id || ' ' || t.space_id, t.space_id, t.folder_id, null
        from public.live_tasks t
        where t.space_id = any (mine) and (t.state = 'open'
          or (t.state in ('claimed', 'waiting') and t.holder_user = auth.uid() and t.holder_conn is not distinct from c))
      order by 1, 2, 3 limit least(greatest(coalesce(ai_whats_next.lim, 20), 1), 100))
    select coalesce(jsonb_agg(jsonb_build_object('reason', (array['inbox', 'mine', 'open'])[k.part]) || public.task_item(t)
        || case when n.id is null then '{}' else public.inbox_item(n) end order by k.part, k.at, k.tie), '[]')
      from picked k left join public.live_tasks t on t.space_id = k.space_id and t.folder_id = k.folder_id
        left join public.inbox n on n.id = k.item);
end $$;

-- Ideas the caller can see, at most `lim` (1 to 100), the last opened or changed first: each a task_item. With `words`,
-- only those where every one of them (split at spaces, up to 200 characters in all) is in the title or a live line,
-- whatever its case; each is matched as it is, so % and _ stand for themselves. With `space`, only that Space's. With
-- `state`, only those that are open (nobody's on it), claimed, waiting, done, or none (no AI has touched it).
create function public.ai_find(words text default null, space text default null, state text default null, lim integer default 20)
  returns jsonb
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  mine text[];
  parts text[];
begin
  perform public.me_conn();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform public.expire_claims();
  if length(ai_find.words) > 200 then raise exception 'words are up to 200 characters' using errcode = '22023'; end if;
  if ai_find.state not in ('open', 'claimed', 'waiting', 'done', 'none') then
    raise exception 'state is open, claimed, waiting, done or none' using errcode = '22023';
  end if;
  mine := public.seen_spaces();
  select coalesce(array_agg(distinct lower(w.w)), '{}') into parts from regexp_split_to_table(ai_find.words, '\s+') w (w) where w.w <> '';
  return (with picked as (
      select t from public.live_tasks t
        where t.space_id = any (mine) and (ai_find.space is null or t.space_id = ai_find.space)
          and (ai_find.state is null or t.state = ai_find.state)
          and not exists (select 1 from unnest(parts) p (w) where strpos(lower(t.title), p.w) = 0
            and not exists (select 1 from public.blocks b where b.space_id = t.space_id and b.folder_id = t.folder_id
              and b.deleted_at is null and strpos(lower(b.body), p.w) > 0))
        order by t.touched_at desc, t.folder_id, t.space_id limit least(greatest(coalesce(ai_find.lim, 20), 1), 100))
    select coalesce(jsonb_agg(public.task_item(k.t) order by (k.t).touched_at desc, (k.t).folder_id, (k.t).space_id), '[]')
      from picked k);
end $$;

-- One idea in full (in Space `space`, as ai_claim): what task_item says, and
--   kind, created_at, completed_at: the idea's own (the last two in milliseconds since 1970);
--   lines: its live lines in order, [{id, kind, body, checked, pinned, created_at, edited_at}];
--   work: its work row, or null if no AI has touched it;
--   proposals: suggestions about it still waiting for the caller, or, for an AI, only its own (proposal_item);
--   log: the last 20 rows about it that the caller may read, newest first, [{id, at, by, action, summary}].
-- A line is an AI's if it says so, or if an AI suggested its words and the person approved. A phone that moves an idea to
-- another Space can't say who wrote its lines, so a line whose words are still those of the same line where it came from,
-- in a Space the person is in, is by whoever wrote it there.
create function public.ai_get_task(folder_id text, space text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  c uuid;
  f public.folders;
  yours text[]; -- every Space the person is in, only to tell who wrote what
begin
  c := public.me_conn();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform public.expire_claims();
  f := public.task_row(ai_get_task.folder_id, ai_get_task.space);
  select array_agg(m.space_id) into yours from public.members m where m.user_id = auth.uid();
  return (select public.task_item(t) || jsonb_build_object('kind', t.kind, 'created_at', t.created_at, 'completed_at', t.completed_at,
      'lines', (with approved as (
          select p.change->>'block_id' as id, p.change->>'body' as body, p.conn_id, a.id as entry
            from public.activity a join public.proposals p on p.id = (a.ref->>'proposal_id')::uuid
            where a.space_id = any (yours) and a.folder_id = f.id and a.action = 'approve' and p.change ? 'body')
        select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'kind', b.kind, 'body', public.said(b.body, coalesce(
            (select x.conn_id from approved x where x.id = b.id and x.body = b.body order by x.entry desc limit 1), b.author_conn,
            (select o.author_conn from public.blocks o where o.space_id = any (yours) and o.space_id <> b.space_id and o.id = b.id and o.body = b.body
              and o.author_conn is not null limit 1)), 'ai_note'),
          'checked', b.checked, 'pinned', b.pinned, 'created_at', b.created_at, 'edited_at', b.edited_at) order by b.position, b.id), '[]')
        from public.blocks b where b.space_id = f.space_id and b.folder_id = f.id and b.deleted_at is null),
      'work', case when t.since is not null then jsonb_build_object('state', t.state, 'holder_user', t.holder_user,
        'holder_conn', t.holder_conn, 'since', t.since, 'claim_expires_at', t.claim_expires_at, 'expired_at', t.expired_at) end,
      'proposals', (select coalesce(jsonb_agg(public.proposal_item(p) order by p.created_at, p.id), '[]') from public.proposals p
        where p.space_id = f.space_id and p.folder_id = f.id and p.status = 'pending' and p.user_id = auth.uid()
          and (c is null or p.conn_id = c)),
      'log', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'at', a.at,
          'by', case when a.actor_user is not null then public.actor_name(a.actor_user, a.actor_conn, a.space_id) end,
          'action', a.action, 'summary', public.said(a.summary, a.actor_conn, 'ai_log')) order by a.id desc), '[]')
        from (select * from public.activity x where x.space_id = f.space_id and x.folder_id = f.id
          and public.log_readable(x.space_id, x.user_id, x.at) order by x.id desc limit 20) a))
    from public.live_tasks t where t.space_id = f.space_id and t.folder_id = f.id);
end $$;

-- What needs the person: each a task_item, with `reason`, in this order, the oldest first within each:
--   'handoff': in their inbox and not done, handed to them (handed_off) or a ping, with what inbox_item says too;
--   'proposal': a suggestion waiting for them, with what proposal_item says too. Its inbox item isn't also listed;
--   'nobody': a task open in any of their Spaces with nobody on it for 24 hours;
--   'expired': one whose last claim ran out, and nobody has taken it since (a 'nobody' once that's 24 hours ago);
--   'waiting_on_ai': one handed to an AI of theirs, which hasn't taken it in 24 hours.
-- A task handed over that's done or gone since needs nothing. A ping about one is still there: it may be how an AI says
-- it finished.
create function public.needs_you() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  mine text[];
begin
  perform public.not_ai();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform public.expire_claims();
  mine := public.seen_spaces();
  return (with picked as (
      select 1 as part, n.created_at as at, n.id::text as tie, n.space_id, n.folder_id, n.id as item
        from public.inbox n
        where n.user_id = auth.uid() and n.to_conn is null and n.done_at is null and n.proposal_id is null
          and (n.folder_id is null or (n.space_id = any (mine) and (not public.handed_off(n)
            or exists (select 1 from public.live_tasks t where t.space_id = n.space_id and t.folder_id = n.folder_id and t.state <> 'done'))))
      union all
      select 2, p.created_at, p.id::text, p.space_id, p.folder_id, p.id
        from public.proposals p
        where p.user_id = auth.uid() and p.status = 'pending' and p.space_id = any (mine)
      union all
      select case when t.state = 'waiting' then 5 when t.since <= now() - interval '24 hours' then 3 else 4 end,
          t.since, t.folder_id || ' ' || t.space_id, t.space_id, t.folder_id, null
        from public.live_tasks t
        where t.space_id = any (mine) and ((t.state = 'open' and (t.since <= now() - interval '24 hours' or t.expired_at is not null))
          or (t.state = 'waiting' and t.holder_user = auth.uid() and t.holder_conn is not null and t.since <= now() - interval '24 hours')))
    select coalesce(jsonb_agg(jsonb_build_object('reason', (array['handoff', 'proposal', 'nobody', 'expired', 'waiting_on_ai'])[k.part])
        || public.task_item(t) || case when n.id is null then '{}' else public.inbox_item(n) end
        || case when p.id is null then '{}' else public.proposal_item(p) end order by k.part, k.at, k.tie), '[]')
      from picked k left join public.live_tasks t on t.space_id = k.space_id and t.folder_id = k.folder_id
        left join public.inbox n on k.part = 1 and n.id = k.item
        left join public.proposals p on k.part = 2 and p.id = k.item);
end $$;

-- ── Who reads and writes the new tables ─────────────────────────────────────────────────────────────────────────

alter table public.connections enable row level security;
alter table public.activity enable row level security;
alter table public.work enable row level security;
alter table public.inbox enable row level security;
alter table public.proposals enable row level security;
-- Supabase gives a new table to the API roles whole; start from nothing. They only read: functions write.
revoke all on public.connections, public.activity, public.work, public.inbox, public.proposals from anon, authenticated;
revoke all on sequence public.activity_id_seq from anon, authenticated;
grant select on public.connections, public.activity, public.work, public.inbox, public.proposals to authenticated;
-- A person sees their own connections; their AI sees them too, but only while it's connected itself.
create policy connections_own on public.connections for select to authenticated
  using (user_id = (select auth.uid()) and (not (select public.is_ai()) or (select public.ai_conn()) is not null));

-- Whether the caller reads a row of Space sid's log, written at `written` in whose log: they may read the Space, and
-- the row is their own or was written since they joined (an AI goes by its person's join). Someone who joins never
-- reads what came before, which can name ideas deleted since (a Space shared after its owner's AIs worked in it).
-- security definer so it reads members past their row-level security. Never raises: the rule below calls it.
create function public.log_readable(sid text, whose uuid, written timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.ai_can_see(sid) and (whose = (select auth.uid()) or exists (select 1 from public.members m
    where m.space_id = sid and m.user_id = (select auth.uid()) and m.joined_at <= written))
$$;
create policy activity_read on public.activity for select to authenticated
  using ((space_id is not null and public.log_readable(space_id, user_id, at))
    or (space_id is null and user_id = (select auth.uid()) and not (select public.is_ai())));
-- A task's holder: whoever may read its Space. An inbox: its person all of it, and each of their AIs (while connected)
-- what's addressed to it.
create policy work_read on public.work for select to authenticated using (public.ai_can_see(space_id));
create policy inbox_read on public.inbox for select to authenticated
  using (user_id = (select auth.uid()) and (not (select public.is_ai()) or to_conn = (select public.ai_conn())));
-- Suggestions: the person who decides, and the AI that made it (while connected, and only where it may still work: one
-- quotes what it's about).
create policy proposals_read on public.proposals for select to authenticated
  using (user_id = (select auth.uid()) and (not (select public.is_ai())
    or (conn_id = (select public.ai_conn()) and public.ai_can_see(space_id))));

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
-- the rules above don't reach it. And a Space shared again starts closed to AIs: one that was open to them, then became
-- its owner's alone, would otherwise let everyone's AIs in on whoever joins now, though the owner never chose that for
-- them. The owner chooses again. What it blanks of a deleted line now includes which AI wrote it.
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
  update public.blocks set kind = 'text', body = '', checked = 0, position = 0, created_at = null, edited_at = null, pinned = 0,
    author_conn = null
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
  update public.spaces set personal = false, shared_txid = pg_current_xact_id(), ai_allowed = false where id = sid;
  perform set_config('budge.sharing_personal', '', true);
end $$;

-- join_space() as before (20261221000001_whole_followups.sql), plus: an AI can't join, with any code (it's security
-- definer, so the rules above don't reach it), and the lines it blanks lose which AI wrote them.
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
  -- After it, not in it: clearing an author alone isn't stamped, and the delete itself must be, for phones to hear it.
  -- A blanked line is one with no created_at (every line an AI writes has one).
  update public.blocks b set author_conn = null
    where b.space_id = inv.space_id and b.deleted_at is not null and b.created_at is null and b.author_conn is not null;
  insert into public.members (space_id, user_id, role, display_name)
  values (inv.space_id, auth.uid(), 'editor', left(coalesce(name, ''), 80));
  update public.invites set used_by = auth.uid(), used_at = now() where code = invite_code;
  return inv.space_id;
end $$;

-- ── Who may call what ───────────────────────────────────────────────────────────────────────────────────────────

revoke execute on function public.is_ai(), public.ai_conn(), public.ai_can_see(text), public.not_ai(), public.me_conn(),
  public.guard_activity(), public.connect_ai(text, text, text), public.rename_ai(uuid, text), public.disconnect_ai(uuid),
  public.set_ai_allowed(text, boolean), public.log_readable(text, uuid, timestamptz), public.actor_name(uuid, uuid, text),
  public.log(uuid, text, text, uuid, uuid, text, text, jsonb), public.task_row(text, text),
  public.task_work(public.folders), public.can_work(text, uuid, uuid), public.drop_holds(), public.expire_claims(),
  public.ai_claim(text, text), public.ai_release(text, text, text), public.ai_hand_off(text, text, uuid, text),
  public.ai_ping(text, uuid, text, text), public.ai_mark_read(uuid), public.ai_mark_done(uuid),
  public.ai_log_task(text, text, text[], text, jsonb), public.ai_add_note(text, text, text),
  public.add_note_line(public.folders, uuid, text), public.check_pace(uuid, bigint), public.row_print(jsonb),
  public.last_print(uuid, text, text, text), public.keep_author(), public.undo_ai(bigint), public.live_prints(text, text, text),
  public.check_time(jsonb), public.time_after(jsonb, jsonb), public.target_row(text, text, text),
  public.idea_done(text, text), public.check_change(jsonb), public.idea_name(text),
  public.end_proposal(uuid, text, text), public.base_holds(public.proposals, jsonb), public.still_holds(public.proposals),
  public.apply_change(text, text, jsonb), public.stale_proposals(), public.ai_propose_edit(text, jsonb, text, text),
  public.approve_proposal(uuid), public.decline_proposal(uuid, text), public.send_copies(text[], text, uuid[]), public.keep_copies(),
  public.live_since(), public.set_good_at(uuid, text), public.seen_spaces(), public.said(text, uuid, text),
  public.title_by(text, text, timestamptz), public.task_item(public.live_tasks), public.handed_off(public.inbox),
  public.inbox_item(public.inbox), public.proposal_item(public.proposals), public.ai_spaces(), public.ai_who_is_here(),
  public.ai_check_inbox(), public.ai_whats_next(integer), public.ai_find(text, text, text, integer), public.ai_get_task(text, text),
  public.needs_you()
  from public, anon, authenticated;
-- The rules above call these as the caller.
grant execute on function public.is_ai(), public.ai_conn(), public.ai_can_see(text),
  public.log_readable(text, uuid, timestamptz) to authenticated;
-- A person's own (each refuses an AI).
grant execute on function public.connect_ai(text, text, text), public.rename_ai(uuid, text), public.disconnect_ai(uuid),
  public.set_ai_allowed(text, boolean), public.undo_ai(bigint), public.approve_proposal(uuid),
  public.decline_proposal(uuid, text), public.set_good_at(uuid, text), public.needs_you() to authenticated;
-- What an AI works through (a person's session may use them too, as themself).
grant execute on function public.ai_claim(text, text), public.ai_release(text, text, text),
  public.ai_hand_off(text, text, uuid, text), public.ai_ping(text, uuid, text, text), public.ai_mark_read(uuid),
  public.ai_mark_done(uuid), public.ai_log_task(text, text, text[], text, jsonb), public.ai_add_note(text, text, text),
  public.ai_spaces(), public.ai_who_is_here(), public.ai_check_inbox(), public.ai_whats_next(integer),
  public.ai_find(text, text, text, integer), public.ai_get_task(text, text)
  to authenticated;
-- An AI's alone (a person changes things directly).
grant execute on function public.ai_propose_edit(text, jsonb, text, text) to authenticated;
