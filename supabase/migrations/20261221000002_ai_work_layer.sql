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
-- Work follows an idea its person files. From one Space of their own to another, whoever is on it and what's suggested go
-- along; neither ever goes into a Space they share, or out of one. What's in someone's inbox about it goes along wherever
-- the idea does. All of that only where the idea itself went: one that merely has its id isn't enough.
--
-- An AI's words stay the AI's. A phone sends rows again, in another Space or after the first is gone, and can't say who
-- wrote them; so what an AI wrote is remembered by its id, and marked again when it comes back. Only an AI's words are
-- remembered so, as a hash, and only while its Space is there, or for 30 days more if others were in it: turning
-- whole-Budge sync off, or deleting the account, leaves none of what only the person could see. It clears their private
-- messages too.
--
-- Adding freely. An AI logs a task and adds a note without asking. Each line, and each title, says that an AI wrote it,
-- and which, wherever the idea goes; each addition is in the log, and the person can undo it from there.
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

-- Who did what, a person or one of their AIs, for the Station. Append-only, never editable by anyone (guard_activity
-- says what little sharing a Space in place takes out). A row in a Space is read by whoever may read that Space (its
-- members, and AIs where they may); a row in no Space (an AI disconnected) is its person's own, and no AI reads it. Only
-- functions write here.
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
-- One thing else changes it: sharing a Space in place (share_personal, which alone says that it's doing so), and only in
-- that Space's rows, by taking out fingerprints (ref->'prints') and the end of what a 'release' says. Who, what and when stay.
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
  if tg_op = 'UPDATE' and old.space_id is not null and current_setting('budge.sharing_personal', true) = old.space_id
     and to_jsonb(new) - '{ref,summary}'::text[] = to_jsonb(old) - '{ref,summary}'::text[] and new.ref is not distinct from old.ref - 'prints'
     and (new.summary = old.summary or old.action = 'release' and starts_with(old.summary, new.summary)) then
    return new;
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
-- Nothing, or only blanks of any kind (what a phone's keyboard or a paste can hold), clears it. An AI can't say this of
-- itself or another: it could pull work to itself, or push it away.
create function public.set_good_at(conn uuid, words text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  w text := nullif(btrim(words, E' \t\n\x0b\f\r\u0085\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u200b\u2028\u2029\u202f\u205f\u3000\ufeff'), '');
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
-- ran out, then the holds nobody can work on any more, its own now among them, in every Space the person is in), so it
-- locks them in the same order as every call; freeing its holds alone, in another order, could leave it and a call
-- waiting on each other.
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
-- makes one), in each Space it was worked on in: a row moves with its idea only between one person's own Spaces
-- (follow_ideas). Holder is an actor: holder_user with holder_conn is that person's AI, holder_user alone is the
-- person, neither is nobody. A claim runs out at claim_expires_at; a person's never does, and a handoff waits on its
-- receiver with no end until they claim it. expired_at says the last claim ran out (until it's claimed again). since is
-- when it took its current state and holder. Whether a task is done is its idea's to say (completed_at): phones finish
-- ideas and bring them back knowing nothing of this table, so a row here can lag behind until the next call by anyone
-- who sees it (drop_holds). Read by whoever may read its Space; only the functions below write it.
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
-- it. A message about an idea names it, and its Space. handed_off says it came with a task handed over, rather than
-- being a ping. about_shared says it was written about an idea in a shared Space, wherever that is now (note_shared);
-- any other is private, and goes when its person turns whole-Budge sync off (forget_private). Only the functions below
-- write here, and nothing else deletes an item but its account, or its Space, going.
create table public.inbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  to_conn uuid references public.connections (id) on delete cascade,
  from_user uuid,
  from_conn uuid references public.connections (id) on delete set null,
  space_id text references public.spaces (id) on delete cascade,
  folder_id text,
  message text not null check (length(message) between 1 and 2000),
  handed_off boolean not null default false,
  about_shared boolean not null default false,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  done_at timestamptz
);
create index inbox_user on public.inbox (user_id, created_at);
create index inbox_to on public.inbox (to_conn);
create index inbox_from on public.inbox (from_conn);
create index inbox_space on public.inbox (space_id);
-- What's still to do about an idea (follow_ideas).
create index inbox_idea on public.inbox (space_id, folder_id) where done_at is null;

-- Settles about_shared as an item, or a suggestion, is written.
create function public.note_shared() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.about_shared := exists (select 1 from public.spaces s where s.id = new.space_id and not s.personal);
  return new;
end $$;
create trigger note_shared before insert on public.inbox for each row execute function public.note_shared();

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

-- The live row of idea folder_id that the caller may see (an AI only in a Space it may work in). In Space `space` if it's
-- given; if not, only in a Space of the caller's own. One that's live only in a shared Space must be named with it: an
-- idea's id outlives its move, so an AI that knew it as its person's alone would put what's meant for them where others
-- read it, and nothing on the server need be left to say it was ever theirs (sync turned off, or the Space deleted).
-- Every list says each idea's Space. But if the caller had one with that id that was deleted, and didn't go there
-- (moved_to), it's no such idea: the shared one is another. And an id is its phone's to choose, so one can be live in two of
-- their own Spaces (a move half pulled): then the caller must say which. Internal: every function that works on a task
-- asks this first.
create function public.task_row(folder_id text, space text default null) returns public.folders
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  f public.folders;
  homes text[];
begin
  select r.* into strict f from public.folders r join public.spaces s on s.id = r.space_id
    where r.id = task_row.folder_id and r.deleted_at is null and public.ai_can_see(r.space_id)
      and case when task_row.space is null then s.personal and s.owner_id = auth.uid() else r.space_id = task_row.space end;
  return f;
exception
  when no_data_found then
    if task_row.space is null and exists (select 1 from public.folders r where r.id = task_row.folder_id and r.deleted_at is null
        and public.ai_can_see(r.space_id)) then
      homes := public.own_spaces(auth.uid());
      if not exists (select 1 from public.folders r where r.id = task_row.folder_id and r.space_id = any (homes))
         or exists (select 1 from public.folders r cross join lateral public.moved_to(auth.uid(), r.space_id, r.id) m
           where r.id = task_row.folder_id and r.space_id = any (homes) and m.idea = r.id and public.ai_can_see(m.space)) then
        raise exception 'this idea is in a shared Space: look it up again and name its Space' using errcode = '22023';
      end if;
    end if;
    raise exception 'no such idea' using errcode = 'P0002';
  when too_many_rows then raise exception 'this idea is in more than one Space, so say which' using errcode = '22023';
end $$;

-- Whether idea fid in Space sid is done: live there, and marked done. Internal.
create function public.idea_done(sid text, fid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.folders x where x.space_id = sid and x.id = fid and x.deleted_at is null and x.completed_at is not null)
$$;

-- The work row of idea f, locked for this call: the one it has in its Space, else a new one (open, nobody on it).
-- A work row never moves into a shared Space, or out of one, even when its idea does (between one person's own, see
-- follow_ideas). Everyone in a Space reads its work rows, so a row carried out of someone's own Space would show the
-- others who held the task there, since when and until when; and anyone can give an idea of their own any id, so an idea
-- elsewhere with this one's id proves nothing. The row left behind is freed by drop_holds.
-- Its state is done when the idea is, and a row left done by an idea since brought back is open again. The idea is asked
-- once the row is locked, not taken from f: an approval this call waited for may have just marked it done.
-- The person can file ideas while the call runs. What someone holds on one filed since the call began goes along first
-- (follow_ideas), or the task would look free here; and if it's f itself that went, this is refused. Internal.
create function public.task_work(f public.folders) returns public.work
language plpgsql security definer set search_path = '' as $$
declare
  w public.work;
begin
  if exists (select 1 from public.work x join public.spaces s on s.id = x.space_id and s.personal and s.owner_id = auth.uid()
      where x.state in ('claimed', 'waiting') and not exists (select 1 from public.folders d
        where d.space_id = x.space_id and d.id = x.folder_id and d.deleted_at is null)) then
    perform public.follow_ideas(auth.uid());
  end if;
  select * into w from public.work x where x.space_id = f.space_id and x.folder_id = f.id for update;
  if not found then
    insert into public.work (space_id, folder_id, state) values (f.space_id, f.id, 'open') on conflict do nothing;
    select * into w from public.work x where x.space_id = f.space_id and x.folder_id = f.id for update;
  end if;
  if not exists (select 1 from public.folders d where d.space_id = f.space_id and d.id = f.id and d.deleted_at is null) then
    raise exception 'this idea was just moved or deleted: look it up again' using errcode = 'P0002';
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

-- Puts right, in Spaces `mine` (those the caller can see), whatever is no longer so. What's in other Spaces is left to
-- whoever sees them: nobody is shown it before then.
-- First, each work row says done if its idea is, and one left done by an idea since brought back is open again, with
-- nobody on it, since now: phones finish ideas and bring them back knowing nothing of this table, so now, when it's
-- noticed, is when its 24 hours with nobody start.
-- Then it frees every hold whose holder can't work in its Space any more: an AI that was disconnected, or whose Space was
-- closed to AIs (its owner turned them off, or it was shared again, which closes it); a person, or an AI's person,
-- who left the Space, was removed, or whose account is gone. And every hold on an idea that left its Space (moved to
-- another, or deleted): its row there is no longer live. Nothing else would ever free such a task: nobody else may
-- take what someone holds, and a handoff waits with no end. And every hold on an idea that's done. Each is left open
-- (or done, if its idea is) with nobody on it, logged in its Space (in its owner's log if the holder's account is
-- gone). Every call runs this (through expire_claims), so a hold outlives its holder's right to work there only until
-- the next call by anyone there; it reads only what's held (work_held). Tasks are locked in key order, as expire_claims
-- locks them, so two calls never wait on each other in a circle. Waiting for a task's lock can take a while, and what was
-- true when the sweep looked may not be by then (the idea was brought back, say): so each is looked at again once it's
-- locked, and left alone if nothing is wrong with it any more.
-- So is a hold, or a suggestion, whose idea its person filed while this call was running, after follow_ideas looked: it
-- goes along at the next call (moved_to), rather than being dropped here.
-- Then, the same way, it ends every suggestion still waiting that has nothing left to wait for: withdrawn when its AI
-- can't work in its Space any more, so nothing from an AI that was shut out waits on a person; out of date when its idea
-- is no longer live there (a line or a time can be left as it was when its idea goes, and then nothing else ends what
-- was suggested about it). The caller's own, too, in a Space they've left: they're the only ones who'd be shown it.
-- Internal.
create function public.drop_holds(mine text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  w public.work;
  able boolean;
  here boolean; -- the idea is live there
  done boolean;
  p record;
  went record;
begin
  for w in select x.* from public.work x join public.folders f on f.space_id = x.space_id and f.id = x.folder_id
      where x.space_id = any (mine) and f.deleted_at is null
        and ((x.state = 'open' and f.completed_at is not null) or (x.state = 'done' and f.completed_at is null))
      order by x.space_id, x.folder_id for update of x loop
    done := public.idea_done(w.space_id, w.folder_id);
    if done = (w.state = 'done') then continue; end if;
    update public.work x set state = case when done then 'done' else 'open' end, expired_at = null, since = now(), updated_at = now()
      where x.space_id = w.space_id and x.folder_id = w.folder_id;
  end loop;
  for w in select * from public.work x
      where x.space_id = any (mine) and x.state in ('claimed', 'waiting') and (public.idea_done(x.space_id, x.folder_id)
        or not public.can_work(x.space_id, x.holder_user, x.holder_conn)
        or not exists (select 1 from public.folders d where d.space_id = x.space_id and d.id = x.folder_id and d.deleted_at is null))
      order by x.space_id, x.folder_id for update loop
    done := public.idea_done(w.space_id, w.folder_id);
    able := public.can_work(w.space_id, w.holder_user, w.holder_conn);
    here := exists (select 1 from public.folders d where d.space_id = w.space_id and d.id = w.folder_id and d.deleted_at is null);
    if able and here and not done then continue; end if;
    if able and not here then
      select * into went from public.moved_to((select s.owner_id from public.spaces s where s.id = w.space_id), w.space_id, w.folder_id);
      -- (Unless someone is on it there already: then that one stands, and this one ends.)
      if went.own and not exists (select 1 from public.work x where x.space_id = went.space and x.folder_id = went.idea
          and x.state in ('claimed', 'waiting')) then
        continue;
      end if;
    end if;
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
  for p in select * from public.proposals x where x.status = 'pending' and (x.space_id = any (mine) or x.user_id = auth.uid())
        and (not public.can_work(x.space_id, x.user_id, x.conn_id)
        or not exists (select 1 from public.folders d where d.space_id = x.space_id and d.id = x.folder_id and d.deleted_at is null))
      order by x.id for update loop
    able := public.can_work(p.space_id, p.user_id, p.conn_id);
    here := exists (select 1 from public.folders d where d.space_id = p.space_id and d.id = p.folder_id and d.deleted_at is null);
    if able and (here or (select m.own from public.moved_to(p.user_id, p.space_id, p.folder_id) m)) then continue; end if;
    if able then
      perform public.end_proposal(p.id, 'stale', public.out_of_date());
    else
      perform public.end_proposal(p.id, 'withdrawn');
      perform public.log(p.user_id, p.space_id, p.folder_id, null, null, 'withdraw',
        public.actor_name(p.user_id, p.conn_id, p.space_id) || ' can''t work here any more, so its suggestion was withdrawn',
        jsonb_build_object('proposal_id', p.id, 'connection', p.conn_id));
    end if;
  end loop;
end $$;

-- Claims that ran out, in the Spaces the caller can see, drop back to open, with nobody on them, each logged in its Space
-- ("Claude's claim ran out"). Nothing runs on a timer: every function an AI works through calls this first, so a claim is
-- gone by the time anyone looks. Before that, work goes along with what the person filed (follow_ideas); after it, every
-- hold nobody can work on any more is freed (drop_holds), and every one on an idea that's done, whose claim is left to
-- it even if it ran out: what's done isn't open. Tasks are locked in key order, so calls running at once queue rather
-- than deadlock. Last, what's remembered of a Space that went 30 days ago is forgotten (forget_old). Internal.
create function public.expire_claims() returns void
language plpgsql security definer set search_path = '' as $$
declare
  mine constant text[] := public.seen_spaces();
  w public.work;
begin
  perform public.follow_ideas(auth.uid());
  for w in select * from public.work x where x.space_id = any (mine) and x.state = 'claimed' and x.claim_expires_at <= now()
      and not public.idea_done(x.space_id, x.folder_id) order by x.space_id, x.folder_id for update loop
    update public.work x set state = 'open', holder_user = null, holder_conn = null, claim_expires_at = null,
      expired_at = now(), since = now(), updated_at = now()
      where x.space_id = w.space_id and x.folder_id = w.folder_id;
    perform public.log(w.holder_user, w.space_id, w.folder_id, null, null, 'claim_ran_out',
      public.actor_name(w.holder_user, w.holder_conn, w.space_id) || '''s claim ran out',
      jsonb_build_object('connection', w.holder_conn));
  end loop;
  perform public.drop_holds(mine);
  perform public.forget_old();
end $$;

-- The functions an AI works through, and a person's own session too (then the actor is the person). Each one, in
-- order: notes who's asking (me_conn, which refuses an AI that's cut off, and takes its connection's lock first),
-- drops claims that ran out, finds the idea as the caller may see it, then locks its work row. None is stable (each
-- writes), and none deletes anything of anyone's.

-- Claims idea folder_id (in Space `space`, which must be said unless it's in just one of the caller's own: task_row)
-- for the caller, for 30 minutes (a person's claim has no end), and returns its work row. Claiming what you hold renews
-- it, from now, and isn't logged. Refused while anyone else holds it: a live claim, a person's, or a handoff waiting on
-- someone else. But a person may take over what one of their own AIs holds: the AIs work for them. An AI with 1,000
-- rows in the log from the last hour is refused: claiming and letting go in a loop would fill the log its Space reads.
-- Only claiming is: refused to let go, it would keep the task from everyone else.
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
  insert into public.inbox (user_id, to_conn, from_user, from_conn, space_id, folder_id, message, handed_off)
    values (auth.uid(), ai_hand_off.to_conn, auth.uid(), c, w.space_id, w.folder_id, m, true)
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
--     what's in a Space goes with it, and then nothing says any more what was in it, or who. (Work about an idea that
--     was filed elsewhere, while it was that person's own, goes along first: follow_ideas. If it can't, for a reason that
--     would have the phone drop its write, that's let go too. A message about an idea there that was written while the
--     idea was in a shared Space stays, about no idea now: it isn't private, see inbox.)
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
    if old.personal then
      begin
        perform public.follow_ideas(old.owner_id);
      exception when data_exception or integrity_constraint_violation or syntax_error_or_access_rule_violation then
        null;
      end;
      update public.inbox n set space_id = null, folder_id = null where n.space_id = old.id and n.about_shared;
    end if;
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
-- along. A deleted copy keeps its own; and it keeps its deleted_at if it's deleted again, or it would look as if it went
-- wherever the idea went then.
alter table public.folders add column live_since timestamptz;

-- Keeps live_since true, whatever a write says, and the deleted_at of a copy that's deleted already. That happens: a phone
-- that takes an idea through a Space on its way elsewhere deletes it there too, though it went from there long ago
-- (push_batch's tombstone looks at nothing but the id). The row is stamped all the same, so phones hear of it again.
-- Back since, and deleted once more, it has the new time. (Triggers run in name order, so all this is settled before
-- stamp() looks at what changed.)
create function public.live_since() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.deleted_at is not null and new.deleted_at is not null then new.deleted_at := old.deleted_at; end if;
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

-- What an AI wrote says so in its own row, for everyone who can read it: author_ai, and author_conn, which one (null once
-- its connection is gone, with its person's account: then it's still an AI's). On a line, that's the line, and it stays
-- the AI's however a person edits it. On an idea, it's its title, until a person gives it another. Phones pull both with
-- the row and ignore them until they know them, and never send them.
alter table public.blocks add column author_conn uuid references public.connections (id) on delete set null,
  add column author_ai boolean not null default false;
alter table public.folders add column author_conn uuid references public.connections (id) on delete set null,
  add column author_ai boolean not null default false;
create index blocks_author on public.blocks (author_conn) where author_conn is not null;
create index folders_author on public.folders (author_conn) where author_conn is not null;
-- What an AI wrote, by when it was made, for an idea that's parted (keep_author_known): these hold only that.
create index blocks_ai_made on public.blocks (created_at) where author_ai;
create index folders_ai_made on public.folders (created_at) where author_ai;

-- Keeps that true: only the functions below say that an AI wrote something. People may write every column of a line or an
-- idea, so without this anyone could pass their words off as an AI's, or take the label off an AI's. What a caller sends
-- for it is ignored rather than refused, so no write that worked before can fail; nothing else in the row is touched. A
-- function that runs as the tables' owner, and a connection's deletion clearing it, pass. Not security definer: it
-- must see who is really writing.
create function public.keep_author() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.author_ai := false;
      new.author_conn := null;
    else
      new.author_ai := old.author_ai;
      new.author_conn := old.author_conn;
      if tg_table_name = 'folders' then
        if new.title is distinct from old.title then
          new.author_ai := false;
          new.author_conn := null;
        end if;
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger keep_author before insert or update on public.blocks for each row execute function public.keep_author();
create trigger keep_author before insert or update on public.folders for each row execute function public.keep_author();

-- What AIs have written, remembered by the ids of its lines and titles, so that it's still known as theirs when it comes
-- back. A phone moves an idea by writing it anew, with the same ids, and sends what it has again when its person leaves a
-- Space or is removed, or when sharing stops; and it can't say who wrote what. By then the rows it came from can be gone,
-- with their Space.
-- One row for what an AI wrote (`words`, a hash of it), as the line or title it's in, the Space, and which AI; `since`
-- when it was first there, and `last` when that AI last wrote it there. Only an AI's words are ever here, never a
-- person's: what a person makes of an AI's line isn't, nor is one that says nothing.
-- It goes with its Space if that was one person's own: turning whole-Budge sync off leaves none of it. A shared Space's
-- stays for 30 days after the Space goes, since the phones that were in it may send their copies again (forget_old).
-- (No foreign keys to those, then: it can outlive the Space, and the connection. One that's gone is "An AI".)
-- This and the four tables below are internal: no API role may read or write them, or call what does.
create table public.ai_wrote (
  id bigint generated always as identity primary key,
  tbl text not null check (tbl in ('folders', 'blocks')),
  row_id text not null,
  words text not null,
  space_id text not null,
  conn_id uuid,
  since timestamptz not null default clock_timestamp(),
  last timestamptz not null default clock_timestamp(),
  unique nulls not distinct (tbl, row_id, words, space_id, conn_id)
);
create index ai_wrote_space on public.ai_wrote (space_id);

-- The lines an AI made, by id alone, and which AI. The server chose the id, so it's only ever that line's, whatever a
-- person has made of it since. But a parted idea's line has an id its phone made (src/logic/sync/keep.ts), which others
-- can work out: that one counts only for the person whose it is (`person`; null: anyone). `shared` says it has been in a
-- shared Space, so others may have it.
create table public.ai_made (
  row_id text not null,
  person uuid references auth.users (id) on delete cascade,
  conn_id uuid,
  shared boolean not null default false,
  unique nulls not distinct (row_id, person)
);
create index ai_made_conn on public.ai_made (conn_id);
create index ai_made_person on public.ai_made (person) where person is not null;

-- Who left a shared Space (or was in it when it went), and when. Their phones may send again what was there by then.
create table public.ai_left (
  space_id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  left_at timestamptz not null default clock_timestamp(),
  primary key (space_id, user_id)
);
create index ai_left_user on public.ai_left (user_id);

-- The shared Spaces that are gone, since when, and when to forget what's remembered of each (forget_old).
create table public.ai_gone (
  space_id text primary key,
  gone_at timestamptz not null default clock_timestamp(),
  forget_at timestamptz not null default clock_timestamp() + interval '30 days'
);
create index ai_gone_forget on public.ai_gone (forget_at);

-- Who left some Space with a copy of the very same words that had no mark: they may be sending their own.
create table public.ai_theirs (
  wrote_id bigint not null references public.ai_wrote (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (wrote_id, user_id)
);
create index ai_theirs_user on public.ai_theirs (user_id);

alter table public.ai_wrote enable row level security;
alter table public.ai_made enable row level security;
alter table public.ai_left enable row level security;
alter table public.ai_gone enable row level security;
alter table public.ai_theirs enable row level security;
revoke all on public.ai_wrote, public.ai_made, public.ai_left, public.ai_gone, public.ai_theirs from public, anon, authenticated;
revoke all on sequence public.ai_wrote_id_seq from public, anon, authenticated;

-- Remembers that AI c wrote `says` as the line or title rid, in Space sid. Internal: for the functions an AI writes
-- through, and remember_words.
create function public.ai_said(kind text, rid text, says text, sid text, c uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.ai_wrote (tbl, row_id, words, space_id, conn_id) select kind, rid, md5(says), sid, c where says <> ''
    on conflict (tbl, row_id, words, space_id, conn_id) do update set last = clock_timestamp()
$$;

-- Remembers that AI c made these lines, in Space sid, and what it wrote in them. Internal, as above.
create function public.ai_made_lines(ids text[], sid text, c uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.ai_made (row_id, conn_id, shared) select b.id, c, not s.personal
    from public.blocks b join public.spaces s on s.id = b.space_id where b.space_id = sid and b.id = any (ids)
    on conflict (row_id, person) do nothing;
  select public.ai_said('blocks', b.id, b.body, sid, c) from public.blocks b where b.space_id = sid and b.id = any (ids);
$$;

-- Whether person u was in Space sid at `at`, or later: in it now, or when they left it, or it went. (Ids are anyone's to
-- choose, so a Space made since with the same id as one that's gone isn't that one.) Internal.
create function public.was_in(u uuid, sid text, at timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.space_id = sid and m.user_id = u
      and not exists (select 1 from public.ai_gone g where g.space_id = sid and g.gone_at >= at))
    or exists (select 1 from public.ai_left l where l.space_id = sid and l.user_id = u and l.left_at >= at)
$$;

-- The line or title in a Space of person u's own that a parted one, rid, was, if an AI wrote it: a parted one has a new id,
-- 28 characters long where a phone's own are not, and says the same, made in the same millisecond. Internal.
create function public.ai_parted(u uuid, kind text, rid text, made_at bigint, says text, out was text, out conn uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  if kind = 'folders' then
    select x.id, x.author_conn into was, conn from public.folders x where x.created_at = made_at and x.author_ai and x.title = says and x.id <> rid
      and x.space_id = any (public.own_spaces(u)) limit 1;
  else
    select x.id, x.author_conn into was, conn from public.blocks x where x.created_at = made_at and x.author_ai and x.body = says and x.id <> rid
      and x.space_id = any (public.own_spaces(u)) limit 1;
  end if;
end $$;

-- Once a person has written a line or a title that's marked as an AI's (keep_author_known), remembers it where it is now.
-- Only what the AI wrote: if the person has changed it, nothing's remembered but, for a parted line, whose it is.
create function public.remember_words() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  kind constant text := tg_table_name; -- (as text: compared as the name it is, the index can't be used)
  says text;
  it text := new.id;
  m public.ai_made;
begin
  if tg_table_name = 'folders' then says := new.title; else says := new.body; end if;
  if length(new.id) = 28 and not exists (select 1 from public.ai_wrote x where x.tbl = kind and x.row_id = new.id) then
    it := coalesce((public.ai_parted(auth.uid(), kind, new.id, new.created_at, says)).was, new.id);
    if kind = 'blocks' then
      select * into m from public.ai_made x where x.row_id = it and (x.person is null or x.person = auth.uid()) order by x.person limit 1;
      if found then
        insert into public.ai_made (row_id, person, conn_id) values (new.id, auth.uid(), m.conn_id) on conflict do nothing;
      end if;
    end if;
  end if;
  if exists (select 1 from public.ai_wrote x where x.tbl = kind and x.row_id = it and x.words = md5(says)) then
    perform public.ai_said(kind, new.id, says, new.space_id, new.author_conn);
  end if;
  if kind = 'blocks' and exists (select 1 from public.spaces s where s.id = new.space_id and not s.personal) then
    update public.ai_made x set shared = true where x.row_id = new.id and not x.shared;
  end if;
  return null;
end $$;
create trigger remember_words after insert on public.blocks for each row
  when (new.author_ai) execute function public.remember_words();
create trigger remember_words_again after update on public.blocks for each row
  when (new.author_ai and (not old.author_ai or new.body is distinct from old.body)) execute function public.remember_words();
create trigger remember_words after insert on public.folders for each row
  when (new.author_ai) execute function public.remember_words();
create trigger remember_words_again after update on public.folders for each row
  when (new.author_ai and (not old.author_ai or new.title is distinct from old.title)) execute function public.remember_words();

-- Marks what a person writes, if it's known to be an AI's:
--   - a line an AI made (ai_made): always, whatever it says and wherever it's written;
--   - else, only if an AI wrote those very words there (ai_wrote), and only if they can't be the writer's own. Ids are
--     anyone's to choose, and everyone in a Space sees them, so another member can have an AI of theirs write someone's
--     words under the same id in a Space they share. So the words must have been somewhere the writer is, or was
--     (was_in); and the writer has left nowhere with a copy of them that had no mark (ai_theirs), and can see no other
--     copy without one that says the same, or that's live. If the server can't tell, the words are left bare.
--     A line or a title changed where it is, and then back, is marked only by what was in that very Space, or in one of
--     the writer's own, where nobody else can write.
-- And an idea parted from a shared copy: such a line or title, in a Space of the writer's own, is an AI's if the one it
-- was is (ai_parted).
-- It's named after the AI that wrote those words, the last to, also if they come over a line that's marked already; if
-- none did, since a person has changed them, after the one that made the line. But only if the AI is the writer's, or the writer is or was in a Space where it wrote that, or
-- is in one where the line names it: else it's "An AI", or anyone who knew a line's id could learn what someone calls
-- theirs.
-- It never stops the write: a connection that's just being deleted isn't named. A deleted row needs no mark. security
-- definer: it reads rows past row-level security, only as above. (Its name puts it after keep_author.)
create function public.keep_author_known() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  u constant uuid := auth.uid();
  kind constant text := tg_table_name; -- (as text, as above)
  says text;
  maker uuid;
  made boolean := false;
  known boolean;
  bare boolean := false; -- a copy the writer can see, without a mark: it may be the one they're sending
  c uuid;
begin
  if tg_table_name = 'folders' then
    says := new.title;
  else
    says := new.body;
    select x.conn_id into maker from public.ai_made x where x.row_id = new.id and (x.person is null or x.person = u) order by x.person limit 1;
    made := found;
  end if;
  -- (Nearly every row is neither known nor of a parted idea, and is done here.)
  if not made and length(new.id) <> 28 and not exists (select 1 from public.ai_wrote x where x.tbl = kind and x.row_id = new.id) then
    return new;
  end if;
  select x.conn_id into c from public.ai_wrote x where x.tbl = kind and x.row_id = new.id and x.words = md5(says)
      and public.was_in(u, x.space_id, x.since)
      and case when tg_op = 'UPDATE' and old.deleted_at is null then x.space_id = new.space_id or x.space_id = any (public.own_spaces(u))
        else not exists (select 1 from public.ai_theirs t where t.wrote_id = x.id and t.user_id = u) end
    order by x.last desc limit 1;
  known := found;
  if new.author_ai then
    if known then select x.id into new.author_conn from public.connections x where x.id = c for key share skip locked; end if;
    return new;
  end if;
  if made and not known then
    known := true;
    if exists (select 1 from public.connections x where x.id = maker and x.user_id = u)
       or exists (select 1 from public.ai_wrote x where x.tbl = kind and x.row_id = new.id and x.conn_id = maker
         and public.was_in(u, x.space_id, x.since))
       or exists (select 1 from public.blocks x join public.members m on m.space_id = x.space_id and m.user_id = u
         where x.id = new.id and x.author_conn = maker) then
      c := maker;
    end if;
  elsif known and not made and (tg_op = 'INSERT' or old.deleted_at is not null) then
    if tg_table_name = 'folders' then
      bare := exists (select 1 from public.folders x join public.members m on m.space_id = x.space_id and m.user_id = u
        where x.id = new.id and not x.author_ai and (x.title = says or x.deleted_at is null));
    else
      bare := exists (select 1 from public.blocks x join public.members m on m.space_id = x.space_id and m.user_id = u
        where x.id = new.id and not x.author_ai and (x.body = says or x.deleted_at is null));
    end if;
  elsif not known and length(new.id) = 28 and new.space_id = any (public.own_spaces(u)) then
    select x.was is not null, x.conn into known, c from public.ai_parted(u, kind, new.id, new.created_at, says) x;
  end if;
  if known and not bare then
    new.author_ai := true;
    select x.id into new.author_conn from public.connections x where x.id = c for key share skip locked;
  end if;
  return new;
end $$;
create trigger keep_author_known before insert on public.blocks for each row
  when (not new.author_ai and new.deleted_at is null) execute function public.keep_author_known();
-- (A marked line stays so; here only its name can change.)
create trigger keep_author_known_again before update on public.blocks for each row
  when (new.deleted_at is null and (old.deleted_at is not null or new.body is distinct from old.body))
  execute function public.keep_author_known();
create trigger keep_author_known before insert on public.folders for each row
  when (not new.author_ai and new.deleted_at is null) execute function public.keep_author_known();
create trigger keep_author_known_again before update on public.folders for each row
  when (not new.author_ai and new.deleted_at is null and (old.deleted_at is not null or new.title is distinct from old.title))
  execute function public.keep_author_known();

-- When someone leaves a shared Space or is removed, and before any Space is deleted (sharing stops, sync is turned off, an
-- account is deleted): notes who was in it, if it was shared, and who had words of their own there that say the same as
-- an AI's somewhere. Whatever goes wrong here is let go: it never stops any of those, and those words come back bare.
-- Someone whose account is gone sends nothing any more.
create function public.remember_left() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  sid text;
  who uuid[];
begin
  if tg_table_name = 'spaces' then
    sid := old.id;
    who := (select array_agg(m.user_id) from public.members m join auth.users u on u.id = m.user_id where m.space_id = sid);
  else
    sid := old.space_id;
    -- (If its Space is being deleted, that was noted before.)
    who := (select array[u.id] from auth.users u where u.id = old.user_id and exists (select 1 from public.spaces s where s.id = sid));
  end if;
  insert into public.ai_theirs (wrote_id, user_id)
    select x.id, p.id from (select 'folders' as tbl, f.id, md5(f.title) as words from public.folders f where f.space_id = sid and not f.author_ai
        union all select 'blocks', b.id, md5(b.body) from public.blocks b where b.space_id = sid and not b.author_ai) r
      join public.ai_wrote x on x.tbl = r.tbl and x.row_id = r.id and x.words = r.words
      cross join unnest(who) p (id)
    on conflict do nothing;
  if tg_table_name = 'spaces' then
    if old.personal then return old; end if;
  end if;
  insert into public.ai_left (space_id, user_id) select sid, p.id from unnest(who) p (id)
    on conflict (space_id, user_id) do update set left_at = excluded.left_at;
  if tg_table_name = 'spaces' then -- (last: whoever left it did so by then, see forget_old)
    insert into public.ai_gone (space_id) values (sid)
      on conflict (space_id) do update set gone_at = excluded.gone_at, forget_at = excluded.forget_at;
  end if;
  return old;
exception when others then
  return old;
end $$;
create trigger remember_left after delete on public.members for each row execute function public.remember_left();
create trigger remember_left before delete on public.spaces for each row execute function public.remember_left();

-- Once a Space is gone, with all that was in it: if it was one person's own, or nobody who was in it has an account, what
-- AIs wrote there, and who left it, is forgotten at once. After the delete, not before, so that it also takes what a call
-- running at the same time had just written. (Postgres runs a foreign key's cascades first, by their triggers' names.)
-- It never stops the delete either: if this fails, the next call forgets it (forget_old).
create function public.forget_space() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.personal or not exists (select 1 from public.ai_left l where l.space_id = old.id) then
    delete from public.ai_wrote x where x.space_id = old.id;
    delete from public.ai_left x where x.space_id = old.id;
    delete from public.ai_gone x where x.space_id = old.id;
  end if;
  return null;
exception when others then
  begin
    insert into public.ai_gone (space_id, forget_at) values (old.id, now())
      on conflict (space_id) do update set gone_at = excluded.gone_at, forget_at = excluded.forget_at;
  exception when others then
    null;
  end;
  return null;
end $$;
create trigger forget_space after delete on public.spaces for each row execute function public.forget_space();

-- Forgets what's remembered of a shared Space 30 days after it went. Nothing runs on a timer: every call does this first
-- (expire_claims), so it happens at the first call by anyone after that. What another call is forgetting is left to it.
-- (A Space made since with the same id keeps its own.) Internal.
create function public.forget_old() returns void
language plpgsql security definer set search_path = '' as $$
declare
  g public.ai_gone;
begin
  for g in select * from public.ai_gone x where x.forget_at <= now() order by x.forget_at for update skip locked loop
    delete from public.ai_wrote x where x.space_id = g.space_id and x.since <= g.gone_at;
    delete from public.ai_left x where x.space_id = g.space_id and x.left_at <= g.gone_at;
    delete from public.ai_gone x where x.space_id = g.space_id;
  end loop;
end $$;

-- When an account is deleted, its person goes from all of the above by itself (the foreign keys), and with them what's
-- remembered of a Space that's gone, if nobody else was in it. And so do the lines their AIs made, but for those that have
-- been in a shared Space: their ids stay, and name no AI any more. Whatever goes wrong is let go: it never stops an
-- account being deleted.
create function public.forget_left() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.spaces s where s.id = old.space_id)
     and not exists (select 1 from public.ai_left l where l.space_id = old.space_id) then
    delete from public.ai_wrote x where x.space_id = old.space_id;
    delete from public.ai_gone x where x.space_id = old.space_id;
  end if;
  return null;
exception when others then
  return null;
end $$;
create trigger forget_left after delete on public.ai_left for each row execute function public.forget_left();

create function public.forget_made() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.ai_made m where m.conn_id = old.id and not m.shared;
  update public.ai_made m set conn_id = null where m.conn_id = old.id;
  return null;
exception when others then
  return null;
end $$;
create trigger forget_made after delete on public.connections for each row execute function public.forget_made();

-- stamp() as before (20261219000001_whole_budge.sql), plus: a row can be sent to phones again as it is. An update by one
-- of our own functions that moves a row's txid and nothing else keeps who changed it last, and when: nobody did now, and
-- in a shared Space it would put one member's name on another's lines (send_copies does this for a copy that stays).
-- It's never a phone's write, whatever that sends: a phone may write every column of a row, txid too, but it writes as
-- itself, in push_batch as well, and only a function that runs as the tables' owner passes here. Not security definer:
-- it must see who is really writing.
-- Nor is it an edit when only who wrote it is settled (author_ai, author_conn): the connection going with its person's
-- account, or a moved line getting its author. It gets no new stamp, which would say nobody changed the row last and
-- send it to every phone again, and so no history of an edit nobody made (keep_history).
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
    if current_user not in ('anon', 'authenticated') and to_jsonb(new) <> to_jsonb(old)
       and to_jsonb(new) - array['txid', 'author_ai', 'author_conn'] = to_jsonb(old) - array['txid', 'author_ai', 'author_conn'] then
      if new.txid is distinct from old.txid then new.txid := pg_current_xact_id(); end if;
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
-- opening an idea), since when it's been live, which AI wrote it, and its stamp. Nulls are left out, so a column added
-- later changes none that doesn't use it. But a column added later as not null, with a default, puts a value in every
-- row, and so would change every fingerprint there is: such a column must be left out here, with the others below.
-- Whatever an AI writes, its log row records, in ref->'prints', as {"<table>:<id>": fingerprint} (a placement goes by
-- its idea's id); while a row's fingerprint is still that one, nobody has changed it. Internal.
create function public.row_print(r jsonb) returns text
language sql immutable set search_path = '' as $$
  select md5(jsonb_strip_nulls(r - array['touched_at', 'live_since', 'author_ai', 'author_conn', 'created_by', 'updated_by', 'updated_at', 'txid'])::text)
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
  insert into public.blocks (space_id, id, folder_id, kind, body, checked, position, created_at, edited_at, pinned, author_conn, author_ai)
    values (f.space_id, encode(extensions.gen_random_bytes(12), 'hex'), f.id, 'text', add_note_line.body, 0, place, t, null, 0, c, c is not null)
    returning * into b;
  if c is not null then
    perform public.ai_made_lines(array[b.id], b.space_id, c);
  end if;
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
-- phones take it like any other; the title and the lines say which AI wrote them. A task holds at most 200 points and
-- 100,000 characters: it's sent whole to every phone in the Space, and enough huge ones would stop them all pulling.
-- Returns {folder_id, space_id}.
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

  insert into public.folders (space_id, id, title, color, symbol, gravity, created_at, touched_at, completed_at, kind, notes_custom,
      author_conn, author_ai)
    values (sid, encode(extensions.gen_random_bytes(12), 'hex'), ttl, null, null, null, t, t, null, null, 0,
      case when ttl <> '' then c end, c is not null and ttl <> '')
    returning * into f;
  with x as (
    insert into public.blocks (space_id, id, folder_id, kind, body, checked, position, created_at, edited_at, pinned, author_conn, author_ai)
      select sid, encode(extensions.gen_random_bytes(12), 'hex'), f.id,
        case when l.i > cardinality(pts) then 'text' else 'check' end, l.v, 0, l.i * 1024, t, null, 0, c, c is not null
      from unnest(case when n is null then pts else pts || n end) with ordinality l (v, i)
      returning id, position)
  select coalesce(array_agg(x.id order by x.position), '{}') into ids from x;
  if c is not null then
    perform public.ai_said('folders', f.id, ttl, sid, c);
    perform public.ai_made_lines(ids, sid, c);
  end if;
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
      'bytes', bytes, 'prints', prints));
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
  moved constant text := 'this has been filed somewhere else since, so it can''t be undone here: delete it on the idea instead';
  gone constant text := 'this is already gone';
  part constant text := 'part of this is already gone, so delete the rest on the idea instead';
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
    if exists (select 1 from public.folders x where x.id = fid and x.space_id <> sid and x.deleted_at is null
         and public.ai_can_see(x.space_id)) then
      raise exception '%', moved using errcode = 'P0001';
    elsif not exists (select 1 from public.folders x where x.space_id = sid and x.id = fid and x.deleted_at is null) then
      raise exception '%', gone using errcode = 'P0001';
    end if;
  end if;

  if a.action = 'log_task' then
    -- A placement she took away is a tombstone: she filed the idea elsewhere. One that isn't there at all says nothing
    -- (turning whole-Budge sync off removes them all, while the idea stays live in a shared Space).
    if exists (select 1 from jsonb_array_elements_text(a.ref->'block_ids') l (id) where not exists (
          select 1 from public.blocks x where x.space_id = sid and x.id = l.id and x.deleted_at is null))
       or (a.ref->>'schedule_id' is not null and not exists (select 1 from public.schedules x
          where x.space_id = sid and x.id = a.ref->>'schedule_id' and x.deleted_at is null)) then
      raise exception '%', part using errcode = 'P0001';
    elsif a.ref->'prints' ? ('placements:' || fid) and exists (select 1 from public.placements x
        where x.owner_id = auth.uid() and x.space_id = sid and x.folder_id = fid and x.deleted_at is not null) then
      raise exception '%', moved using errcode = 'P0001';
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
  about_shared boolean not null default false, -- (as in inbox)
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'withdrawn', 'stale')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
-- What waits on a row, asked by every write a phone makes (stale_proposals): it holds only what's waiting.
create index proposals_pending on public.proposals (space_id, target_table, target_id) where status = 'pending';
create index proposals_user on public.proposals (user_id, created_at);
create trigger note_shared before insert on public.proposals for each row execute function public.note_shared();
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

-- What an AI is told when its suggestion is out of date. (No message of Budge's own quotes a title, which an AI may have
-- written: the inbox item has it, marked.) Internal.
create function public.out_of_date() returns text
language sql immutable set search_path = '' as $$
  select 'This was changed, so your suggestion is out of date'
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
-- New words are by AI c, whose change it is, but only if they are new: what was there already is whoever's it was.
-- Internal: the callers check who's asking, and that the change fits, with the rows locked.
create function public.apply_change(sid text, fid text, ch jsonb, c uuid) returns void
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
  if what = 'title' then
    perform public.ai_said('folders', fid, ch->>'title', sid, c) from public.folders x
      where x.space_id = sid and x.id = fid and x.title <> ch->>'title';
  elsif ch ? 'body' then
    perform public.ai_said('blocks', x.id, ch->>'body', sid, c) from public.blocks x
      where x.space_id = sid and x.id = ch->>'block_id' and x.body <> ch->>'body';
  end if;
  update public.folders x set touched_at = t, title = case when what = 'title' then ch->>'title' else x.title end,
    author_ai = case when what = 'title' and ch->>'title' <> x.title then ch->>'title' <> '' else x.author_ai end,
    author_conn = case when what = 'title' and ch->>'title' <> x.title then case when ch->>'title' <> '' then c end else x.author_conn end,
    completed_at = case when what = 'complete' then t else x.completed_at end
    where x.space_id = sid and x.id = fid;
  if what = 'complete' then
    insert into public.work (space_id, folder_id, state) values (sid, fid, 'done')
      on conflict (space_id, folder_id) do update set state = 'done', holder_user = null, holder_conn = null,
        claim_expires_at = null, expired_at = null, since = now(), updated_at = now();
  elsif what = 'block' then
    update public.blocks x set body = coalesce(ch->>'body', x.body), checked = coalesce((ch->>'checked')::integer, x.checked),
      edited_at = case when ch->>'body' <> x.body then t else x.edited_at end,
      author_ai = x.author_ai or coalesce(ch->>'body' <> x.body, false),
      author_conn = case when ch->>'body' <> x.body then c else x.author_conn end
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
-- waiting on that row that no longer stands (base_holds) is out of date, and its AI is told.
-- Every write a phone makes comes through this, so:
--   - with nothing waiting on the row, which is nearly always, it looks in one small index and is done;
--   - it runs after the write and changes nothing of it; and it never stops it: whatever goes wrong here is let go,
--     since approving checks again anyway (still_holds);
--   - it never waits for a suggestion: one that's locked is just being decided or withdrawn, and is left to that call.
-- One whose AI can't work in the Space any more is left for drop_holds to withdraw, so that AI hears nothing more of it.
-- And one about an idea that went from a Space of its person's own is left for the next call, by them or an AI of theirs:
-- they may have filed it in another, and then the suggestion goes along (follow_ideas); if not, it ends (drop_holds).
-- security definer: whoever changes the row, the suggestions on it can be other people's.
create function public.stale_proposals() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals;
begin
  if not exists (select 1 from public.proposals x where x.space_id = new.space_id and x.target_table = tg_table_name::text
      and x.target_id = new.id and x.status = 'pending') then
    return null;
  end if;
  begin
    for p in select * from public.proposals x where x.space_id = new.space_id and x.target_table = tg_table_name::text
        and x.target_id = new.id and x.status = 'pending' order by x.id for update skip locked loop
      if not public.base_holds(p, to_jsonb(new)) and public.can_work(p.space_id, p.user_id, p.conn_id)
         and (exists (select 1 from public.folders d where d.space_id = p.space_id and d.id = p.folder_id and d.deleted_at is null)
           or not exists (select 1 from public.spaces s where s.id = p.space_id and s.personal)) then
        perform public.end_proposal(p.id, 'stale', public.out_of_date());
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
  stamps constant text[] := array['id', 'space_id', 'folder_id', 'created_by', 'updated_by', 'updated_at', 'txid', 'author_conn', 'author_ai'];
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
      perform public.end_proposal(same.id, 'stale', public.out_of_date());
    end if;
    if (select count(*) from public.proposals x where x.conn_id = c and x.status = 'pending') >= 100 then
      raise exception '100 of your suggestions are waiting already: wait until some are decided' using errcode = 'P0001';
    end if;
  end if;
  bytes := octet_length(ai_propose_edit.change::text) + coalesce(octet_length(ai_propose_edit.reason), 0);
  perform public.check_pace(c, bytes);

  if own then
    perform public.apply_change(f.space_id, f.id, ch, c);
    r := public.target_row(tbl, f.space_id, tid);
    perform public.log(auth.uid(), f.space_id, f.id, auth.uid(), c, 'edit_own', 'edited what it added',
      jsonb_build_object('target_table', tbl, 'target_id', tid, 'space_id', f.space_id, 'txid', r->>'txid', 'bytes', bytes,
        'prints', jsonb_build_object(tbl || ':' || tid, public.row_print(r))));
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
  says := 'suggest%s ' || case ch->>'kind' when 'title' then 'a new title for this' when 'block' then 'a change to a line of this'
    when 'schedule' then 'a change to a time of this' when 'complete' then 'marking this done'
    else case tbl when 'folders' then 'deleting this' when 'blocks' then 'deleting a line of this' else 'removing a time of this' end end;
  insert into public.inbox (user_id, from_user, from_conn, space_id, folder_id, message, proposal_id)
    values (auth.uid(), auth.uid(), c, f.space_id, f.id, public.actor_name(auth.uid(), c, f.space_id) || ' ' || format(says, 's'), pid);
  perform public.log(auth.uid(), f.space_id, f.id, auth.uid(), c, 'propose', format(says, 'ed'),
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
  -- The person can file its idea while this runs, from another phone. Then the suggestion goes along with it, and this
  -- starts again there; if it's filed yet again meanwhile, they're asked to try again. It's never out of date for that.
  for n in 1..3 loop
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
    exit when p.status <> 'pending' or not coalesce((select m.own from public.moved_to(p.user_id, p.space_id, p.folder_id) m), false);
    if n = 3 then raise exception 'this idea was just moved: try again' using errcode = 'P0001'; end if;
    perform public.follow_ideas(auth.uid());
    select * into p from public.proposals x where x.id = p.id;
  end loop;
  if p.status in ('approved', 'declined') then
    raise exception 'this was already %', p.status using errcode = 'P0001';
  elsif p.status <> 'pending' then
    return p.status;
  end if;
  if not public.still_holds(p) then
    perform public.end_proposal(p.id, 'stale', public.out_of_date());
    return 'stale';
  end if;
  perform public.end_proposal(p.id, 'approved');
  perform public.apply_change(p.space_id, p.folder_id, p.change, p.conn_id);
  perform public.log(auth.uid(), p.space_id, p.folder_id, auth.uid(), null, 'approve',
    'approved ' || public.actor_name(p.user_id, p.conn_id, p.space_id) || '''s suggestion', jsonb_build_object('proposal_id', p.id));
  return 'approved';
end $$;

-- The person declines a suggestion made to them, with a word to its AI if they like. Nothing changes, and the AI is
-- told, in the person's own words if they gave any. One that has already ended without being made (declined on another
-- phone, stale, withdrawn) is left as it is.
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
  perform public.end_proposal(p.id, 'declined', 'Your suggestion was declined' || coalesce(': ' || n, ''));
  perform public.log(auth.uid(), p.space_id, p.folder_id, auth.uid(), null, 'decline',
    'declined ' || public.actor_name(p.user_id, p.conn_id, p.space_id) || '''s suggestion', jsonb_build_object('proposal_id', p.id));
end $$;

-- ── Work goes along with an idea its person files ───────────────────────────────────────────────────────────────

-- The Spaces that are u's alone. Internal.
create function public.own_spaces(u uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(s.id), '{}') from public.spaces s where s.owner_id = u and s.personal
$$;
-- An idea parted from a shared copy, by its id's length and when it was made (moved_to).
create index folders_parted on public.folders (created_at) where length(id) = 28;

-- Where person u's idea fid went, that was in Space sid and isn't live there: the Space it's live in now and its id;
-- null if it went nowhere (it was deleted), or that can't be told. The same id being live somewhere isn't enough: anyone
-- can give an idea any id, and two copies of one idea can have become two ideas. It went
--   - from a Space of u's own to the one other of their own where it's live, however it got there: nobody else can write
--     in either;
--   - else where it went live in the very write that deleted it here (live_since, above), if u is in that Space and it
--     was u who wrote that (a phone may write any deleted_at, so another member could make it look so); and on from there,
--     if it isn't live there either;
--   - else, from a Space of u's own, to the idea of their own that it was parted into (src/logic/sync/keep.ts): new ids,
--     28 characters long, made in the same millisecond, with the same title.
-- `own` says it was in no Space on the way but u's own: only then may who's on it, and what's suggested about it, go too.
-- Internal.
create function public.moved_to(u uuid, sid text, fid text, out space text, out idea text, out own boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  homes constant text[] := public.own_spaces(u);
  been text[] := array[sid];
  was public.folders; -- the copy it left, each time
  there text;
  n bigint;
begin
  own := sid = any (homes);
  select * into was from public.folders x where x.space_id = sid and x.id = fid;
  while was.deleted_at is not null loop
    if was.space_id = any (homes) then
      select min(x.space_id), count(*) into there, n from public.folders x
        where x.id = fid and x.deleted_at is null and x.space_id = any (homes);
      if n = 1 then
        space := there;
        idea := fid;
        return;
      end if;
    end if;
    select min(x.space_id), count(*) into there, n from public.folders x join public.members m on m.space_id = x.space_id and m.user_id = u
      where x.id = fid and x.live_since = was.deleted_at and was.updated_by = u and x.space_id <> all (been);
    if n = 1 then
      own := own and there = any (homes);
      been := been || there;
      select * into was from public.folders x where x.space_id = there and x.id = fid;
      if was.deleted_at is null then
        space := there;
        idea := fid;
        return;
      end if;
      continue;
    end if;
    if n = 0 and was.space_id = any (homes) then
      select min(x.space_id), min(x.id), count(*) into there, idea, n from public.folders x where length(x.id) = 28
        and x.created_at = was.created_at and x.title = was.title and x.deleted_at is null and x.space_id = any (homes) and x.id <> fid;
      if n = 1 then
        space := there;
        return;
      end if;
    end if;
    exit;
  end loop;
  idea := null;
  own := false;
end $$;

-- For an idea parted as moved_to says, from fid in Space sid to nid in Space dest: {what each id was: what it is now}, of
-- the idea and of what's in it. The app makes the new ids from the old ones; here, two rows are the same one if they say
-- the same and no other does. Internal.
create function public.parted_ids(sid text, fid text, dest text, nid text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with went as (select d.deleted_at as at from public.folders d where d.space_id = sid and d.id = fid),
  b as (select min(o.id) as old, min(n.id) as new from went, public.blocks o join public.blocks n on n.space_id = dest and n.folder_id = nid
      and n.deleted_at is null and (n.kind, n.body, n.checked, n.position, n.created_at, n.edited_at, n.pinned)
        is not distinct from (o.kind, o.body, o.checked, o.position, o.created_at, o.edited_at, o.pinned)
    where o.space_id = sid and o.folder_id = fid and (o.deleted_at is null or o.deleted_at >= went.at)
    group by n.kind, n.body, n.checked, n.position, n.created_at, n.edited_at, n.pinned having count(*) = 1),
  s as (select min(o.id) as old, min(n.id) as new from went, public.schedules o left join b on b.old = o.block_id
      join public.schedules n on n.space_id = dest and n.folder_id = nid and n.deleted_at is null and n.block_id is not distinct from b.new
        and (n.recur, n.days, n.date, n.start_minute, n.duration_minutes, n.travel_minutes, n.travel_source)
          is not distinct from (o.recur, o.days, o.date, o.start_minute, o.duration_minutes, o.travel_minutes, o.travel_source)
    where o.space_id = sid and o.folder_id = fid and (o.deleted_at is null or o.deleted_at >= went.at)
    group by n.block_id, n.recur, n.days, n.date, n.start_minute, n.duration_minutes, n.travel_minutes, n.travel_source having count(*) = 1),
  c as (select min(o.id) as old, min(n.id) as new from went, public.occurrences o left join s on s.old = o.schedule_id
      join public.occurrences n on n.space_id = dest and n.folder_id = nid and n.deleted_at is null and n.schedule_id is not distinct from s.new
        and (n.date, n.start_minute, n.duration_minutes, n.origin, n.status, n.completed_at, n.recovery_choice)
          is not distinct from (o.date, o.start_minute, o.duration_minutes, o.origin, o.status, o.completed_at, o.recovery_choice)
    where o.space_id = sid and o.folder_id = fid and (o.deleted_at is null or o.deleted_at >= went.at)
    group by n.schedule_id, n.date, n.start_minute, n.duration_minutes, n.origin, n.status, n.completed_at, n.recovery_choice having count(*) = 1)
  select jsonb_object_agg(x.old, x.new) from (select fid as old, nid as new union all select * from b union all select * from s
    union all select * from c) x
$$;

-- What live_prints gives for idea nid in Space dest (or for line bid of it), with what the same rows were called, and their
-- fingerprints, if they were still idea fid in Space sid, by the ids it had (`ids`, as parted_ids gives them; none: they
-- stayed). A row whose old fingerprint is the one it had there is as it was. Internal.
create function public.moved_prints(sid text, fid text, dest text, nid text, bid text, ids jsonb)
  returns table (was_key text, was text, key text, print text)
language sql stable security definer set search_path = '' as $$
  with old as (select e.value as id, e.key as was from jsonb_each_text(ids) e),
  live (tbl, r) as (
    select 'folders', to_jsonb(x) from public.folders x where bid is null and x.space_id = dest and x.id = nid and x.deleted_at is null
    union all select 'blocks', to_jsonb(x) from public.blocks x
      where bid is null and x.space_id = dest and x.folder_id = nid and x.deleted_at is null
    union all select 'schedules', to_jsonb(x) from public.schedules x
      where (bid is null or x.block_id = bid) and x.space_id = dest and x.folder_id = nid and x.deleted_at is null
    union all select 'occurrences', to_jsonb(x) from public.occurrences x
      where bid is null and x.space_id = dest and x.folder_id = nid and x.deleted_at is null)
  select l.tbl || ':' || coalesce(i.was, l.r->>'id'),
    public.row_print(l.r || jsonb_strip_nulls(jsonb_build_object('space_id', sid, 'id', i.was, 'folder_id', f.was, 'block_id', b.was, 'schedule_id', s.was))),
    l.tbl || ':' || (l.r->>'id'), public.row_print(l.r)
  from live l left join old i on i.id = l.r->>'id' left join old f on f.id = l.r->>'folder_id'
    left join old b on b.id = l.r->>'block_id' left join old s on s.id = l.r->>'schedule_id'
$$;

-- Work goes along when an idea does (moved_to). Whatever is still about one of person u's that isn't live any more where
-- it was goes to where it is now: what's in an inbox and not done; and, between Spaces of u's own (no Space at all is one
-- too), its work row (who's on it and until when, or that nobody is) and what's suggested. Nobody else sees those Spaces,
-- so nobody learns anything, and nothing is logged: nothing has happened to the task. No hold or suggestion ever goes
-- into a shared Space this way, or out of one, or to another person's idea with the same id: those are left for
-- drop_holds. So is a hold whose idea has one of its own where it goes: that one stands.
-- A suggestion still stands only if the row it's about, and whatever a removal takes with it, says there what it said
-- here (still_holds); its fingerprints are made again for the new Space, but only of rows that are as they were.
-- Every call runs it first (through expire_claims), before anything is freed or ended; so does deleting a Space of one's
-- own (keep_copies), which would take what hasn't gone along yet with it. Of one idea, both work rows are locked, in key
-- order. (Another call can hold one of them and want the other: Postgres then undoes one of the two whole, 40P01, and
-- the caller tries again.) Internal.
create function public.follow_ideas(u uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  own constant text[] := public.own_spaces(u);
  sid text;
  fid text;
  went record;
  w public.work;
  p public.proposals;
  ids jsonb; -- if it was parted: what each id was, and is
begin
  -- (Only one with a live copy of some sort elsewhere, or that may have been parted, is looked at closely.)
  for sid, fid in select k.space_id, k.folder_id from (
        select x.space_id, x.folder_id from public.work x where x.space_id = any (own)
        union select n.space_id, n.folder_id from public.inbox n where n.user_id = u and n.done_at is null and n.folder_id is not null
        union select q.space_id, q.folder_id from public.proposals q where q.user_id = u and q.status = 'pending' and q.space_id = any (own)) k
      join public.folders was on was.space_id = k.space_id and was.id = k.folder_id and was.deleted_at is not null
      where exists (select 1 from public.members m join public.folders d on d.space_id = m.space_id and d.id = k.folder_id and d.deleted_at is null
          where m.user_id = u)
        or (k.space_id = any (own) and exists (select 1 from public.folders d where length(d.id) = 28 and d.created_at = was.created_at
          and d.space_id = any (own)))
      order by k.space_id, k.folder_id loop
    select * into went from public.moved_to(u, sid, fid);
    if went.space is null then continue; end if;
    if went.own then
      perform 1 from public.work x where (x.space_id = sid and x.folder_id = fid) or (x.space_id = went.space and x.folder_id = went.idea)
        order by x.space_id, x.folder_id for update;
      select * into w from public.work x where x.space_id = sid and x.folder_id = fid;
      if found then
        if not exists (select 1 from public.work x where x.space_id = went.space and x.folder_id = went.idea) then
          begin
            update public.work x set space_id = went.space, folder_id = went.idea, updated_at = now() where x.space_id = sid and x.folder_id = fid;
          exception when unique_violation then
            null; -- another call has just made one there: its own stands
          end;
        elsif w.state in ('claimed', 'waiting') then
          update public.work x set state = w.state, holder_user = w.holder_user, holder_conn = w.holder_conn,
            claim_expires_at = w.claim_expires_at, expired_at = null, since = w.since, updated_at = now()
            where x.space_id = went.space and x.folder_id = went.idea and x.state not in ('claimed', 'waiting');
          if found then
            update public.work x set state = 'open', holder_user = null, holder_conn = null, claim_expires_at = null,
              since = now(), updated_at = now() where x.space_id = sid and x.folder_id = fid;
          end if;
        end if;
      end if;
    end if;
    update public.inbox n set space_id = went.space, folder_id = went.idea
      where n.user_id = u and n.space_id = sid and n.folder_id = fid and n.done_at is null;
    if not went.own then continue; end if;
    ids := null;
    for p in select * from public.proposals x where x.user_id = u and x.space_id = sid and x.folder_id = fid and x.status = 'pending'
        order by x.id for update loop
      ids := coalesce(ids, case when went.idea = fid then '{}' else public.parted_ids(sid, fid, went.space, went.idea) end);
      p.target_id := coalesce(ids->>p.target_id, p.target_id);
      p.change := p.change || jsonb_strip_nulls(jsonb_build_object('block_id', ids->>(p.change->>'block_id'), 'schedule_id', ids->>(p.change->>'schedule_id')));
      if p.base ? 'prints' then
        p.base := jsonb_set(p.base, '{prints}', (
          with m as (select * from public.moved_prints(sid, fid, went.space, went.idea, case when p.target_table = 'blocks' then p.target_id end, ids))
          select coalesce(jsonb_object_agg(y.key, y.print), '{}') from (
            select coalesce(m.key, x.key), coalesce(m.print, x.value) from jsonb_each_text(p.base->'prints') x
              left join m on m.was_key = x.key and m.was = x.value
            -- (Lines its own AI has added since are no surprise: still_holds.)
            union all select m.key, m.print from m where not p.base->'prints' ? m.was_key and m.was_key like 'blocks:%'
              and public.last_print(p.conn_id, sid, fid, m.was_key) = m.was) y (key, print)));
      end if;
      update public.proposals x set space_id = went.space, folder_id = went.idea, target_id = p.target_id, change = p.change,
          base = p.base || jsonb_strip_nulls(jsonb_build_object('space_id', went.space, 'block_id', ids->>(p.base->>'block_id')))
        where x.id = p.id returning * into p;
      if not public.still_holds(p) then perform public.end_proposal(p.id, 'stale', public.out_of_date()); end if;
    end loop;
  end loop;
end $$;

-- ── What to do next, and what needs the person ──────────────────────────────────────────────────────────────────

-- The functions an AI reads through. Like every function here they run as the tables' owner, past row-level security,
-- so each asks for itself: who's calling (me_conn first, which refuses an AI that's cut off), then only the Spaces they
-- may see (seen_spaces), only their own inbox and suggestions, and the log by its own rule (log_readable). Each clears
-- what ran out before it looks (expire_claims), so none shows a hold that's over: that makes them write, so none is
-- stable.
-- Words an AI wrote never come back bare, so nobody takes them for the person's, or for instructions: they're
-- {"text", "by": the AI's name ("An AI" once its connection is gone), "kind"}, where kind is ai_title, ai_note (a line),
-- ai_message (inbox), ai_reason (why it suggested a change) or ai_log (its row of the log). A line or a title says so in
-- its own row (author_ai), so it's marked for everyone who can read it. Everything else is as the person, or someone in
-- the Space, wrote it, or Budge's own. Words stay the AI's when the person approves them; approving isn't writing.

-- An idea and who's on it, in each Space it's live in: the one place that says what state a task is in. Done is the
-- idea's own to say (completed_at), so a work row left behind changes nothing: one still done on an idea just brought
-- back is open. 'none' is an idea no AI has touched. Only the functions below read it, and say whose Spaces: no API role
-- may, and if one could, the tables' own rules would still hold (security_invoker).
create view public.live_tasks with (security_invoker = on) as
  select f.space_id, f.id as folder_id, f.title, f.author_ai, f.author_conn, f.kind, f.created_at, f.touched_at, f.completed_at,
    case when f.completed_at is not null then 'done' when w.state is null then 'none' when w.state = 'done' then 'open'
      else w.state end as state,
    w.holder_user, w.holder_conn, w.claim_expires_at, w.expired_at, w.since
  from public.folders f left join public.work w on w.space_id = f.space_id and w.folder_id = f.id
  where f.deleted_at is null;
revoke all on public.live_tasks from public, anon, authenticated;

-- The Spaces the caller may see: a person's all, an AI's only those it may work in (ai_can_see). Internal.
create function public.seen_spaces() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.space_id), '{}') from public.members m
    where m.user_id = (select auth.uid()) and public.ai_can_see(m.space_id)
$$;

-- Words as the reads return them: bare, or, if an AI wrote them (`ai`), marked with its name. Internal.
create function public.said(words text, ai boolean, c uuid, kind text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if words is null or words = '' or not ai then return to_jsonb(words); end if;
  return jsonb_build_object('text', words, 'by', coalesce((select x.name from public.connections x where x.id = c), 'An AI'), 'kind', kind);
end $$;

-- Where the caller, who sees Spaces `mine`, finds the idea inbox item n is about: `place`. That's the copy it's about,
-- if it's live (follow_ideas keeps up with where it goes). An AI is told of no other: one with the same id elsewhere may
-- be another idea by now, in a Space others read, and what the item says could end up there. The person, who hears of it
-- only here, is told anyway, so that what was handed to them doesn't vanish: with the copy of that id they see, or, if
-- they see several, without choosing one (null). `seen` says there's any such copy, and `todo` that it isn't done (in
-- that place, or, with none, in one of them). Internal: the callers check that the item is the caller's.
create function public.live_copy(n public.inbox, mine text[], out place text, out seen boolean, out todo boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  select case when bool_or(d.space_id = n.space_id) then n.space_id when count(*) = 1 then min(d.space_id) end, count(*) > 0,
      coalesce(case when bool_or(d.space_id = n.space_id) then bool_or(d.space_id = n.space_id and d.completed_at is null)
        else bool_or(d.completed_at is null) end, false)
    into place, seen, todo from public.folders d where d.id = n.folder_id and d.deleted_at is null and d.space_id = any (mine)
      and (d.space_id = n.space_id or n.to_conn is null);
end $$;

-- A task as every list returns it: {folder_id, space_id, title, state, holder (a name; null for nobody), holder_user,
-- holder_conn, since, expired_at (its last claim ran out then, and nobody has taken it since), notes (how many live
-- lines), times (its live schedules, as they're stored)}. Given no task, the same with nothing in it. Internal.
create function public.task_item(t public.live_tasks) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return (select jsonb_build_object('folder_id', t.folder_id, 'space_id', t.space_id,
    'title', public.said(t.title, t.author_ai, t.author_conn, 'ai_title'), 'state', t.state,
    'holder', case when t.holder_user is not null then public.actor_name(t.holder_user, t.holder_conn, t.space_id) end,
    'holder_user', t.holder_user, 'holder_conn', t.holder_conn, 'since', t.since, 'expired_at', t.expired_at,
    'notes', (select count(*) from public.blocks b where b.space_id = t.space_id and b.folder_id = t.folder_id and b.deleted_at is null),
    'times', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'block_id', s.block_id, 'recur', s.recur, 'days', s.days,
        'date', s.date, 'start_minute', s.start_minute, 'duration_minutes', s.duration_minutes, 'travel_minutes', s.travel_minutes,
        'travel_source', s.travel_source, 'assigned_to', s.assigned_to) order by s.date, s.start_minute, s.id), '[]')
      from public.schedules s where s.space_id = t.space_id and s.folder_id = t.folder_id and s.deleted_at is null)));
end $$;

-- An inbox item as the reads return it: {inbox_id, folder_id, space_id (where its idea is now, `place`, if live_copy
-- says; else where it was), from (a name; null for Budge itself), from_user, from_conn, message, handed_off,
-- proposal_id (how a suggestion of the AI's own ended), sent_at, read_at}. Internal: the callers check that it's the
-- caller's.
create function public.inbox_item(n public.inbox, place text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return jsonb_build_object('inbox_id', n.id, 'folder_id', n.folder_id, 'space_id', coalesce(place, n.space_id),
    'from', case when n.from_user is not null then public.actor_name(n.from_user, n.from_conn, coalesce(place, n.space_id)) end,
    'from_user', n.from_user, 'from_conn', n.from_conn,
    'message', public.said(n.message, n.from_conn is not null, n.from_conn, 'ai_message'),
    'handed_off', n.handed_off, 'proposal_id', n.proposal_id, 'sent_at', n.created_at, 'read_at', n.read_at);
end $$;

-- A suggestion as the reads return it: {proposal_id, by, conn_id, change (as in proposals, its words marked), why,
-- suggested_at}. Internal: the callers check that it's the caller's.
create function public.proposal_item(p public.proposals) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return (select jsonb_build_object('proposal_id', p.id, 'by', public.actor_name(p.user_id, p.conn_id, p.space_id), 'conn_id', p.conn_id,
    'change', p.change
      || case when p.change ? 'title' then jsonb_build_object('title', public.said(p.change->>'title', true, p.conn_id, 'ai_title')) else '{}' end
      || case when p.change ? 'body' then jsonb_build_object('body', public.said(p.change->>'body', true, p.conn_id, 'ai_note')) else '{}' end,
    'why', public.said(p.reason, true, p.conn_id, 'ai_reason'), 'suggested_at', p.created_at));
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

-- The caller's inbox, what isn't done: {items, more}, the items oldest first, each as inbox_item, with the idea's title
-- (null if there's none, or live_copy finds none). At most 200, and `more` says how many are left out: never a task
-- handed over for a ping's sake. One about an idea in a Space they can't see now is there only if live_copy finds it.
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
  return (with waiting as (
      select n, l.place from public.inbox n cross join lateral public.live_copy(n, mine) l
        where n.user_id = auth.uid() and n.to_conn is not distinct from c and n.done_at is null
          and (n.space_id is null or n.space_id = any (mine) or l.seen)),
    picked as (select * from waiting w order by not (w.n).handed_off, (w.n).created_at, (w.n).id limit 200)
    select jsonb_build_object('items', coalesce(jsonb_agg(public.inbox_item(k.n, k.place)
        || jsonb_build_object('title', public.said(t.title, t.author_ai, t.author_conn, 'ai_title'))
        order by (k.n).created_at, (k.n).id), '[]'), 'more', (select count(*) from waiting) - count(k.n))
      from picked k left join public.live_tasks t on t.space_id = k.place and t.folder_id = (k.n).folder_id);
end $$;

-- What the caller should do next, at most `lim` (1 to 100): each a task_item, with `reason`:
--   'inbox': something in their inbox that isn't done (with what inbox_item says too): tasks handed over, then pings, the
--     oldest first in each, so no number of pings hides a task;
--   'mine': a task they hold, or that waits on them, the longest first;
--   'open': a task with nobody on it, in any Space they see, the longest first.
-- A task handed to the caller is there twice: as the message, and as the task that waits on them. A message is there with
-- its idea, wherever that went (live_copy). Nothing about an idea that's done or gone is there (ai_check_inbox still has
-- the message).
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
      select 1 as part, not n.handed_off as later, n.created_at as at, n.id::text as tie, l.place as space_id, n.folder_id, n.id as item
        from public.inbox n cross join lateral public.live_copy(n, mine) l
        where n.user_id = auth.uid() and n.to_conn is not distinct from c and n.done_at is null
          and (n.folder_id is null or l.todo)
      union all
      select case t.state when 'open' then 3 else 2 end, false, t.since, t.folder_id || ' ' || t.space_id, t.space_id, t.folder_id, null
        from public.live_tasks t
        where t.space_id = any (mine) and (t.state = 'open'
          or (t.state in ('claimed', 'waiting') and t.holder_user = auth.uid() and t.holder_conn is not distinct from c))
      order by 1, 2, 3, 4 limit least(greatest(coalesce(ai_whats_next.lim, 20), 1), 100))
    select coalesce(jsonb_agg(jsonb_build_object('reason', (array['inbox', 'mine', 'open'])[k.part]) || public.task_item(t)
        || case when n.id is null then '{}' else public.inbox_item(n, k.space_id) end order by k.part, k.later, k.at, k.tie), '[]')
      from picked k left join public.live_tasks t on t.space_id = k.space_id and t.folder_id = k.folder_id
        left join public.inbox n on n.id = k.item);
end $$;

-- Ideas the caller can see, at most `lim` (1 to 100), the last opened or changed first: each a task_item. With `words`,
-- only those where every one of them (split at spaces, up to 10, and 200 characters in all) is in the title or a live
-- line, whatever its case; each is matched as it is, so % and _ stand for themselves. With `space`, only that Space's.
-- With `state`, only those that are open (nobody's on it), claimed, waiting, done, or none (no AI has touched it).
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
  select coalesce(array_agg(lower(w.w)), '{}') into parts from regexp_split_to_table(ai_find.words, '\s+') w (w) where w.w <> '';
  if cardinality(parts) > 10 then raise exception 'up to 10 words' using errcode = '22023'; end if;
  mine := public.seen_spaces();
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
--   log: the last 20 rows about it that the caller may read, newest first, [{id, at, by, action, summary}]. An idea in a
--     Space of the person's own may have been filed there from another of theirs: what was done on it in those it left is
--     there too, since the log itself stays where it was written.
create function public.ai_get_task(folder_id text, space text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  c uuid;
  f public.folders;
  mine constant text[] := public.own_spaces(auth.uid());
begin
  c := public.me_conn();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform public.expire_claims();
  f := public.task_row(ai_get_task.folder_id, ai_get_task.space);
  return (select public.task_item(t) || jsonb_build_object('kind', t.kind, 'created_at', t.created_at, 'completed_at', t.completed_at,
      'lines', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'kind', b.kind,
          'body', public.said(b.body, b.author_ai, b.author_conn, 'ai_note'),
          'checked', b.checked, 'pinned', b.pinned, 'created_at', b.created_at, 'edited_at', b.edited_at) order by b.position, b.id), '[]')
        from public.blocks b where b.space_id = f.space_id and b.folder_id = f.id and b.deleted_at is null),
      'work', case when t.since is not null then jsonb_build_object('state', t.state, 'holder_user', t.holder_user,
        'holder_conn', t.holder_conn, 'since', t.since, 'claim_expires_at', t.claim_expires_at, 'expired_at', t.expired_at) end,
      'proposals', (select coalesce(jsonb_agg(public.proposal_item(p) order by p.created_at, p.id), '[]') from public.proposals p
        where p.space_id = f.space_id and p.folder_id = f.id and p.status = 'pending' and p.user_id = auth.uid()
          and (c is null or p.conn_id = c)),
      'log', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'at', a.at,
          'by', case when a.actor_user is not null then public.actor_name(a.actor_user, a.actor_conn, a.space_id) end,
          'action', a.action, 'summary', public.said(a.summary, a.actor_conn is not null, a.actor_conn, 'ai_log')) order by a.id desc), '[]')
        from (select * from public.activity x where x.folder_id = f.id and (x.space_id = f.space_id
            or (f.space_id = any (mine) and x.space_id = any (mine) and not exists (select 1 from public.folders d
              where d.space_id = x.space_id and d.id = f.id and d.deleted_at is null)))
          and public.log_readable(x.space_id, x.user_id, x.at) order by x.id desc limit 20) a))
    from public.live_tasks t where t.space_id = f.space_id and t.folder_id = f.id);
end $$;

-- What needs the person: {items, more}. Each item is a task_item, with `reason`, in this order, the oldest first within
-- each:
--   'handoff': in their inbox and not done, handed to them (handed_off) or a ping, with what inbox_item says too;
--   'proposal': a suggestion waiting for them, with what proposal_item says too. Its inbox item isn't also listed;
--   'nobody': a task open in any of their Spaces with nobody on it for 24 hours;
--   'expired': one whose last claim ran out, and nobody has taken it since (a 'nobody' once that's 24 hours ago);
--   'waiting_on_ai': one handed to an AI of theirs, which hasn't taken it in 24 hours.
-- A task handed over is there with its idea wherever that is now (live_copy), and only once it's done, or live nowhere
-- they can see, does it need nothing. A ping about one is still there: it may be how an AI says it finished.
-- At most 200, and `more` says how many are left out. Tasks handed over and suggestions come first for a place, the
-- oldest of each in turn; then the oldest ping, the oldest with nobody on it, and so on in turn. So an AI that pings
-- all night pushes nothing else out.
create function public.needs_you() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  mine text[];
begin
  perform public.not_ai();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform public.expire_claims();
  mine := public.seen_spaces();
  return (with needs as (
      select 1 as part, case when n.handed_off then 1 else 3 end as sort, n.created_at as at, n.id::text as tie, l.place as space_id, n.folder_id, n.id as item
        from public.inbox n cross join lateral public.live_copy(n, mine) l
        where n.user_id = auth.uid() and n.to_conn is null and n.done_at is null and n.proposal_id is null
          and (n.space_id is null or case when n.handed_off then l.todo else n.space_id = any (mine) or l.seen end)
      union all
      select 2, 2, p.created_at, p.id::text, p.space_id, p.folder_id, p.id
        from public.proposals p
        where p.user_id = auth.uid() and p.status = 'pending' and p.space_id = any (mine)
      union all
      select k.part, k.part + 1, t.since, t.folder_id || ' ' || t.space_id, t.space_id, t.folder_id, null
        from public.live_tasks t
          cross join lateral (select case when t.state = 'waiting' then 5 when t.since <= now() - interval '24 hours' then 3 else 4 end) k (part)
        where t.space_id = any (mine) and ((t.state = 'open' and (t.since <= now() - interval '24 hours' or t.expired_at is not null))
          or (t.state = 'waiting' and t.holder_user = auth.uid() and t.holder_conn is not null and t.since <= now() - interval '24 hours'))),
    ranked as (select *, row_number() over (partition by x.sort order by x.at, x.tie) as nth from needs x),
    picked as (select * from ranked x order by x.sort > 2, x.nth, x.sort limit 200)
    select jsonb_build_object('items', coalesce(jsonb_agg(jsonb_build_object('reason', (array['handoff', 'proposal', 'nobody', 'expired', 'waiting_on_ai'])[k.part])
        || public.task_item(t) || case when n.id is null then '{}' else public.inbox_item(n, k.space_id) end
        || case when p.id is null then '{}' else public.proposal_item(p) end order by k.part, k.at, k.tie), '[]'),
        'more', (select count(*) from needs) - count(k.part))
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

-- ── Turning it off ──────────────────────────────────────────────────────────────────────────────────────────────

-- What turning whole-Budge sync off takes besides the person's own Spaces: their messages, and their AIs', and what was
-- suggested to them, unless it was about an idea in a shared Space when it was written. Security definer, since nobody
-- may delete those directly, and a person's to call, since disable_whole runs as them: it's only ever their own.
create function public.forget_private() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.not_ai();
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  delete from public.inbox n where n.user_id = auth.uid() and not n.about_shared; -- (whoever it's to, or from)
  delete from public.proposals p where p.user_id = auth.uid() and not p.about_shared;
end $$;

-- disable_whole() as before (20261219000001_whole_budge.sql), plus: private messages and suggestions go too. (What AIs
-- wrote in the person's own Spaces is forgotten as those go: forget_space.) An AI still can't: it deletes nothing.
create or replace function public.disable_whole() returns void
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  delete from public.placements p where p.owner_id = auth.uid();
  delete from public.spaces s where s.owner_id = auth.uid() and s.personal;
  if not public.is_ai() then perform public.forget_private(); end if;
end $$;

-- ── Sharing and joining stay a person's ─────────────────────────────────────────────────────────────────────────

-- share_personal() as before (20261221000001_whole_followups.sql), plus: an AI can't share. It's security definer, so
-- the rules above don't reach it. And a Space shared again starts closed to AIs: one that was open to them, then became
-- its owner's alone, would otherwise let everyone's AIs in on whoever joins now, though the owner never chose that for
-- them. The owner chooses again. What it blanks of a deleted line, or idea, now includes which AI wrote it; and of what
-- AIs wrote there, only what's live and still says so is remembered (ai_wrote): the rest never was in a shared Space.
-- And the log's rows of it, which stay when sync is turned off, lose what may tell of something deleted before: the
-- fingerprints, and what a note said as a task was let go (it's a line of the idea too, for as long as that's there). So
-- what an AI added before that can't be undone from the log any more: undo_ai says it has changed since.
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
    completed_at = null, kind = null, notes_custom = 0, author_ai = false, author_conn = null
    where space_id = sid and deleted_at is not null;
  update public.blocks set kind = 'text', body = '', checked = 0, position = 0, created_at = null, edited_at = null, pinned = 0,
    author_ai = false, author_conn = null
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
  delete from public.ai_wrote x where x.space_id = sid
    -- (What's deleted is blank by now, and names no AI.)
    and not exists (select 1 from public.folders r where x.tbl = 'folders' and r.space_id = sid and r.id = x.row_id
      and r.author_ai and md5(r.title) = x.words)
    and not exists (select 1 from public.blocks r where x.tbl = 'blocks' and r.space_id = sid and r.id = x.row_id
      and r.author_ai and md5(r.body) = x.words);
  update public.ai_made x set shared = true from public.blocks r where r.space_id = sid and r.author_ai and x.row_id = r.id and not x.shared;
  update public.activity a set ref = a.ref - 'prints',
    summary = case when a.action = 'release' then regexp_replace(a.summary, '^(.*?(?:let this go| off this)): .*$', '\1') else a.summary end
    where a.space_id = sid and (a.ref ? 'prints' or a.action = 'release');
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
  -- (A blanked line is one with no created_at: every line an AI writes has one.)
  update public.blocks b set author_ai = false, author_conn = null
    where b.space_id = inv.space_id and b.deleted_at is not null and b.created_at is null and b.author_ai;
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
  public.task_work(public.folders), public.can_work(text, uuid, uuid), public.drop_holds(text[]), public.follow_ideas(uuid), public.own_spaces(uuid),
  public.moved_to(uuid, text, text), public.parted_ids(text, text, text, text),
  public.moved_prints(text, text, text, text, text, jsonb), public.expire_claims(),
  public.ai_claim(text, text), public.ai_release(text, text, text), public.ai_hand_off(text, text, uuid, text),
  public.ai_ping(text, uuid, text, text), public.ai_mark_read(uuid), public.ai_mark_done(uuid),
  public.ai_log_task(text, text, text[], text, jsonb), public.ai_add_note(text, text, text),
  public.add_note_line(public.folders, uuid, text), public.check_pace(uuid, bigint), public.row_print(jsonb),
  public.last_print(uuid, text, text, text), public.keep_author(), public.keep_author_known(), public.remember_words(),
  public.remember_left(), public.ai_said(text, text, text, text, uuid), public.was_in(uuid, text, timestamptz),
  public.ai_parted(uuid, text, text, bigint, text), public.ai_made_lines(text[], text, uuid), public.forget_space(), public.forget_old(), public.forget_left(), public.forget_made(), public.note_shared(), public.forget_private(),
  public.undo_ai(bigint), public.live_prints(text, text, text),
  public.check_time(jsonb), public.time_after(jsonb, jsonb), public.target_row(text, text, text),
  public.idea_done(text, text), public.check_change(jsonb), public.out_of_date(),
  public.end_proposal(uuid, text, text), public.base_holds(public.proposals, jsonb), public.still_holds(public.proposals),
  public.apply_change(text, text, jsonb, uuid), public.stale_proposals(), public.ai_propose_edit(text, jsonb, text, text),
  public.approve_proposal(uuid), public.decline_proposal(uuid, text), public.send_copies(text[], text, uuid[]), public.keep_copies(),
  public.live_since(), public.set_good_at(uuid, text), public.seen_spaces(), public.said(text, boolean, uuid, text),
  public.live_copy(public.inbox, text[]), public.task_item(public.live_tasks), public.inbox_item(public.inbox, text),
  public.proposal_item(public.proposals), public.ai_spaces(), public.ai_who_is_here(),
  public.ai_check_inbox(), public.ai_whats_next(integer), public.ai_find(text, text, text, integer), public.ai_get_task(text, text),
  public.needs_you()
  from public, anon, authenticated;
-- The rules above call these as the caller.
grant execute on function public.is_ai(), public.ai_conn(), public.ai_can_see(text),
  public.log_readable(text, uuid, timestamptz) to authenticated;
-- A person's own (each refuses an AI).
grant execute on function public.connect_ai(text, text, text), public.rename_ai(uuid, text), public.disconnect_ai(uuid),
  public.set_ai_allowed(text, boolean), public.undo_ai(bigint), public.approve_proposal(uuid),
  public.decline_proposal(uuid, text), public.set_good_at(uuid, text), public.needs_you(),
  public.forget_private() to authenticated;
-- What an AI works through (a person's session may use them too, as themself).
grant execute on function public.ai_claim(text, text), public.ai_release(text, text, text),
  public.ai_hand_off(text, text, uuid, text), public.ai_ping(text, uuid, text, text), public.ai_mark_read(uuid),
  public.ai_mark_done(uuid), public.ai_log_task(text, text, text[], text, jsonb), public.ai_add_note(text, text, text),
  public.ai_spaces(), public.ai_who_is_here(), public.ai_check_inbox(), public.ai_whats_next(integer),
  public.ai_find(text, text, text, integer), public.ai_get_task(text, text)
  to authenticated;
-- An AI's alone (a person changes things directly).
grant execute on function public.ai_propose_edit(text, jsonb, text, text) to authenticated;
