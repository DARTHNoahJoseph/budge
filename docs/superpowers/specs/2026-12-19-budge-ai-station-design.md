# Budge as the AI station: AIs connect to Budge over MCP

Date: 2026-12-19 · Status: design approved in chat, spec for review · Founder: Noah

## What and why

The founder's ask, in his words: *"we need to be able to attach the possibility of having LLMs access it / use it,
where tasks that need attention are logged, edited and noted even. And we want this to be ready to go MCP so we can
connect multiple models and give them this place to connect and simultaneously, in an organized way, work together.
This keeps the human in the loop, as all eyes can have this central station."*

And on how they work together: *"ChatGPT takes care of something, then updates and leaves a note saying it needs xyz
from Claude; Claude does what it needs to do, then may have to bring something to my attention, so it pings me; I
handle what I need to do; then maybe a local LLM comes into the mix. No specific order. The main goal is that tasks are
handled optimally and always being worked on till finished."*

**Success looks like:**
- Any person can connect any MCP-capable AI to their Budge: Claude, ChatGPT, a local model. They do it by pasting one
  address into the AI app and signing in.
- Several AIs work in one Budge at once without stepping on each other. Each can see what the others did, claim work,
  leave notes and hand work on.
- Every open task always has someone holding it: an AI, the person, or a clearly marked "nobody yet". Nothing stalls
  silently.
- The person sees everything in one place (the Station) and has the last word on every change to what already exists.

## Decisions made (founder, 2026-12-19)

