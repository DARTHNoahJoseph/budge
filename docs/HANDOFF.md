# Budge 2 — handoff

Last updated: 2026-12-28. Start a new session with: **"Read docs/HANDOFF.md and continue."**
What changed lately, and what is waiting on the founder at the computer: **`docs/UPDATES.md`**.

Budge 2 is Budge rebuilt to the quality of the best apps there are (Apple's own, X, Facebook,
Instagram, Things 3, Linear, Superhuman, Airbnb, Headspace, Duolingo, Spotify, Notion). Same
product and rules as Budge; a separate app. Founder: Noah.

## The bar — what we learned from the best apps (read before building anything)

We studied 12 of the best apps (Apple's own, X, Facebook, Instagram, Things 3, Linear, Superhuman, Airbnb,
Headspace, Duolingo, Spotify, Notion) and logged **325 strengths** in `docs/research/2026-10-09-great-apps-catalogue.md`.
They boil down to **ten qualities**. Every feature in Budge 2 must pass all ten — not just "work".

| | Quality | The test | How it shows up in Budge 2 |
|---|---|---|---|
| Q1 | **Instant** | Every touch answers in < 100 ms; nothing waits on a network. | Local SQLite, the screen changes before the write; no spinners; performance budgets in the tests. |
| Q2 | **Touch is physical** | Things follow the finger, carry momentum, can be interrupted; haptics confirm. | Two springs only (snappy, calm); drags with a tick per step; cards glide where they go; five haptic names. |
| Q3 | **Content first** | No chrome that isn't earning its place; type and space do the work. | The orb replaced the tab bar; large titles that shrink; one accent color; symbols with one meaning each. |
| Q4 | **Never lose anything** | Drafts survive crashes, everything can be undone, you return to where you were. | One action = one Undo (50 deep, survives relaunch); every keystroke a draft; reopens where you left off; backups before migrations; only "Delete everything" has no Undo. |
| Q5 | **One way of doing things** | Learn a gesture once, it works everywhere. | Hold-and-drag (≡) everywhere; swipe right = done; menus show their gesture; tips teach each once. |
| Q6 | **Capture from anywhere** | One gesture from any screen and the thought is safe. | Hold the orb anywhere; Tell Budge (the mic); templates; drag the orb onto a Space. |
| Q7 | **Value before asking** | You get something before the app asks you for anything. | No account; the introduction makes your first idea before asking anything; permissions asked once, in context, off by default. |
| Q8 | **Calm and respectful** | Few, meaningful touches; nothing interrupts; no guilt. | Touches only on days with something on, never at night, silent; "Not today" is a decision, not a miss. |
| Q9 | **Personal and transparent** | It's shaped to you, and it shows why. | Your wake/bed times shape every touch; "Why" behind leave-by times; Tell Budge shows what it understood before doing it. |
| Q10 | **Works for everyone** | Dynamic Type, VoiceOver, Reduce Motion, dark mode, one hand. | Text never capped; every control labelled; Reduce Motion = crossfades; light/dark/true black tested for contrast; ≥ 44 pt targets. |

**Where the apps agreed most** (the strongest signal): personal and transparent (51 strengths), content first (42),
touch is physical (36), never lose anything (30), instant (27).

**What we deliberately don't copy** (30 rejected strengths) — Budge's own rules win: **nothing scores the user** (no
streaks, points, leagues); **no wasted touches** (no engagement notifications); **no copy implies doubt**; **Budge never
tries to keep someone in the app longer** (it exists to fight wasted time); **Budge computes, the model talks** (rules
decide, AI only phrases); **nothing leaves the phone** until there is a backend the founder has approved.

**Definition of done** — a feature is done only when:
1. It passes the ten qualities above (say which ones it touches, and how, in the commit or handoff).
2. Tests first for any logic; all four checks pass (`npm test`, `npx tsc --noEmit`, `npx expo-doctor`, `npx expo export --platform ios`).
3. Anything touching data, saving, backend or security had a fresh independent review, and its Critical/Important findings are fixed.
4. Copy is in `src/strings.ts` and follows the voice rules; it's in What's new and a phone checklist.
5. `docs/AUDIT-P5.md` / the catalogue rows it answers are updated, and this handoff says where things stand.

## Right now — read this first

**2026-12-29: 0.14.0 is out.** Everything up to it is on `main` and GitHub, both server changes are on `budge-2`, and the update is
published. Next: a plan for known issues 6 and 8 (`docs/KNOWN-ISSUES-SYNC.md`), then a plan for part 3 (AIs connect). What follows, up to the
next heading, is from 2026-10-12.

