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
create index activity_conn on public.activity (actor_conn);
-- What an AI added lately (check_pace), and what was done on an idea (last_print).
create index activity_adds on public.activity (actor_conn, at) where action in ('log_task', 'add_note', 'ping');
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

-- Cuts an AI off: its connection is marked revoked, so from now on it reads nothing and does nothing, even with a token
-- that hasn't run out yet, and the person's log says so. Every task it held is left with nobody on it, so nothing waits
-- on an AI that's gone. The row stays, so the log still names it. Disconnecting one that already is changes nothing.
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
-- holder. Read by whoever may read its Space; only the functions below write it.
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
-- else "Someone". Internal.
create function public.actor_name(u uuid, c uuid, sid text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    case when c is not null then (select x.name from public.connections x where x.id = c)
      else (select nullif(btrim(m.display_name), '') from public.members m where m.space_id = sid and m.user_id = u) end,
    'Someone')
$$;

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
-- which: picking one for them would let someone else's edit choose where an AI acts and what it logs. Internal:
-- every function that works on a task asks this first.
create function public.task_row(folder_id text, space text default null) returns public.folders
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  f public.folders;
begin
  select * into strict f from public.folders r
    where r.id = task_row.folder_id and (task_row.space is null or r.space_id = task_row.space)
      and r.deleted_at is null and public.ai_can_see(r.space_id);
  return f;
exception
  when no_data_found then raise exception 'no such idea' using errcode = 'P0002';
  when too_many_rows then raise exception 'this idea is in more than one Space, so say which' using errcode = '22023';
end $$;

-- The work row of idea f, locked for this call: the one it has in its Space, else a new one (open, nobody on it).
-- A work row never moves to another Space, even when its idea does. Everyone in a Space reads its work rows, so a row
-- carried out of someone's own Space would show the others who held the task there, since when and until when; and
-- anyone can give an idea of their own any id, so an idea elsewhere with this one's id proves nothing. The row left
-- behind is freed by drop_holds. Internal.
create function public.task_work(f public.folders) returns public.work
language plpgsql security definer set search_path = '' as $$
declare
  w public.work;
begin
  select * into w from public.work x where x.space_id = f.space_id and x.folder_id = f.id for update;
  if found then return w; end if;
  insert into public.work (space_id, folder_id, state) values (f.space_id, f.id, 'open') on conflict do nothing;
  select * into w from public.work x where x.space_id = f.space_id and x.folder_id = f.id for update;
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
-- take what someone holds, and a handoff waits with no end. Each is open with nobody on it, logged in its Space (in
-- its owner's log if the holder's account is gone). Every call runs this (through expire_claims), so a hold outlives
-- its holder's right to work there only until the next call by anyone; it reads only what's held (work_held). Tasks
-- are locked in key order, as expire_claims locks them, so two calls never wait on each other in a circle. Internal.
create function public.drop_holds() returns void
language plpgsql security definer set search_path = '' as $$
declare
  w public.work;
  able boolean;
begin
  for w in select * from public.work x
      where x.state in ('claimed', 'waiting') and (not public.can_work(x.space_id, x.holder_user, x.holder_conn)
        or not exists (select 1 from public.folders d where d.space_id = x.space_id and d.id = x.folder_id and d.deleted_at is null))
      order by x.space_id, x.folder_id for update loop
    able := public.can_work(w.space_id, w.holder_user, w.holder_conn); -- then it's the idea that left
    update public.work x set state = 'open', holder_user = null, holder_conn = null, claim_expires_at = null,
      since = now(), updated_at = now()
      where x.space_id = w.space_id and x.folder_id = w.folder_id;
    perform public.log(w.holder_user, w.space_id, w.folder_id, null, null, 'dropped',
      public.actor_name(w.holder_user, w.holder_conn, w.space_id)
        || case when able then ' can''t work here any more: the idea left this Space, so nobody is on this'
          else ' can''t work here any more, so nobody is on this' end,
      jsonb_build_object('user', w.holder_user, 'connection', w.holder_conn));
  end loop;
end $$;

-- Claims that ran out drop back to open, with nobody on them, each logged in its Space ("Claude's claim ran out").
-- Nothing runs on a timer: every function an AI works through calls this first, so a claim is gone by the time anyone
-- looks. Then frees every hold nobody can work on any more (drop_holds). Tasks are locked in key order, so calls
-- running at once queue rather than deadlock. Internal.
create function public.expire_claims() returns void
language plpgsql security definer set search_path = '' as $$
declare
  w public.work;