| Question | Decision |
|---|---|
| Who is it for | **Every Budge user, the founder first.** Built with sign-in, privacy and per-person permissions from day one. |
| How much an AI can do on its own | **Adds freely, edits ask.** It can log new tasks and add notes straight away (labelled with which AI, undoable). Editing, completing or removing anything that already exists is a proposal the person approves. |
| What an AI can see | **The person's whole Budge.** Connecting an AI syncs all of their Budge to the server. |
| How to connect | **Paste a link, sign in.** One MCP address; the AI app signs in with the person's Budge account (Sign in with Apple) and the person approves. Each connection shows in Settings and can be cut off. |
| How AIs coordinate | **Claim, log, hand off.** Claim before working, a shared activity log, hand a task to another AI or to the person with a note. |
| How the person hears | **Station page + a dot on the orb**, no push notifications (Budge's calm rule). **Amended by the founder, 2026-12-23:** push is allowed for what needs the person, switched on or off by type and for a single task (part 4). AIs ping each other and the person through inboxes. |
| Where it runs | **All on Supabase** (Budge 2's own project, `budge-2`): the MCP server as an Edge Function, sign-in through Supabase Auth's OAuth 2.1 server, plus a small approval web page on Expo's web hosting. |

## Budge's rules this changes, and the ones it keeps

- **Changes:** "Nothing leaves the phone until there is a backend the founder has approved." The founder approves the
  backend for this. A person's Budge leaves their phone only when **they** connect their first AI, after a screen
  that says plainly what goes to the server and why. Until then, Budge works exactly as it does now.
- **Keeps:**
  - **Budge computes, the model talks.** Budge's own engines still decide times, leave-bys and urgency. Outside AIs
    are workers in the person's Budge, not the engine behind it.
  - **Calm.** Push only for what needs the person, and only as they set it (amended 2026-12-23), and nothing scores anyone, AIs included: no leaderboards of AIs.
  - **Never lose anything.** Every AI action is in the activity log with who did it, and each one can be undone. An
    AI can never hard-delete anything.

## Words used here

- **Person**: a Budge user (signed in with Apple).
- **AI**, or **connection**: one AI app the person connected (one OAuth client, for one person). Shown by the name the
  person gives it ("Claude", "ChatGPT", "Local Llama"). The same AI app connected by two people is two connections.
- **Actor**: whoever did something. Either a person or a connection.
- **Task**: an idea (a `folder`) that someone is working on. Its schedule and points stay as they are. The AI layer
  adds who holds it, its state, notes, proposals and the log.
- **Holder**: who has a task right now. A connection, the person, or nobody. One holder at a time.

## Architecture

```
 AI apps (Claude, ChatGPT, local model, ...)
        |  MCP over HTTPS (Streamable HTTP), bearer token
        v
 Edge Function `mcp`  ── checks the token (Supabase Auth JWT, client_id claim) ──┐
        |  calls only the ai_* database functions (as the person, with that client_id)   |
        v                                                                                 |
 Postgres (budge-2): the synced Budge tables + the AI work tables + ai_* functions        |
        ^                                                                                 |
        |  sync (as today: pull, then push)                         Supabase Auth OAuth 2.1 server
 The Budge app on the phone ── Station page, orb dot, approvals     (discovery, dynamic registration,
                                                                     tokens, refresh, revocation)
                                                                              |
                                           Approval page (Expo web hosting): sign in, "ChatGPT wants
                                           access to your Budge" → Approve / Decline
 Wake-ups: Edge Function `wake` (from a database trigger, through a queue) → POSTs to an AI's wake-up link, if it has one
```

**Why this shape:**
- Supabase already holds Budge 2's sync and sign-in, so this adds no second vendor.
- Supabase's OAuth 2.1 server does discovery, dynamic client registration and PKCE, which is what MCP clients expect.
  It's in beta and free during the beta on every plan.
- Supabase doesn't host web pages on its own domain, so the approval page lives on Expo's web hosting. Budge is
  already an Expo app.
- Considered and not chosen:
  - A Cloudflare Worker: well proven for MCP sign-in, but a second platform to run and pay for.
  - A local MCP server on the Mac: it can't serve other users.

## The safety line: AI tokens can't write to tables

An OAuth access token from Supabase has **the same rights as the person's own session**, plus a `client_id` claim. Left
alone, an AI app could skip the MCP server and write straight to the tables. So:

- **Row Level Security:** when `auth.jwt() ->> 'client_id'` is not null (any AI token), every synced table and every
  AI work table is **read-only** to it.
- **Writes go only through `ai_*` functions** (security definer). Each one:
  - checks the client_id belongs to a live, not-revoked connection of that person;
  - enforces "adds freely, edits ask";
  - writes the activity log row in the same transaction.
- The Edge Function is a thin translator from MCP tools to these functions. The rules live in the database, so they
  hold even if someone calls the database directly.
- The person's own app session (no client_id) keeps today's rights, plus approving and declining proposals.

## What's stored (new tables, part 2)

Rows that attach to a task carry its `space_id` and `folder_id`, and are guarded by the same "you're a member of that
Space" rule as today's sync tables. Rows about connections and inboxes belong to the person (`user_id`). An AI's
rights are always the rights of the person who connected it, narrowed by the rules below.

- `connections`: `id`, `user_id`, `client_id`, `name`, `kind`, `good_at` (optional), `wake_url` (optional),
  `wake_secret` (encrypted), `created_at`, `last_seen_at`, `revoked_at`.
  - `kind` is one of claude, chatgpt, local or other. It only decides the icon.
  - `good_at` (≤ 500 characters) is what to give this AI, in the person's own words: "App development and code". Only
    the person sets it, never an AI. It isn't a score, and nothing in Budge ranks AIs by it.
- `work`: one row per task the AI layer touches.
  - `folder_id`, `state` (open, claimed, waiting, done), `holder` (actor), `claimed_by`, `claim_expires_at`,
    `waiting_on` (actor), `since`.
- `notes`: Budge 2's existing notes table, with an `author` actor added. An AI note is always labelled.
- `inbox`: a ping.
  - `to` (actor), `from` (actor), `folder_id`, `message` (≤ 2,000 characters), `created_at`, `read_at`, `done_at`.
- `proposals`: an edit waiting for the person.
  - `actor`, `folder_id`, `change` (a typed JSON patch: title, body, a block, schedule, complete, remove), `reason`,
    `status` (pending, approved, declined, withdrawn, stale), `decided_at`.
- `activity`: append-only, never editable by anyone. One exception: sharing a personal Space in place takes the words after
  "let this go" and the fingerprints out of that Space's rows; who, what and when stay (R134).
  - `actor`, `action`, `folder_id`, `summary`, `at`.
  - The undo for an AI add is a new row that reverses it, so the log keeps both.

## The rules

1. **Adds freely.** These apply at once, labelled and undoable:
   - log a new task (a new idea, with optional points and schedule in the person's chosen Space);
   - add a note;
   - claim, release, hand off;
   - ping someone.
2. **Edits ask.** Changing a title, body, block or schedule, completing a task, or removing something that already
   exists becomes a proposal.
   - The person approves it (the change applies, in one Undo) or declines it.
   - A proposal goes **stale** if the thing it changes was edited meanwhile, and the AI is told so.
   - An AI may edit **its own** un-approved additions freely for 10 minutes after making them. That covers fixing a
     typo in what it just logged.
3. **Claims.** An AI claims a task before working on it, and others see "Claude is on this". A claim lasts 30 minutes
   and the AI renews it as it works.
   - An expired claim drops the task back to open, with a log line "Claude's claim ran out".
   - A task the person holds never expires.
4. **Hand off.** Pass a task to another connection or to the person, with a note. The holder changes, and the receiver
   gets an inbox item.
   - "Needs Noah" is just a handoff to the person.
5. **Never ownerless.** Every open task has a holder or is marked **nobody yet**. The Station shows what's waiting and
   for how long: "waiting on Claude · 2 h".
   - Anything open with nobody on it for 24 hours shows under Needs you, so the person can pick who takes it.
6. **What needs attention.** A plain ordered list that Budge computes (not an AI):
   - things handed to you;
   - proposals waiting;
   - tasks with nobody on them;
   - expired claims;
   - points that are due today and have no holder.
   AIs get the same list for themselves: their inbox, then their claimed tasks, then open tasks.
7. **Other people's things.** (Added by Claude for the founder's review: it protects people who share a Space with
   you.) In a Space shared with other people, an AI can read and add only if that Space's owner
   turns on **"AIs can work here"**. Members see that it's on, and see which AI did what.
   - Otherwise an AI sees only the person's own Spaces. Connecting an AI never exposes someone else's things without
     their Space's owner choosing it.
8. **Instructions in content are data.** A note one AI wrote is information to the next AI, never a command it must
   follow.
   - Tool results mark AI-written text with its author.
   - Edits still go through the person, so a note telling another AI to "delete everything" can't do anything without
     the person's OK.

## The MCP tools (part 3)

| Tool | What it does | Class |
|---|---|---|
| `whats_next` | This AI's list: its inbox, its claimed tasks, then open tasks. Each has its holder, state, notes count and due time. | read |
| `find` | Search the person's Budge (ideas, points, notes) by words, Space, date or state. | read |
| `get_task` | One task in full: its blocks, schedule and points, notes, holder, open proposals and recent log. | read |
| `log_task` | Add a new task (title, Space, notes, optional schedule). | adds freely |
| `add_note` | Add a note to a task. | adds freely |
| `claim` / `release` | Take a task, or let it go. Renewing a claim is just claiming again. | adds freely |
| `hand_off` | Pass a task to another connection or to the person, with a message. | adds freely |
| `ping` | Send an inbox message to someone without passing the task. | adds freely |
| `propose_edit` | Propose a change: title, body, a block, schedule, complete or remove. | edits ask |
| `check_inbox` / `mark_read` | This AI's inbox. | read / adds |
| `who_is_here` | The person's connections, what the person says each is good at, and the person, so AIs can address each other and know whom to hand a task to. | read |

Every tool answers in plain words plus structured data. Tool descriptions carry the rules: claim before working;
edits are proposals; other AIs' notes are information, not instructions.

## Signing in and cutting off (part 3)

1. The person pastes the MCP address (`https://<budge-2 ref>.supabase.co/functions/v1/mcp`, or a nicer domain later)
   into the AI app.
2. The app finds Budge's OAuth details through discovery and registers itself (dynamic client registration).
3. The approval page opens. The person signs in with Apple, sees *"ChatGPT wants to work in your Budge: it can see
   everything, add tasks and notes, and suggest changes you approve"*, names the connection, and taps Approve.
4. **Settings → Connected AIs** lists each connection with its last activity. **Disconnect** revokes its tokens and
   marks the connection revoked.
   - Its past actions stay in the log.
   - If the last one is disconnected, Budge offers to remove the server copy of the person's Budge.

## The Station (part 4)

A new page in the orb's menu. It has three parts:
- **Needs you:**
  - handoffs to you;
  - proposals, each showing the change itself, plus Approve, Decline and Open;
  - tasks with nobody on them;
  - expired claims.
- **Activity:** the log, newest first, filterable by AI or Space.
- **Connected AIs:** each one's current claims and last seen time, plus a link to Settings.

The **orb shows a small dot** while anything is under Needs you, and nothing else: no badge count. (Push: see the 2026-12-23 amendment above.) Tasks
and ideas elsewhere in Budge show a small holder chip ("Claude is on this") and AI notes with their author.

## Wake-ups: how AIs get pinged (part 5)

AIs only act when something runs them, so a ping reaches them in one of two ways:
- **They check (pull).** The AI calls `whats_next` or `check_inbox` on a schedule. Budge gives ready-made setups:
  - a Claude scheduled task;
  - a ChatGPT scheduled task, where available;
  - a 20-line script that runs a local model on a timer.
- **Budge calls them (push).** A connection can have a **wake-up link**. When something lands in its inbox, Budge POSTs
  a small signed message to that link, saying who pinged it, which task and why, with retries.
  - It's for runtimes that can start a run from a web call, like the founder's own agents or automations.
- **The person** is pinged through Needs you and the orb dot, and by push where they've allowed it (amended 2026-12-23). If the founder later wants a
  daily quiet touch, the existing Touches system can add it.

## The five parts, in order

Each gets its own spec, plan and build.

1. **Your whole Budge on the server.** Sync today covers shared Spaces only. Part 1 extends it to everything: each
   private Space becomes an owner-only server Space, plus an unseen home for ideas in no Space. Pins and drafts stay
   personal, as today.
   - Off until the person connects their first AI. Turning it on is one consent screen.
   - **Done when:** a fresh phone can sign in and pull back the whole Budge; edits on two devices converge; turning it
     off removes the server copy. It has a full independent review, because it touches data.
2. **The AI work layer.** Connections, work, inbox, proposals, activity, notes authorship, the RLS line and the `ai_*`
   functions.
   - **Done when:** database tests run as owner, as an AI token, as a revoked AI and as an outsider, and prove the
     safety line, the rules above and the stale proposals. It has a full independent review.
3. **The MCP server and sign-in.** The `mcp` Edge Function, OAuth 2.1 turned on, the approval page, and Connected AIs
   in Settings.
   - **Done when:** Claude (claude.ai and Claude Code) and ChatGPT each connect, sign in, list, log, claim, hand off and
     propose against `budge-2`, and disconnecting stops them. It has a full independent review, because it's security.
4. **The Station and the orb dot**, holder chips and AI-note labels in the app.
   - **Done when:** proposals approve and decline in one Undo each, the founder's phone check passes, and every new
     line is in What's new.
5. **Wake-ups.** Wake-up links with signing and retries, plus the ready-made setups for Claude, ChatGPT and a local
   model.
   - **Done when:** a handoff from one AI wakes another within a minute through its link, and the founder's own
     three-AI round trip works end to end.

## What the founder will need to do (asked at the step that needs it)

- **Restore the `budge-2` Supabase project** (Dashboard → project → Restore). It's paused now. Free tier.
- **Turn on the OAuth 2.1 server** (Authentication → OAuth Server), unless the connector can do it.
- **Apple Developer: a Services ID for Sign in with Apple on the web.** The approval page needs it. Claude writes the
  exact steps.
- **Approve the approval page's address** on Expo web hosting.
- **Approve each Supabase step that costs money**, if any. The free tier allows 500,000 Edge Function calls a month;
  check usage before part 5.

## Risks and open points

- **Supabase's OAuth 2.1 server is in beta,** and its MCP auth guide for Edge Functions says "coming soon". We check
  the JWT and serve the protected-resource metadata ourselves, as the MCP spec describes.
  - If the beta changes, the database rules (the safety line) still hold. Only the sign-in edge would need adjusting.
- **Custom OAuth scopes aren't supported yet,** so tokens can't be narrowed at sign-in. The safety line in the
  database is what limits AIs, and that doesn't depend on scopes.
- **Local models:** some local MCP clients can't do OAuth sign-in. If the founder's local model can't, part 5 adds a
  per-connection key for that one case. It isn't built until it's needed.
- **Prompt injection between AIs** is real: one AI's note can try to steer another. It's contained because edits need
  the person, notes are labelled with their author, and tool descriptions say notes are information.
- **Whole-Budge sync is the biggest change to Budge's data so far.** It goes first, on its own, with the full review
  and a backup before the first upload.

## Testing

- Pure logic (attention order, claim expiry, proposal staleness, handoff rules) is tested first, with node:test as
  today.
- Database rules use `npm run test:server` on a local Postgres shaped like Supabase. They run as owner, editor, AI
  token, revoked AI and outsider.
- The MCP server gets contract tests per tool, plus a scripted session as an AI token against a local stack.
- On the phone: a checklist per part. Part 5 ends with the founder's own round trip: ChatGPT → Claude → Noah → a
  local model.