**Phases 1–6, polish 1, the introduction and backlogs 2–9 are all on `main`** (pushed). **Import from Budge 1 is on
branch `feat/import-budge1`, not merged yet** (phone check: `docs/PHONE-CHECK-BUDGE1.md`). 675 tests on that branch.
What's new is **0.11.0**. Everything after 0.5.0 was built in cloud sessions (2026-10-11/12), so **it is not on the
phone yet**. On the Mac, in `~/Documents/budge-2`:
`git worktree remove --force ../budge-2-b2` (the old WIP worktree; everything in it is on `main`), `git pull`,
`npm ci` (new modules since the phone last updated: `expo-local-authentication`, `expo-calendar`), then restart the
dev server (below). Run `npx expo-doctor` there too: the cloud sessions couldn't reach Expo's servers, so 2 of its
21 checks went unchecked (19 passed). (`expo-calendar` was installed with `EXPO_OFFLINE=1 npx expo install`, which
uses the SDK's own bundled version list: `~57.0.5`.)

### The AI work layer — AI station part 2 (built 2026-12-21/28; on the server, merged into `main` at `e4b12bf` and published 2026-12-29 as EAS update group `77d1f2fb-ad59-47e5-a8b4-a9cc6181c411`) — 0.14.0

Plan: `docs/superpowers/plans/2026-12-21-ai-work-layer.md`. Every call Claude made, and what the founder decided:
`docs/superpowers/plans/2026-12-21-ai-work-layer-rulings.md`. Known issues of the sync: `docs/KNOWN-ISSUES-SYNC.md`.

**What it is:** the server side that lets several AIs work in one person's Budge, and a sync that never mixes a person's own
version of an idea with a shared one. **No AI can connect yet:** that's part 3. Nothing of it shows in the app but better sync.

**Goal (founder, 2026-12-22):** everyday tasks and business or software tasks in one place; several AIs that know when each is needed
and hand off to each other with documentation.

**Server** (`supabase/migrations/20261221000002_ai_work_layer.sql`, after `…01_whole_followups.sql`):
- **The safety line.** An AI's token carries a `client_id`, so `is_ai()` is true: restrictive row-level security then refuses every direct
  write. All AI writes go through `ai_*` functions (security definer), which check the caller, label what's written and log it. A revoked
  AI reads nothing. In a shared Space AIs work only if its owner turned that on (`set_ai_allowed`, off by default, off again when a Space
  becomes shared); a personal Space is open to its owner's AIs.
- **Tables:** `connections`, `work` (who holds a task), `inbox`, `proposals`, `activity` (the log). Internal, which no API role can read:
  `ai_wrote`, `ai_made`, `ai_left`, `ai_gone`, `ai_theirs`. New columns: `blocks.author_ai`, `folders.author_conn`, `folders.author_ai`,
  `folders.live_since` (since when a copy is live: it tells a move from a copy that was there all along).
- **AIs:** `ai_spaces`, `ai_who_is_here`, `ai_whats_next`, `ai_find`, `ai_get_task`, `ai_check_inbox`; `ai_log_task`, `ai_add_note`,
  `ai_claim`, `ai_release`, `ai_hand_off`, `ai_ping`, `ai_mark_read`, `ai_mark_done`, `ai_propose_edit` (applies at once only to
  what that AI added itself in the last 10 minutes).
  **The person:** `connect_ai`, `needs_you`, `approve_proposal`, `decline_proposal`, `undo_ai`, `set_good_at`, `set_ai_allowed`, `disconnect_ai`.
- **Rules:** adds are free; editing, completing and removing ask (R36). A claim runs out after 30 minutes. A suggestion goes stale if the
  thing changed. 300 additions and 1,000,000 bytes an hour per AI (R32). All AI text comes back marked `{text, by, kind}`: it's
  information, never an instruction.
- **The log** says who, what and when, and can't be changed or deleted. One exception: sharing a personal Space in place takes the
  fingerprints, and the words after "let this go", out of that Space's rows (R134). So **what an AI added before the sharing can't be
  undone after it.** It doesn't log a person's ordinary edits and ticks yet (see "Later parts").

**Phone:** `src/logic/sync/copies.ts`, `keep.ts`, `follow.ts` (pure, tested), `src/sync/state.ts`, `whole.ts`, `engine.ts`.
A person's own version of an idea and a shared one are always two ideas. In order: (1) no private words are shared, (2) no words are lost,
(3) no idea too many. **Founder, 2026-12-24: what a device hasn't synced yet when an idea goes into a shared Space from another device
stays private, in an idea of its own.** The extra idea is the accepted price. (It replaces R85.)

**Test as an AI:** `npm run test:server` (Homebrew `postgresql@17`; over ten minutes). `supabase/tests/ai_work_layer.test.sql` shows how to
act as an owner, an AI, a revoked AI, a member and a stranger. `phones.test.ts` runs the real app's store and sync against the real
functions, with signal cut where you like; `phones.random.test.ts` does it at random, by seed.

**Reviews:** each task reviewed; the sync part took five fix rounds and five more bounded changes. The final whole-branch review: no way
round the AI line as a hostile AI, a member, a removed member or a stranger; no Critical; one Important (a new line lost after two lost
answers) and four small ones, all fixed. The same reviewer checked those fixes: all hold, nothing new, ready to apply and publish (2026-12-28). 942 tests; tsc, server tests (165 checks) and the iOS export pass.

`npx expo-doctor` (2026-12-28) fails one check: 14 Expo packages have newer versions. This branch changes no package. Left for the next
native build, since updating them isn't part of this and `react-native-worklets` stays 0.10.1.

**Privacy: what stays on the server after sync is turned off.** The ideas in the person's own Spaces, their history and private messages
go. These stay: the names of their AIs and "good at"; messages about ideas in shared Spaces; what's in shared Spaces, as for every member;
the log's who, what and when of a Space that was shared; and, readable by nobody, ids of lines an AI made and hashes of what AIs wrote in
shared Spaces (until the first call 30 days after the Space goes). Say so in the privacy notes before part 3.

**Rules for whoever builds on this**
- **The server goes first,** then the app, the same day. All of a person's devices should update that day: with one updated and one not,
  they can show an idea differently a little more often. Nothing is lost.
- A new field on a `push_batch` op that carries meaning ships as a **new op kind**, which an older server holds; it ignores unknown fields.
- A later not-null column with a default changes every fingerprint, and makes waiting suggestions stale, unless `row_print` leaves it out.
- `keep_author` blocks any plan in which the app itself writes who wrote a line.
- Whoever calls `undo_ai` or an `ai_*` function tries once more on `40P01` (R34).
- A change over 200 writes can still show half of itself on another phone for one pull. It heals on the next.
- After an idea becomes two, one line of text in the app should say why (two with the same name look like a fault). Soon.

**Before part 3 goes live (AIs connecting)**
1. **R12, first:** does every Supabase OAuth token carry `client_id`, also after a refresh, and no person's token? What can such a token do
   on Auth's own endpoints (change the email or password)? Disconnect must also take back the OAuth grant. The whole safety line rests on
   the first.
2. **Pull in pages** (R32): a full read of 100,000 lines was 53 MB.
3. **m-2:** an AI's note that lands in the second a phone moves the idea is on no phone. Must be fixed.
4. Call `ai_*` functions with named arguments (R20). `hand_off`'s description asks for four things: what's done, what's left, where it is,
   what's needed (R72). Column grants on `connections` when secrets come (part 5).
5. **Founder's steps:** an Apple Services ID; turning on Supabase's OAuth server; approving the sign-in page's address.
6. No real client information in Budge until the AI connection has passed its own security review.

**For part 4 (the Station):** read `needs_you()` (`{items, more}`, at most 200) and `ai_find(state => 'claimed' / 'waiting')`, never `work`;
name actors from their ids, not the log's text (R16); "due today, nobody on it" is worked out on the phone (R84); a handoff can come with
no Space and no title.

**Right after shipping: the "R79" task.** Old, rare losses with one cause, a move that doesn't know what's at the other end. Start with 6 (removed from
a shared Space in the middle of a move: every word gone) and 8 (words put only in one shared Space reach another when the first ends), then the
deleted ideas that come back. All in `docs/KNOWN-ISSUES-SYNC.md`.

**Later parts, decided by the founder on 2026-12-23** (each gets its own spec, approved before it's built). Order: part 3 (AIs connect; Twenty works
through them from here) → part 4 (the Station, with notification controls) → part 5 (wake-ups) → the direct Twenty connection →
workflows, starting with stock.
- **Push notifications** for what needs the person, which they can turn on and off by type and for a single task. This replaces "no push"
  in the station spec.
- **Workflows run without asking each time** once set: stock at 50%, at 10%, "could run out by…", a reorder the AIs handle, an alert if something
  comes up, "good news, ordered, expect it by…". Everywhere else, edits still ask. Claude's suggestion, not decided: a limit per order and per
  month, and approved suppliers.
- **Twenty** is the business side, connected both ways: through the AIs, and directly. **Stock counts live in InvenTree.**
- **Client companies** in the trades come first once this is out. Each one's data stays apart.
- **A paper trail:** who or what handled a task at each step, people and connected systems too. It must be able to be exported, and that's
  offered before a Space is deleted. It has to live with R134, above.
- **Client history:** 12 months kept; at 15 months the oldest 3 are exported and, once that's safely saved, cleared. Open work always stays.
  Clearing needs a narrow, reviewed way past `guard_activity`.

**Founder's answers, 2026-12-28:**
- **All the AIs get connected:** Claude, ChatGPT and the local one (Qwen 3.5 9B in Ollama on the Mac mini), so part 3 plans sign-in for all three.
- **The business side starts with folders that hold the steps in order,** "simple as baking a bread". Design it around one real example from the founder (asked for, not given yet).
- **Budge is only for us** until someone understands it completely the first time they use it.
- **Order limits and suppliers are agreed with each business.** Until then no AI orders anything for it.

### Whole-Budge sync follow-ups (2026-12-21; on the server, merged and published 2026-12-29 with the AI work layer, above)

Plan (every decision made during the build is listed at its end):
`docs/superpowers/plans/2026-12-21-whole-budge-followups.md`. It clears part 1's known issues before part 2.

**Server** (`supabase/migrations/20261221000001_whole_followups.sql`, one migration, not applied):
- `blank_orphans(sid)` (internal): lines, times and check-ins left live under a deleted idea are deleted and blanked,
  with their history, when a Space is shared in place (`share_personal`) or someone joins (`join_space`).
- `spaces.shared_txid`: a Space shared in place sends all its live rows once to every phone of yours (`pull` and
  `pull_whole`), older builds and switch-off phones included. Tombstones still go only by their own stamp.
- `spaces_personal_ref`: one personal Space per owner and phone Space; a second is refused (23505), and `makePersonal`
  then finds the first by its tag.
- `push_batch(ops)`: a phone's batch of writes in one transaction (security invoker: row-level security, grants and
  triggers apply as to the table API). A write refused for good (23…, 22…, 42…) is undone alone and reported; any
  other error fails the call and the phone keeps the batch. Something the server doesn't know yet (an op, a table, a
  column) fails the call too (0A000): it's held on the phone, not dropped. `restamp` re-stamps your placement only
  while it's live (never makes one, never brings one back).