begin
  for w in select * from public.work x where x.state = 'claimed' and x.claim_expires_at <= now()
      order by x.space_id, x.folder_id for update loop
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
    jsonb_build_object('inbox_id', item, 'to_conn', ai_hand_off.to_conn));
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
  perform public.check_pace(c);
  if ai_ping.folder_id is not null then f := public.task_row(ai_ping.folder_id, ai_ping.space); end if;
  insert into public.inbox (user_id, to_conn, from_user, from_conn, space_id, folder_id, message)
    values (auth.uid(), ai_ping.to_conn, auth.uid(), c, f.space_id, f.id, m)
    returning id into item;
  perform public.log(auth.uid(), f.space_id, f.id, auth.uid(), c, 'ping',
    'pinged ' || public.actor_name(auth.uid(), ai_ping.to_conn, f.space_id), jsonb_build_object('inbox_id', item));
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

-- keep_history() as before (20261221000001_whole_followups.sql), plus: a row whose Space is being deleted keeps none.
-- Deleting a Space (or its owner's account) also unassigns the times and check-ins in it as its members go, which is an
-- update of rows whose Space is already gone; history for it has nowhere to be, and trying stopped the deletion.
create or replace function public.keep_history() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('budge.sharing_personal', true) is not distinct from old.space_id
     or current_setting('budge.blanking', true) is not distinct from old.space_id then
    return new;
  end if;
  -- Only when someone else's edit is replaced; your own edits in a row don't pile up history.
  if old.updated_by is distinct from auth.uid() and exists (select 1 from public.spaces s where s.id = old.space_id) then
    insert into public.history (space_id, tbl, row_id, old, replaced_by)
    values (old.space_id, tg_table_name, old.id, to_jsonb(old), auth.uid());
  end if;
  return new;
end $$;

-- Refuses AI c when it has added 300 things (tasks, notes, pings) in the last hour. An AI has its own token and can
-- call these functions as fast as it likes, and what it adds is sent to every phone in the Space, so only the database
-- can hold it back. A person (c null) has no limit. Two calls at once may slip past it by one or two. Internal.
create function public.check_pace(c uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if c is not null and (select count(*) from public.activity a where a.actor_conn = c
      and a.action in ('log_task', 'add_note', 'ping') and a.at > now() - interval '1 hour') >= 300 then
    raise exception 'that''s a lot at once: wait a little and try again' using errcode = 'P0001';
  end if;
end $$;

-- A row's fingerprint, by what it says: the row without when it was opened (touched_at, which a phone changes just by
-- opening an idea) and without its stamp. Nulls are left out, so a column added later changes none that doesn't use
-- it. Whatever an AI writes, its log row records, in ref->'prints', as {"<table>:<id>": fingerprint} (a placement goes
-- by its idea's id); while a row's fingerprint is still that one, nobody has changed it. Internal.
create function public.row_print(r jsonb) returns text
language sql immutable set search_path = '' as $$
  select md5(jsonb_strip_nulls(r - array['touched_at', 'created_by', 'updated_by', 'updated_at', 'txid'])::text)
$$;

-- The latest fingerprint AI c recorded for a row (key "<table>:<id>") of idea fid in Space sid; null if it never wrote
-- that row. Internal.
create function public.last_print(c uuid, sid text, fid text, key text) returns text
language sql stable security definer set search_path = '' as $$
  select a.ref->'prints'->>last_print.key from public.activity a
    where a.space_id = sid and a.folder_id = fid and a.actor_conn = c and a.ref->'prints' ? last_print.key
    order by a.id desc limit 1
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
  perform public.check_pace(c);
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
    jsonb_build_object('block_id', b.id, 'space_id', f.space_id, 'txid', b.txid::text,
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

-- Logs a task: a new idea in Space `space` (null: the person's unsorted Space, for ideas in no Space), with a line to
-- tick off for each point, then the note, and maybe a time: {recur: "once", date} or {recur: "weekly", days}, with
-- start_minute and duration_minutes if it has them. Every row is the one a phone writes for a new idea, so phones take
-- it like any other; only the lines say which AI wrote them. A time a phone would never write is refused here, since
-- the tables would take it and a phone could then not show it. A task holds at most 200 points and 100,000 characters:
-- it's sent whole to every phone in the Space, and enough huge ones would stop them all pulling. Returns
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
  days text := '';
  date text;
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
  if s is not null then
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
      -- Asked in steps: a value that isn't an array has no elements to look at.
      if jsonb_typeof(s->'days') = 'array' and not s ? 'date' then
        if not exists (select 1 from jsonb_array_elements(s->'days') d (v) where jsonb_typeof(d.v) <> 'number' or d.v::text !~ '^[0-6]$') then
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
  end if;
  if ai_log_task.space is null then
    select x.id into sid from public.spaces x where x.owner_id = auth.uid() and x.unsorted;
    if not found then raise exception 'keep a copy on Budge''s server is off' using errcode = 'P0001'; end if;
  else
    sid := ai_log_task.space;
  end if;
  if not public.ai_can_see(sid) then raise exception 'you can''t work in that Space' using errcode = '42501'; end if;
  select x.unsorted into loose from public.spaces x where x.id = sid;
  perform public.check_pace(c);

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
      values (sid, encode(extensions.gen_random_bytes(12), 'hex'), f.id, s->>'recur', days, date, (s->>'start_minute')::integer,
        (s->>'duration_minutes')::integer, null, null, null, null)
      returning id into sched;
  end if;
  -- A phone keeps an idea in no Space without a placement, and one in a Space with its person's own.
  if not loose then insert into public.placements (owner_id, space_id, folder_id) values (auth.uid(), sid, f.id); end if;
  perform public.task_work(f);
  select jsonb_object_agg(x.k, public.row_print(x.r)) into prints from (
    select 'folders:' || r.id, to_jsonb(r) from public.folders r where r.space_id = sid and r.id = f.id
    union all select 'blocks:' || r.id, to_jsonb(r) from public.blocks r where r.space_id = sid and r.folder_id = f.id
    union all select 'schedules:' || r.id, to_jsonb(r) from public.schedules r where r.space_id = sid and r.folder_id = f.id
    union all select 'placements:' || r.folder_id, to_jsonb(r) from public.placements r
      where r.owner_id = auth.uid() and r.space_id = sid and r.folder_id = f.id) x (k, r);
  perform public.log(auth.uid(), sid, f.id, auth.uid(), c, 'log_task', 'logged this',
    jsonb_build_object('folder_id', f.id, 'space_id', sid, 'block_ids', to_jsonb(ids), 'schedule_id', sched, 'txid', f.txid::text,
      'prints', prints));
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
-- The idea is locked first, then what's in it, deleted rows too (one could be coming back), in the order phones write
-- them; adding to an idea needs its row, so a new line waits as well. Only then is anything checked.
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
    if exists (select 1 from jsonb_array_elements_text(a.ref->'block_ids') l (id) where not exists (
          select 1 from public.blocks x where x.space_id = sid and x.id = l.id and x.deleted_at is null))
       or (a.ref->>'schedule_id' is not null and not exists (select 1 from public.schedules x
          where x.space_id = sid and x.id = a.ref->>'schedule_id' and x.deleted_at is null))
       or (a.ref->'prints' ? ('placements:' || fid) and not exists (select 1 from public.placements x
          where x.owner_id = auth.uid() and x.space_id = sid and x.folder_id = fid and x.deleted_at is null)) then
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

-- ── Who reads and writes the new tables ─────────────────────────────────────────────────────────────────────────

alter table public.connections enable row level security;
alter table public.activity enable row level security;
alter table public.work enable row level security;
alter table public.inbox enable row level security;
-- Supabase gives a new table to the API roles whole; start from nothing. They only read: functions write.
revoke all on public.connections, public.activity, public.work, public.inbox from anon, authenticated;
revoke all on sequence public.activity_id_seq from anon, authenticated;
grant select on public.connections, public.activity, public.work, public.inbox to authenticated;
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
  public.add_note_line(public.folders, uuid, text), public.check_pace(uuid), public.row_print(jsonb),
  public.last_print(uuid, text, text, text), public.keep_author(), public.undo_ai(bigint)
  from public, anon, authenticated;
-- The rules above call these as the caller.
grant execute on function public.is_ai(), public.ai_conn(), public.ai_can_see(text),
  public.log_readable(text, uuid, timestamptz) to authenticated;
-- A person's own (each refuses an AI).
grant execute on function public.connect_ai(text, text, text), public.rename_ai(uuid, text), public.disconnect_ai(uuid),
  public.set_ai_allowed(text, boolean), public.undo_ai(bigint) to authenticated;
-- What an AI works through (a person's session may use them too, as themself).
grant execute on function public.ai_claim(text, text), public.ai_release(text, text, text),
  public.ai_hand_off(text, text, uuid, text), public.ai_ping(text, uuid, text, text), public.ai_mark_read(uuid),
  public.ai_mark_done(uuid), public.ai_log_task(text, text, text[], text, jsonb), public.ai_add_note(text, text, text)
  to authenticated;