**Phone:** `src/sync/whole.ts` (whole-Budge parts of the engine) and `src/sync/state.ts` (shared kv helpers, so the
two never import each other); `src/logic/sync/homes.ts` (`nextHomes`, pure); `push()` sends each batch of 200 with
`remote.pushBatch` (one call; misses and strays in a second); the store queues each write's pushes in `ORDER`
(`inOrder`), so a batch boundary inside one change can't bring a deleted idea back; an idea moved into a shared Space
re-stamps your placement in the Space it stays in, so your other phones keep it there.

**Reviews:** every task reviewed (Task 2b needed one fix round); the final whole-branch review found no Critical and
one Important (a column the server didn't have yet was dropped from the queue for good). It and three Minors are fixed
(`3ea4d05`, `c6ea06f`, `e5c95aa`); the other findings are known issues below, or were judged polish. 846 tests; tsc
clean; server tests (shared_spaces, whole_budge, whole_followups, overlapping commits) and the iOS export pass. Known
issues it leaves: in part 1's list below, "Found while building the follow-ups".

**Deploy rule:** add a new server column (a migration) before any phone build sends it. A build that sends one too
early loses nothing (the server holds the whole batch and the phone keeps it queued), but that phone's sync stalls
until the server catches up.

**Applied 2026-12-29** (server versions `20261229050550` whole_followups, `20261229055738` ai_work_layer). Both stored statements have the same
sha256 as the files; no doubled Spaces, and no data on the server yet. The security advisor flags only what's meant: five internal tables with no
policy, and the 33 functions signed-in people may call. For next time: a migration's Approve box shows only in the Mac's Claude window and runs out
after 10 minutes, and a big file takes about as long to send, so agree on the time first.

**Apply note (follow-ups and part 2), as it was done:** in one sitting, with the founder at the
Mac (the connector's confirmation, part 1's "Apply note" below):
1. Before applying `20261221000001_whole_followups.sql` to `budge-2`, run
   `select owner_id, client_ref, count(*) from public.spaces where client_ref is not null group by 1,2 having count(*) > 1`.
   It must return no rows. Any duplicates are the founder's call.
2. Apply it, then `20261221000002_ai_work_layer.sql` (each is one transaction, so nothing is half-applied). If an answer is lost and a second
   try says "already exists", it's in: check, don't repeat.
3. Only then merge and publish. This build needs `push_batch` on the server; without it, every push stalls (nothing
   is lost).

### Whole-Budge sync — AI station part 1 (2026-12-19/21; merged into `main` 2026-12-21 at `7488e3a`, published as EAS update group `3f39af62-7a72-4d18-842d-ec1fbccc38a5`) — 0.13.0

Spec: `docs/superpowers/specs/2026-12-19-budge-ai-station-design.md` (part 1). Plan:
`docs/superpowers/plans/2026-12-19-whole-budge-sync.md`. Phone check: `docs/PHONE-CHECK-WHOLE.md`.

**What it does:** Settings → Your data → **Keep a copy on Budge's server**. On: every Space, idea, line, time and note
goes to the server (pins, Space order and drafts stay on the phone); a second phone with the same Apple ID gets it all.
Off: the server copy is deleted in one step (`disable_whole()`), every phone keeps everything. Off is the default, and
off behaves as before.

**Server** (`supabase/migrations/20261219000001_whole_budge.sql`, applied to `budge-2` 2026-12-20 as `whole_budge`; the decisions made during the build: `docs/superpowers/plans/2026-12-19-whole-budge-sync-rulings.md`):
- `spaces.personal` (owner-only, never invited to or joined) and `spaces.unsorted` (one per person, for ideas in no
  Space; never shown as a Space). `guard_personal` trigger; becoming personal deletes the Space's invites.
- `placements(owner_id, space_id, folder_id, deleted_at)`: which of your Spaces each idea shows in. Owner-only.
- `pull(since)` (older builds) leaves out personal Spaces, their rows and placements, so an older build never shows
  your copy; `pull_whole(since)` (this build, always) returns everything.
- `share_personal(sid)`: sharing one of your own Spaces in place blanks what was deleted there first.
- Tests: `npm run test:server` (Homebrew `postgresql@17`, installed 2026-12-19) — shared_spaces, whole_budge,
  overlapping commits.

**Phone:** `src/logic/sync/outgoing.ts`, `incoming.ts` (pure, tested), `src/sync/engine.ts` (turn on/off, keep up,
strays swept every sync), `remote.ts`, `flows.ts`, `app/settings.tsx`. A backup `before-whole-*.json` is written
when it's turned on; Restore offers it.

**Reviews:** each of 5 tasks reviewed (task 4 took 5 fix rounds); a final whole-branch review found 1 Critical
(a time assigned to someone not in the idea's new Space was refused by the server and then deleted on your own
phones — with the switch off too) and 5 Important (duplicated Spaces after off/on with two phones, revived invites,
deleted content shown to a new member, older builds showing the copy, a split pull undoing a delete). All fixed and
re-reviewed. 820 tests; tsc clean; iOS export ok.

**Known issues (fix before sharing in place reaches many people, or before part 3):**

Fixed by the follow-ups (`docs/superpowers/plans/2026-12-21-whole-budge-followups.md`, section below; built on
`feat/station-2`, not on the server or the phone yet):
- ~~A live line under a deleted idea (left by switch-off/old builds leaving a Space, or a push that failed halfway) still
  reaches someone who joins that Space later — true of shared Spaces before this work too; `share_personal` doesn't
  blank it. Follow-up migration (`create or replace share_personal`).~~ `blank_orphans`, on share and on join.
- ~~A Space shared in place reaches your own phones that have the switch off, or are on an old build, without its earlier
  ideas (they're not "fresh" joiners). Follow-up: a `shared_txid` that `pull` treats as a fresh join.~~ `shared_txid`
  (live rows only).
- ~~Two phones turning it on in the same moment can each make the same Space once. Follow-up: unique index
  `spaces(owner_id, client_ref) where personal`.~~ `spaces_personal_ref`; the second phone finds the first by its tag.
- ~~Split pulls: each table goes up as its own request, so another phone can pull between them (narrow windows: a line
  edit lost during someone's move, a split delete). Before part 3 (AIs editing at once): one atomic batch-push RPC.~~
  `push_batch`: one transaction per batch of 200, and each change's writes queued in the server's order.

Still open:
- A time's assignment is checked against the last pulled member list (someone who just joined or left is a window).
- Sharing in place races a delete committing at the same moment; a deleted check-in's id keeps its date.
- Restoring the before-the-copy backup replaces what's there without saving it first (like Restore before import).
- The sweep of stray server rows retries forever on a permanent refusal.
- Status line says only On/Off (no "last synced").

Found while building the follow-ups (open; none loses anything):
- **Stop sharing can keep failing.** If a Space you share also has a personal twin on the server (the same phone Space
  made twice), "Stop sharing" fails every time (23505 in `leave()`). Everyone else has already been removed by then;
  nothing is lost.
- **A full pull every sync.** If `makePersonal` hits a 23505 that the pull can't resolve (the twin is linked under
  another phone id), that phone runs a full pull on every sync. It costs battery and data only.
- **Big batches.** A batch of over 64 writes takes more than 64 savepoints, which briefly slows other sessions on the
  server. Two of one person's phones can deadlock each other (40P01); that error isn't a refusal, so the batch stays
  queued and goes next time.
- **Older builds.** A build that still writes over REST (table by table) keeps the split-pull race, and the "leaves
  your own Space" bug, for its own writes until it updates.
- **A pulled home wins over writes still queued here.** `nextHomes` takes a pulled home even when this phone has writes
  for that idea queued. This race was already there; the `shared_txid` re-send adds one more way to hit it.
- **Rolling back an update.** If an over-the-air rollback goes back to the part-1 bundle while re-stamps are queued, a
  re-stamp could be sent as a `place` (and could bring back a link you took away on another phone).

**Before part 2:** ~~move the whole-Budge parts of `engine.ts` (about 800 lines) into `src/sync/whole.ts`, and make
`pull()`'s homes calculation a pure tested function.~~ Done 2026-12-21 (follow-ups, Task 1): `src/sync/whole.ts`,
`src/logic/sync/homes.ts`.

**Apply note:** the Supabase connector's `apply_migration` asks for a confirmation (the function bodies contain
`delete`) that shows only in the Claude window on the Mac and expires after 10 minutes — apply migrations while the
founder is at the Mac, or they paste the file into the SQL editor. Security advisor after applying: 5 expected WARNs
(is_member, is_owner, is_personal, join_space, share_personal are callable when signed in — by design; anon can't).

### Tell Budge is a conversation (founder's ask, 2026-10-23) — 0.12.0

Home's top-right mic is now a **+**; it opens `app/tell.tsx` as a chat page (like a new Claude conversation):
Budge asks, the examples are tappable bubbles, the message box sits at the bottom (sits on the keyboard: the
keyboard's overlap with the sheet, measured in the window, so it is right in a pageSheet) with a **mic to tap** and a send arrow once there's text. Each sent message gets Budge's
answer ("Budge will …"); only the latest has **Do it**. The message box (draft `tell`) and the sent messages (draft
`tell.thread`, JSON) survive closing and relaunch (Q4); the pencil starts over, with Undo. Understanding, `applyPlan`
and the Undo entry are unchanged (no data or store change). Phone check: `docs/PHONE-CHECK-P6.md` rows 1–2a, 12–13a.

### Phase 6 — Tell Budge (founder's ask, 2026-10-12)

The mic at the top of Home (and the "Tell Budge" search command) opens `app/tell.tsx`: say or type it → Budge shows
what it understood ("In Work · A new folder: Work · 6 times: …") → **Do it** applies it in one undo entry
(`store.applyPlan`). Phone check: `docs/PHONE-CHECK-P6.md`. Independently reviewed; the Critical (times with minutes
split on the colon) and all Important/Minor findings fixed.
- **Understanding** — `src/logic/voice/understand.ts`, rules only, on the phone ("Budge computes"); 37 tests in
  `understand.test.ts` from real phrasings: spoken numbers (only near time words), which Space ("in my work space",
  "@work", "in Work" — never "go to work"), a span ("for the next two weeks", "next week", "this week"), the title
  ("my work schedule" → Work; reuses an existing folder of that name), several days, day ranges ("Monday through
  Friday"), two spans in a day, noon/midnight, lists into folders, new Spaces, and the buttons by voice (pin, unpin,
  mark done, move to a Space, open). Anything else reads as a thought, like Capture.
- **Several times per folder** — the engine always expanded each schedule row; now the store (`removeSchedule`,
  `updateSchedule(…, scheduleId)`, travel for all, `applyPlan` never adds a time the folder already has), the folder
  screen (times listed, Remove each), resize (by the block's `scheduleId`), Home ("Tomorrow · 9am–5pm · +5 more"),
  the weekly target (all weekly days together) and Markdown export follow. `setSchedule` (replaces all) has no app
  callers now.
- **Listening** — `src/voice/speech.ts` looks up `ExpoSpeechRecognition` at runtime. **In Expo Go there is none**, so
  the sheet opens the keyboard and the person taps the keyboard's own mic. In a development build with
  `expo-speech-recognition` installed, Budge's mic listens itself — no code change needed.

**Home "Ways to start"** (founder: "the home page is empty", 2026-10-12): while Home has fewer than 6 folders, cards
that each do the thing — Tell Budge, catch a thought, make a Space, start from a template, see your day, bring in
your calendar (`src/logic/board/starters.ts`, `src/board/StartCards.tsx`); each goes once done; "Hide these" for good
(kv `starters.hidden`). Capture offers four starter templates until you save your own (`STARTER_TEMPLATES`).

**Apple Developer account: active 2026-10-19** (founder). Plan: build Phase 7 with **EAS** once it's
active (installs over the air, no 7-day re-install, and TestFlight from the same account). Until then, Phase 7's code
can be prepared on a branch (and tried with Xcode on the Mac if wanted).

**Shared Spaces (founder's idea, 2026-10-14):** spec in `docs/superpowers/specs/2026-10-14-shared-spaces.md` —
share a Space with other people; everyone adds, edits, ticks and checks in. Needs the backend (Phase 8, after the
development build). **Founder decided 2026-10-19:** own Supabase project on the free tier; owner + editors; assigning
points to a person in the first version; up to 10 members. **Budge 2's Supabase project:** `budge-2`, ref
`cjqqpokymxlrwvbjlllr`, us-west-1, free tier, created 2026-10-19 (empty). To make room, Budge's `budge-dev` was
paused (founder approved; restore it from the Supabase dashboard if Budge needs it — that pauses nothing else, but
two active free projects is the limit). Never touch `budge-prod`.
### Phase 8 — shared Spaces (branch `phase-8`, from `phase-7`; in progress)

**Server** (`supabase/migrations/`, both applied to `budge-2`): `shared_spaces` (2026-10-20) and
`owner_reads_new_space`, `space_client_ref`. Two independent security reviews, every Important finding fixed and tested.
`npm run test:server` runs them on a local Postgres shaped like Supabase (as owner, editor, outsider, signed out; plus an
overlapping-commit sync test). Supabase's security advisor: 3 expected WARNs (join_space, is_member, is_owner are
callable when signed in — by design; they only answer about yourself). Note: the Supabase MCP `apply_migration` hangs on
statements it counts as destructive (`drop …`) — use `alter …` where possible.

**Phone** (all queued and saved in one transaction; private Spaces never leave the phone):
- `src/data/schema.ts` migration 5: `outbox` (kind whole / patch / tombstone), `assigned_to` on schedules/occurrences.
  `store.ts`: every action (undo too) queues what it sends via the `outgoing` hook (`syncHook`), with sync state, in
  the action's own transaction; `applyRemote` (not undoable, not sent back) also rebases Undo: other people's newer
  fields go into Undo's memory, and an Undo of something made here that someone else changed is retired whole.
  Sync state in kv `sync.*` (`v1` cursor + Space map + lost-share tag, `members`, `me`, `homes`): never exported;
  an import keeps the Space map and pulls again from the start; Delete everything signs out.
- `src/logic/sync/outgoing.ts` + `incoming.ts` (pure, tested): **only changed fields are sent** (pins and bar order
  never); a folder lives in one server Space — its sticky *home* — and adding it to another shared Space shows it
  there on this phone only; unsent fields win over a pull; a row deleted there while this phone has edits for it comes
  back for everyone; leaving removes the Space (stopping sharing keeps it; being removed keeps unsent work, private).
- `src/sync/engine.ts`: pull, then push. A change the server has no row for sends the row whole (a folder with its
  lines). Shares are tagged (`spaces.client_ref`) so a lost answer is found, never duplicated. Folders re-home whenever
  the shared Spaces change. Two-phone tests against a fake server (`engine.test.ts`), including every case the reviews
  proved. `remote.ts` (supabase-js, Sign in with Apple, Keychain session), `flows.ts`.
- **Assigning (founder: first version):** folder → a time → "For everyone / me / Sam" (`store.assignSchedule`,
  undoable). `toEngine(…, me)` leaves times assigned to someone else out of Today, Calendar, the widget and nudges.
- **Reviews:** server ×2, phone ×4 — every Critical/Important fixed,
  each as a test.
- **Phone check:** `docs/PHONE-CHECK-P8.md` (two iPhones).
- **Not yet:** "who added it" initials, gathered Updates ("Sam added Groceries"), deleting your account in the app
  (Edge Function), handing a Space over, quotas, live updates (private Broadcast). Phone check with two phones after the
  development build.
- **Needs the development build:** Sign in with Apple (`expo-apple-authentication`; in Expo Go Apple's token is for
  Expo Go, which Supabase rejects) — so sharing is tried on the dev build.

**Founder steps for sharing** (once): Supabase dashboard → project `budge-2` → Authentication → Sign In / Providers →
**Apple** → enable; Client IDs: `com.darthnoahjoseph.budge2`; save (no secret key needed for the in-app sign-in).

### Phase 7 — the development build (prepared 2026-10-12; Apple Developer account active 2026-10-19; branch `phase-7`, **not merged until the first EAS build works**)

Founder OK'd the rule change and EAS (Apple Developer account **active 2026-10-19**). On `phase-7`:
- **Needs the development build** (not in Expo Go): `expo-dev-client`, `expo-speech-recognition` (Tell Budge
  listens itself), `expo-widgets` (+ `@expo/ui`: the "Budge 2 — Next" widget — small, medium, Lock Screen — and the
  "BudgeNow" Live Activity), `expo-share-intent` (share sheet → Capture). All installed with
  `EXPO_OFFLINE=1 npx expo install`; each also looks itself up at runtime, so nothing breaks where it's absent.
- **Updates over the air (2026-10-20, founder):** `expo-updates` + EAS Update. Builds take their profile's channel
  (`development`, `preview`, `production` in `eas.json`); `runtimeVersion` follows the app version (`app.json`
  `version`). A JavaScript-only fix reaches installed builds with `eas update --channel preview --message "…"` — the
  phone downloads it in the background and runs it on the next open. A new native module, or a new app version, needs
  a new build (`eas build --profile preview --platform ios`).
- What to show is pure and tested: `src/logic/widgets/glance.ts` (next point, the widget's timeline for the rest of
  the day, when a Live Activity runs: a point on now, or within an hour of a leave-by) and
  `src/logic/capture/shared.ts`. Wiring: `src/widgets/layouts.tsx` (SwiftUI via Expo UI, `'widget'` directive —
  verified stringified in the bundle), `src/widgets/useGlance.ts`, `src/widgets/useSharedIn.ts`; Settings → "Live
  Activity for what's on now" (kv `live.v1`).
- **Siri / Shortcuts without native code:** `budge2://tell?say=…` opens Tell Budge with the words written in (works
  in Expo Go too). Recipe in `docs/PHONE-CHECK-P7.md` row 8.
- `eas.json` (development / preview / production). `npx expo prebuild --platform ios` was run on a scratch copy:
  it makes the app, `Budge2Share` and `ExpoWidgetsTarget` targets with the shared App Group
  `group.com.darthnoahjoseph.budge2`. The Swift can only be compiled by EAS/Xcode — expect a fix round after the
  first build.
- **Founder's steps:** `docs/FIRST-EAS-BUILD.md`. Phone check: `docs/PHONE-CHECK-P7.md`. Ten qualities: Q6 (capture
  from anywhere: share sheet, Siri, voice), Q8 (calm: a Live Activity only while it matters, switchable), Q1 (the
  widget moves on by itself, no network), Q9 (the widget is your day, nothing else).

**Waiting on the founder — the development build (Phase 7):** `docs/superpowers/plans/2026-10-12-phase-7-development-build.md`.
It needs a CLAUDE.md rule change ("only modules Expo Go includes") and a choice: Xcode on the Mac (free, re-install
every 7 days) or EAS + the Apple Developer Program ($99/yr, also TestFlight). It unlocks Tell Budge's own listening,
widgets, Live Activities, Siri/Shortcuts and the share extension.

### Where Budge 2 stands against the catalogue (2026-10-12)

Of the 325 strengths in the catalogue, 30 are rejected (they break Budge's rules), leaving **295 to have**:
- **All 262 rows tagged P1–P5 are settled** (`docs/AUDIT-P5.md`: 0 Partial, 0 Gap). 248 built, 8 N/A, 6 Deferred
  with a recorded reason (founder's art, founder's call, or a ruling).
- **Of the 33 "Later" rows, 6 are built** (calendar events, Reminders import, templates ×2, weekly look, tags-as-filters)
  and 1 is N/A (iPad). **26 remain, every one gated:**
  - **Development build** (free; TestFlight needs the $99/yr Apple Developer account): widgets ×3, Live Activities,
    App Intents / Siri / Shortcuts, share extension.
  - **Backend** (its own Supabase project — ask about cost first): Sign in with Apple, sync ×3, consistent across
    devices ×2, shared Spaces / groups / collaboration / sharing / wishlists, comments, version history, PMF survey.
  - **Founder's character art**: characters with emotion, inclusive cast, buddies (+ the Field Guide's words).
  - **AI that talks** ("Budge computes; the model talks"): writing help, summaries, narration, AI in the page.
  - **Founder's call**: the long-journey "path" view.
- In short: **everything buildable in Expo Go without a backend is built** (254 of the 295, 86%). The next real step is
  a **development build**, then the backend, then the art.

Backlogs 6–9, built (phone check: `docs/PHONE-CHECK-B6-9.md`; one independent review across all four, its Important
finding — the Reminders import always failing — and all Minors fixed):
- **Home**: order (Most recent / Newest made / A–Z) and a color filter that composes with the Space (`homeSections`
  view, kv `home.view`); cards glide where they go (Reanimated layout transitions, none on load / scope change);
  drag to select several in Select (`sweep`); a Search pill once the title scrolls away (`Screen` `compactAction`);
  drag the orb onto a Space chip to capture there (`orbTargets`, Orb `sendHome`, Capture `space` param).
- **Spaces have symbols** — **migration 4** (`spaces.symbol`, nullable). `OLDEST_IMPORT = 3` in `transfer.ts`:
  exports from version 3 still import (only nullable columns were added since). Exports carry the database's own
  version. A migration that changes or drops a column must move `OLDEST_IMPORT` up.
- **Today**: week peek (`weekPeek`), unseen dot on new Updates and Updates grouped by folder (`groupByFolder` among
  the top 5; `about` on each Update), symbol + color per part of the day (`DAY_PART`, `legible`), the orb's "done"
  glow (`orbDone`), gesture tips once (`tips.seen`).
- **Phone calendar, read-only** (Settings → Show my calendar; kv `calendar.events`, phone-local): Today's "From
  your calendar" and Day view (timed as grey blocks, all-day as a strip). Uses **`expo-calendar/legacy`** — the new
  API is stubbed in Expo Go.
- **Templates** (`templates.v1`; save from a folder, chips in empty Capture) and **Reminders import** (Settings → Your
  data), both through `store.createFolderWith` (one undo entry).
- **Sunday look at the week** (touch kind `weekly`, Sundays 6pm, only when something is on; Settings → Touches).
- **Performance budgets** in the tests (`src/data/perf.test.ts`); **every user-facing line is in `strings.ts`**.

Backlog 5, built (phone check: `docs/PHONE-CHECK-B5.md`; independently reviewed, Important findings fixed):
- **Fold headings in a folder**: `src/logic/folder/fold.ts` (tested), kv `folds.v1` {folderId: headingIds}; a line
  added or moved into a folded section unfolds it (`reveal`); any structural edit (kind change, move, delete) keeps
  what was showing in view (`keepShown` / `toUnfold`); a folded heading has no drag handle (its section would stay behind).
- **Touches**: a leave-by heads-up is `timeSensitive`, the brief `active`; **always silent** (`sound: false` — they
  used to play the default sound when the app was closed). `delivery()` in `src/logic/touches/plan.ts`.
  (expo-notifications 57 ignores `threadIdentifier`, so touches aren't threaded.)
- **Search browse grid** (empty query): `src/logic/search/browse.ts` (tested), `app/search.tsx`.
- **Strings**: toasts and accessibility labels moved to `S.toasts` / `S.a11y`. Still literal: Settings' section
  titles and some onboarding copy.
- Deferred minor: folds of a deleted folder are pruned on the next fold toggle, so undoing that delete loses its folds.

Backlog 4, built (phone check: `docs/PHONE-CHECK-B4.md`; touches pins and Spaces, so independently reviewed — the
one Important finding, a drop "back in place" moving a pin past hidden pins, is fixed with `movesPin`):
Home → Select → every card has ≡: drag it up into Pinned (pins it there; a dashed "Drag here to pin" box when there
are no pins) or onto a Space chip (adds it, Undo toast). `homeDrop` / `movesPin` (`src/logic/board/homeDrop.ts`,
tested), `store.pinAt` (tested), `app/(tabs)/index.tsx` (measures with `measureInWindow` at drag start, pins again
at drop), `SpaceBar` chip refs + `Chip` `hot`. The founder's two questions were answered by default ("move forward"):
no hand-set order for unpinned folders (most recent stays); Home by time of day ruled out (audit: Deferred).

Backlog 3, built (phone check: `docs/PHONE-CHECK-B3.md`; UI only, no data — no independent review needed):

| Item | Where |
|---|---|
| Re-tap the page you're on in the orb's fan: Home/Today scroll to top, Calendar back to today; re-tapping the current Space too | `src/logic/app/retap.ts` (tested), `Screen` `retapKey`, `src/orb/OrbFan.tsx`, `app/(tabs)/calendar.tsx` |
| Symbol effects: a new pin bounces in, a point marked done, a Select tick — once, never on load, never with Reduce Motion | `src/ui/Sym.tsx`, `justPinned` in `src/logic/app/recent.ts` (tested), `FolderCard`, `PointRow` |
| A Space's color washes into Home's page (8%, crossfade; true black stays black) | `src/design/tint.ts` (contrast tested on every theme × color), `Screen` `tint` |
| Menus show their gesture: Today's fan "swipe →/←", the `/` menu `#` and `[]`, Move → "Or Select, then drag ≡" | `fanOptions` hint (tested), `src/today/FanLayer.tsx`, `src/folder/SlashMenu.tsx`, `FolderCard` |

Backlog 2, built (phone check: `docs/PHONE-CHECK-B2.md`):

| Item | Where |
|---|---|
| Resize a point in Day view: hold its bottom edge, drag; snaps 15 min; tick per step; Undo "Now 7–8:30am". Changes the folder's schedule (every repeat). Only a schedule's own regular point resizes — a moved/postponed one doesn't (`isResizable`) | `store.updateSchedule`, `resizedDuration` + `isResizable` (`src/logic/calendar/geometry.ts`), `src/calendar/DayView.tsx`, `app/(tabs)/calendar.tsx` |
| "N new updates" pill on Today: only for Updates that arrive while scrolled down; at the top, what's shown counts as seen | `newSince` / `withSeen` (`src/logic/today/newUpdates.ts`), kv `updates.seen`, `app/(tabs)/today.tsx` |
| Optional lock with Face ID (Touch ID / passcode by phone): on launch and after > 1 min away. Cover is a `FullWindowOverlay` (above open sheets — an RN Modal can't be). Passcode fallback; a phone that can no longer authenticate opens (never a lock-out). Launch restore / What's new wait for unlock; no shake-undo while locked; a link opened while locked is sent back | `src/logic/app/lock.ts` (state machine, tested), `src/lock/LockGate.tsx`, `app/_layout.tsx`, Settings → Lock (kv `lock.v1`, authenticate to turn on and off) |
| Drag pinned folders to reorder: Home → Select → hold a pin's ≡ handle (VoiceOver: Move up/down actions) | `app/(tabs)/index.tsx`, `src/board/FolderCard.tsx`, `dropLineY` in `src/logic/folder/reorder.ts`, `store.movePin` |

Two independent reviews ran; everything Critical/Important is fixed. **Deferred minors:** the app-switcher picture
may still show content (the cover is drawn on 'background', iOS may snapshot first); a shake-undo Alert already up
when the app leaves stays above the cover; a link that switches *tabs* while locked isn't undone (it's under the
cover anyway).

**Dev server:** Terminal tab "Budge 2 dev server (tunnel)" in `~/Documents/budge-2` (on `main`):
`npx expo start --tunnel --port 8082` → **`exp://ismysdu-darthdaddy-8082.exp.direct`**. `.expo/settings.json` must keep
`"urlRandomness": "ismysdu"` or the address changes and the founder's phone can't find it. After a restart, check
from outside: `curl -s -H "expo-platform: ios" https://ismysdu-darthdaddy-8082.exp.direct/` returns the manifest.
Expo project: **@darthdaddy/budge-2** (founder opens it from Expo Go → Development servers).

**Waiting on the founder:** phone checks (`docs/PHONE-CHECK-P2…P5.md`, `docs/PHONE-CHECK-INTRO.md`, `docs/PHONE-CHECK-B2.md`, `docs/PHONE-CHECK-B3.md`, `docs/PHONE-CHECK-B4.md`, `docs/PHONE-CHECK-B5.md`, `docs/PHONE-CHECK-B6-9.md`, `docs/PHONE-CHECK-P6.md`, `docs/PHONE-CHECK-BUDGE1.md`) — the founder has said
"looks good / move forward" throughout; nothing outstanding reported.

**How we've worked (keep doing it):** founder says "go / move forward" → plan briefly → build test-first →
all four checks → fresh independent review (opus subagent) for anything touching data → fix (Important always;
Minors to a "deferred" list in the ledger) → merge to `main` → make sure the phone gets it (bundle via the tunnel) →
plain-words summary. Ledgers: `.superpowers/sdd/*` (git-ignored, in the main checkout).

**Backlog next:** nothing buildable is left in the catalogue without a development build, a backend or the founder's
art (see "Where Budge 2 stands" above). Next phase, recommended: **the development build** (expo-dev-client, then
widgets / Live Activities / Shortcuts / share extension). Then Supabase (ask first: cost), Sign in with Apple, TestFlight
(Apple Developer account), the founder's character art, the three-month reflection (needs folder history).

## Where things are

| What | Where |
|---|---|
| Code | `~/Documents/budge-2` → GitHub `DARTHNoahJoseph/budge-2` (private) |
| Design | `docs/superpowers/specs/2026-10-09-budge-2-design.md` |
| Research (12 apps, 325 strengths) | `docs/research/2026-10-09-great-apps-catalogue.md` — the P5 audit walks every row |
| Plans | `docs/superpowers/plans/` |
| Logic copied from Budge | `src/logic/PORTED.md` (from budge-app `3a6520b`; owned by Budge 2 now) |
| Dev server | Terminal tab "Budge 2 dev server (tunnel)": `npx expo start --tunnel --port 8082 --clear` → `exp://ismysdu-darthdaddy-8082.exp.direct` |

Kept apart from Budge: name "Budge 2", bundle id `com.darthnoahjoseph.budge2`, scheme `budge2`,
database `budge2.db`, port 8082, no backend. Nothing is shared at runtime or in code.

## What's built (Phase 1)

- **Expo SDK 57**, React Native 0.86.3, Reanimated 4.5.1 + worklets **0.10.1**, expo-router native tabs.
- **Design tokens** (`src/design/`): palettes for light, dark and true black, tested against WCAG
  (body text AAA, secondary AA, accent ≥ 3:1, text on accent AA); iOS type scale in Rubik/Fraunces;
  4-pt spacing; two springs (`snappy` never overshoots, `calm` soft) + crossfade for Reduce Motion;
  a five-name haptic vocabulary.
- **Data** (`src/data/`): SQLite (`budge2.db`, WAL) through one synchronous `Sql` interface;
  versioned migrations (all spec tables); a store that shows every change at once, writes it in
  one transaction with its undo entry, and rolls the screen back if the write fails (one quiet
  toast). Undo (50 deep) and drafts survive force-quit. An older database is snapshotted with
  `VACUUM INTO` before migrating.
- **UI primitives** (`src/ui/`): Text (Dynamic Type, never capped), Pressable (press-in on every
  touchable, optional haptic, ≥ 44 pt), Screen (orb lane + large title), Empty, Toast, ThemeProvider.
- **The orb** (`src/orb/`, adapted from Budge): launch screen (big, then glides), tap = menu (glass
  panel), hold and let go = capture, hold and move = drag (spot saved). The touch is a tested tracker
  (`src/logic/orb/gesture.ts`): a cancelled swipe never drags; jitter is measured from the hold. VoiceOver actions.
- **Screens**: Home (thoughts land as rows), Today and Calendar (empty states), Capture (stub:
  saves on every keystroke), Settings (look: system / light / dark / true black).
- **Tests**: 162 (`npm test`) — Budge's 112 ported unchanged + tokens, schema, store, orb rules.

## What's built (Phase 2)

- **Store v2** (`src/data/store.ts`): generic rows; one action = one undo entry (snapshots of every row it
  touched); typing coalesces within 2 s; a toast's Undo only undoes the action it announced
  (`undoMark`/`undo(mark)`); deleting a folder takes and restores its lines, schedule and Spaces; deleting a
  Space never deletes folders; blank folders are discarded with no undo trace. Migration 2 (pin order,
  schedule minutes). A failed migration (or no backup) opens **read-only** with a plain message; backups
  pruned to 3.
- **Capture** understands dates, times, ranges, repeats and `@Space` as you type (`src/logic/capture/parse.ts`,
  17 tests), shows what it understood as chips, and offers Spaces after `@`.
- **Home**: Spaces bar (All · each Space · +), Pinned then everything else by last touched, cards drawn as
  folder buttons in the urgency color (newest note / time / "No notes yet"; habit/task symbol); tap opens the folder card; hold → native preview + menu (Pin, Move,
  Spaces…, Delete); Select for bulk Pin / Spaces / Delete (one undo); pull down → search (commands, Spaces,
  folders, text inside folders).
- **Folder (card, 2026-10-21)**: opens as a 70% card over the screen it came from (route `app/folder/[id].tsx`,
  `src/folder/Card.tsx`; swipe down or tap the dim area to close), tabs Urgency / Spaces / Schedule / Notes
  (`TabRail`), habit/task fan (`KindFan`), editable title, overview with Delete folder (two taps). Notes are message blocks with their date and time
  under each (add box + Subtask on top; pinned first and draggable, the rest newest first; tap or hold opens a fan of
  Pin, Subtask/Note, Schedule, Edit, Delete: `NotesPart`, `NoteRow`, `NoteFan`); a subtask can be scheduled
  (`schedules.block_id`) and shows on Today and the Calendar under its own text; Schedule has a
  week/month calendar. Urgency (Nudge…Judge, never a score) is the folder's only color. Storage version 8; Supabase
  `notes_and_kind` and `schedule_block` (2026-10-23) migrations applied. `@expo/ui` pinned at 57.0.22. The icon picker, slash menu, folds and line tools are gone.
- **Spaces sheet**; **reopens where you left off** (tab, open folder, Home scroll).
- **The orb replaces the tab bar (founder, 2026-10-10)**: the native tab bar is hidden; the orb's home is
  bottom centre (`src/logic/orb/dock.ts`); tap → a glass bar slides out around it (Home · Today · orb ·
  Calendar · Settings, `src/orb/OrbBar.tsx`); drag still moves it anywhere; Settings → "Put the orb back at the
  bottom". Titles start at the top again; screens leave room at the bottom for the orb; toasts and the select
  bar sit above it.
- Tests: 249.

## What's built (Phase 3)

- **Check-ins are stored occurrences** (migration 3): Done / Not today / Tomorrow / Later this week, and a missed
  point's recovery (Budge's `applyRecovery` — history is never rewritten; a move adds a block). One undo each;
  deleting a folder takes its check-ins and Undo brings them back. Travel minutes per folder (user-stated).
- **Adapter** (`src/logic/today/adapter.ts`): folders/schedules/check-ins → Budge's Goal / Schedule /
  ScheduleBlock, so the ported engines run unchanged. Profile defaults (kv `profile.v1`, set in Phase 4).
- **Today**: summary (facts + the shape of the day), Updates as sheets, Morning / Afternoon / Evening / Anytime,
  the check-in fan (tap; hold-and-slide; double-tap = Done), Why for leave-by times, Next up pill, "That's the
  day." with tomorrow's peek.
- **Calendar**: Day (hour planner, now line, overlaps side by side, hold-and-drag to start something → capture
  prefilled), Week (scrub the day letters), Month (dots, tap → Day); pinch between, swipe through.
- Tests: 279.

## What's built (Phase 4)

- **Touches** (`src/logic/touches/plan.ts`): a morning brief (Budge's own words) on days with something on, and a
  heads-up 30 min before a leave-by; never on an empty day, for a checked-in point, in the past or at night; ≤ 60.
  Reconciled with iOS on launch / foreground / 2 s after changes (`src/touches/`), only `b2:` notifications.
  Asked once, in context, on Today after the first timed folder.
- **Settings**: look; typeface + text size (ported prefs, applied in `Text`); orb size with live preview; touches;
  your day; What Budge knows; Export / Import (all or nothing, Budge 2 files only, automatic backup first) / Import from Budge 1 (adds alongside, never into shared Spaces, one Undo; `src/logic/budge1/read.ts` + `plan.ts`, `store.importBudge1`, `mutate`'s `kv` option whose undo restores the settings it changed) /
  Delete everything (two steps, the only thing without Undo); What's new. Searchable.
- **First run**: hello → first folder (or an example) → your day; people who already have folders skip it.
  "What's new" once per version.
- The three-month reflection is deferred until folder history is stored (no faking it).
- Tests: 307.

## Decisions to keep

- Everything in Budge's rules (README): Budge computes, the model talks; nothing scores the user;
  no wasted touches; no doubt, no "push through"; light delivery, heavy substance; no shadiness.
- No spinners; nothing waits on a network; every destructive action undoable.
- Haptics only `select / light / medium / success / warning`; motion only `snappy / calm`.
- Copy lives in `src/strings.ts`.

## Phase 5 (quality audit)

- `docs/AUDIT-P5.md`: all 262 catalogue rows tagged P1–P5 checked against the code — 203 built, 10 built in
  this phase, 20 partial (gap named), 19 not built yet, 8 n/a, 2 deferred. The partials and gaps are the backlog.
- Built here (where several great apps agree): mark a folder done + Completed on Home; swipe a point on Today
  (right = Done, left = Not today); recent searches; shake to undo (iOS-style prompt); export as Markdown.
- Cold start measured on the founder's phone in development: 214–302 ms.
- Tests: 324.

## Also built after Phase 5 (all on main)

- **The orb's fan** (founder): Home · Spaces · Today · Calendar · Settings, 9 to 3 o'clock; plain icons, a soft
  orb-style glow only while touched; tap a page or slide off the orb onto one; Spaces opens a ring of Spaces.
  (`src/orb/OrbFan.tsx`, `src/logic/orb/{fanMenu,gesture}.ts`.) The tab bar is hidden; the orb rests bottom centre.
- **Polish 1:** drag lines in a folder (handle ≡), a line toolbar above the keyboard, folder icons, large titles that
  shrink to a compact title on scroll.
- **Done folders keep their past days on the calendar** (dimmed) — founder's choice.
- **The introduction (v2), learn by doing:** hello → first idea → its Space → meet the orb (tap, slide to Today) →
  a practice check-in → your day (+ touches if the idea had a time). Settings → Show the introduction again.
  "What's new" is 0.5.0.

## Founder direction to keep (2026-10-10)

- **The orb's fan**: icons and names only, no circles; a soft orb-style glow behind an icon only while it's being
  touched; tap *or* slide off the orb onto a page; a tight icon-to-name gap.
- **Opening slides → an introduction to Budge**: the founder likes them and wants them to grow into a real
  introduction — how ideas (folders) work, how Spaces work, and more. Its own piece of work (spec first).

## Next, in order

1. Founder's phone check of Phase 1 → fixes → merge `phase-1` to `main`.
2. Phase 2 plan: Home board, folders (blocks), real capture (natural-language dates, @space), Spaces,
   search + commands, pins, reorder, undo toasts, state restoration.
3. Phases 3–5 per the spec.
