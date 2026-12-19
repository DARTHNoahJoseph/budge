# Whole-Budge sync (AI station, part 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A person can keep their whole Budge on Budge's server: every Space, every idea (including ideas in no
Space), which Spaces each idea is in, and its lines, schedules and points. A fresh phone that signs in gets it all
back, and turning it off deletes the server copy.

**Architecture:** This reuses the shared-Spaces sync as it is. Every Space the person has becomes an **owner-only
("personal") server Space**: it can never be invited to or joined. Ideas in no Space live in one hidden **unsorted**
server Space per person, which on the phone is the virtual id `~unsorted` (no Space row).

A new owner-only server table, **`placements`**, records which of the person's Spaces each idea is in. Without it, a
fresh phone would only learn each idea's one home Space.

Homes prefer Spaces shared with other people over personal ones. So keeping your Budge on the server never takes an
idea out of a Space others see.

**Tech Stack:** TypeScript, node:test, Postgres/Supabase (migrations plus `supabase/tests/*.test.sql`),
supabase-js, Expo.

**Spec:** `docs/superpowers/specs/2026-12-19-budge-ai-station-design.md` (part 1). Also read
`docs/superpowers/specs/2026-10-14-shared-spaces.md`, whose rules this builds on.

## Part 1 decisions the spec left open (Claude's, for the founder's review)

- **The switch:** **Settings → Your data → "Keep a copy on Budge's server"**, with one consent sheet. Part 3's
  "connect your first AI" calls the same `enableWhole()`. Until part 3, this switch is how it's turned on and tested.
  It shows only where sign-in works (the development build, `canSignIn()`).
- **Deleting a Space** on a phone with this on deletes its server copy. Its ideas move to their next home, or to
  unsorted. They're never lost.
- **Turned off on one phone:** another phone of the same person notices that the unsorted Space is gone. It keeps
  everything and turns the switch off itself, with no wipe.
- **Delete everything** (Settings) turns this off first, which deletes the server copy, then deletes the phone's data.
- **Pins and drafts** stay on the phone, as the spec says. A Space's place in the bar stays on the phone too (as with
  shared Spaces today): a restored phone orders Spaces by when they arrive.

## Global Constraints

- Never edit a shipped migration. Add `supabase/migrations/20261219000001_whole_budge.sql`.
- It applies only to Budge 2's own Supabase project `budge-2`. Never use Budge 1's projects (CLAUDE.md).
- Nothing leaves the phone until the person turns this on. With it off, behaviour and tests are exactly as today.
- Q1: nothing waits on the network. Enabling queues its writes in one store write, and the sync loop sends them.
- Q4: nothing is lost. Turning on writes a local backup first (`writeBeforeImport`'s folder, file
  `before-whole-<ms>.json`). A failure leaves everything queued. Turning off never deletes anything on the phone.
- Copy goes in `src/strings.ts` and follows the voice rules: plain, no hype, nothing implies doubt.
- Checks: `npm test`, `npx tsc --noEmit`, `npx expo-doctor`, `npx expo export --platform ios`, and
  `npm run test:server`. Run project commands through `"/Volumes/OWC SSD/Noah Files/Budge/Budge Operations/Budge.command"`
  (AGENTS.md).
- A full independent review before merge (data). Critical and Important findings get fixed.
- Work on branch `feat/whole-budge`. Log every change in `docs/UPDATES.md`, newest first, with commits.

## Review Focus

1. **Delete everything while this is on:** the server copy goes too, and nothing re-uploads afterwards. Test in
   Task 5.
2. **An idea in both a Space shared with others and a personal Space** stays in the shared one for the others. Turning
   this on never moves it away from them. Test in Task 2 (`homeSpace`) and Task 4 (engine).
3. **Turning on twice, a lost answer, or two phones turning on at once:** still one unsorted Space and no duplicate
   Spaces. Tests in Task 1 (unique index) and Task 4.
4. **Turned off on phone A:** phone B keeps every Space and idea, and stops syncing them. Test in Task 3 and Task 4.
5. **The app is killed halfway through turning on:** the next sync finishes it (missing Spaces created, folders sent)
   with no duplicates. Test in Task 4.

---

### Task 1: Server — personal and unsorted Spaces, placements

**Files:**
- Create: `supabase/migrations/20261219000001_whole_budge.sql`
- Create: `supabase/tests/whole_budge.test.sql`
- Modify: `supabase/tests/run.sh` (also find Homebrew's Postgres: `/opt/homebrew/opt/postgresql@*/bin`)

**Interfaces:**
- Produces:
  - `public.spaces.personal boolean not null default false` and `public.spaces.unsorted boolean not null default false`,
    both insertable by `authenticated`. `personal` is updatable.
  - `public.placements (owner_id uuid default auth.uid(), space_id text, folder_id text, deleted_at timestamptz,
    updated_at timestamptz, txid xid8)`, keyed `(owner_id, space_id, folder_id)`. `authenticated` may select, insert
    (`space_id, folder_id, deleted_at`), update (`deleted_at`) and delete.
  - `pull(since)` also returns `'placements'`: your own rows, in your Spaces, in the same txid window as the other
    tables (including the fresh-join rule).

- [ ] **Step 1: Write the failing server tests** in `whole_budge.test.sql`, with the same helpers and people as
  `shared_spaces.test.sql` (Olive, Ed, Mal). Each line is one check:
  - Olive inserts a Space with `personal = true` → ok. Olive inserting an invite for it fails (`t.fails`).
  - Ed calling `join_space` with any code for a personal Space fails. Make a shared Space, invite Ed, then flip it to
    `personal = true` → fails, because it has 2 members.
  - Ed (an editor of a shared Space) updating `personal` on it fails: only the owner may change `personal`.
  - `unsorted = true` with `personal = false` fails (check constraint). A second unsorted Space for Olive fails
    (unique). Updating `unsorted` fails (it's immutable).
  - Olive inserts a placement `(space, folder)` in her Space. `t.is(count, 1)` as Olive; `t.is(count, 0)` as Ed, even
    though Ed is a member of that Space. Mal inserting a placement into Olive's Space fails.
  - `pull('0')` as Olive has 1 placement. After a tombstone (`deleted_at = now()`), `pull(cursor)` has the row with
    `deleted_at` set.
  - Deleting the Space deletes its placements (cascade).
- [ ] **Step 2: Run it to verify it fails.** Run `npm run test:server`. Expected: FAIL at the first check (column
  `personal` does not exist). If Postgres isn't on the Mac, ask the founder before running
  `brew install postgresql@17`.
- [ ] **Step 3: Write the migration.**
  - Columns plus `check (not unsorted or personal)`, and a unique index `spaces_one_unsorted on spaces (owner_id)
    where unsorted`.
  - Trigger `guard_personal` (before update on spaces), which refuses with errcode `42501`:
    - a change to `unsorted`;
    - a change to `personal` by anyone but the owner;
    - `personal` set to true while the Space has more than one member.
  - `is_personal(sid)`, security definer.
  - `alter policy invites_create`: add `and not public.is_personal(space_id)`.
  - `join_space`: raise `'invite not valid'` (`P0001`) when the Space is personal. Create it again with
    `create or replace`, the same body plus that one check.
  - The `placements` table, with a stamp trigger setting `txid` and `updated_at`, the index `placements_pull
    (owner_id, txid)`, and RLS `owner_id = auth.uid() and public.is_member(space_id)` for all.
  - `pull()` replaced with the extra `'placements'` key.
  - Grants as listed in Interfaces.
- [ ] **Step 4: Run it to verify it passes.** Run `npm run test:server`. Expected: `ok shared_spaces.test.sql`,
  `ok whole_budge.test.sql`, `ok overlapping commits`.
- [ ] **Step 5: Commit:** `git commit -m "Server: personal and unsorted Spaces, placements (whole-Budge sync, part 1)"`

### Task 2: Outgoing — homes that prefer shared Spaces, unsorted, placement writes

**Files:**
- Modify: `src/logic/sync/outgoing.ts`
- Test: `src/logic/sync/outgoing.test.ts`

**Interfaces:**
- Produces:
  - `export const UNSORTED = '~unsorted'`.
  - `export type PushTable = SyncTable | 'placements'`. `Push.table` becomes `PushTable`. A placement push has
    `id` = folder id, `spaceId` = the phone Space it's in, `row` = `{ folder_id }` (whole) or `null` (tombstone).
  - `homeSpace(spaceIds, shared, sticky?, personal?: ReadonlySet<string>): string | null`. Its rule:
    1. A sticky home counts only if it's still one of the folder's Spaces and in `shared`, and it's either not
       personal or the folder has no non-personal candidate.
    2. Otherwise the lowest server id among the folder's non-personal shared Spaces.
    3. Then the lowest server id among its personal ones.
    4. Then `UNSORTED`, if `shared.has(UNSORTED)`.
    5. Else `null`.
  - `outgoing(changed, before, after, shared, homes?, personal?)` and `rehome(view, folders, was, now, homes?,
    personal?)` take `personal` and pass it to `homeSpace`.
  - `outgoing` also emits placement pushes for `folder_spaces` changes when `shared.has(UNSORTED)`: whole when a link
    appears in a Space in `shared`, tombstone when one goes.
  - `export function placementsFor(view: View & { foldersIn(id: string): readonly string[] }, spaces: Iterable<string>): Push[]`:
    whole placements for every link in those Spaces. It's used when turning on.

- [ ] **Step 1: Write the failing tests** in `outgoing.test.ts`:
  - `homeSpace(['p','s'], map{p:'a1', s:'b9'}, null, set{'p'}) === 's'`. A shared Space wins over a personal one even
    with a higher server id.
  - `homeSpace(['p','s'], map{p:'a1', s:'b9'}, 'p', set{'p'}) === 's'`. A sticky personal home gives way to a shared
    Space.
  - `homeSpace(['s','t'], map{s:'b9', t:'a1'}, 's', set{}) === 's'`. Today's sticky rule holds between shared Spaces.
  - `homeSpace([], map{'~unsorted':'u1'}, null, set{'~unsorted'}) === '~unsorted'`.
    `homeSpace([], map{}, null) === null`.
  - **Adding an idea in no Space to personal Space `p`, with this on:** a tombstone in `~unsorted`, the folder whole
    in `p`, and one placement whole `{table:'placements', id: f, spaceId:'p', row:{folder_id:f}}`.
  - **Removing it from `p`:** a placement tombstone, and the folder moves back to `~unsorted`.
  - **With this off** (no `~unsorted` in the map), the same change emits no placement pushes. That's today's
    behaviour, asserted with `deepEqual` to the old output.
  - `placementsFor(view, ['p','q'])` returns one whole placement per link, for an idea in both Spaces.
- [ ] **Step 2: Run the tests to verify they fail.** Run `npm test`. Expected: TS errors (`UNSORTED`,
  `placementsFor`) or assertion failures.
- [ ] **Step 3: Implement.** Keep every function pure, and keep the file header's notes current.
- [ ] **Step 4: Run the tests to verify they pass.** Run `npm test`. Expected: all pass, the existing outgoing tests
  unchanged.
- [ ] **Step 5: Commit:** `git commit -m "Sync: homes prefer shared Spaces; unsorted home; placements"`

### Task 3: Incoming — personal Spaces, unsorted, placements, turned off elsewhere

**Files:**
- Modify: `src/logic/sync/incoming.ts`
- Test: `src/logic/sync/incoming.test.ts`

**Interfaces:**
- Consumes: `UNSORTED` (Task 2).
- Produces:
  - `SyncState.spaces[id]` gains `personal?: true`. A pulled server Space with `unsorted: true` maps to phone id
    `UNSORTED`, with `personal: true` and no `spaces` row change.
  - `Pulled.placements?: Row[]` (missing from an older server → `[]`).
  - `incoming(...)` returns `wholeOff: boolean` as well.

- [ ] **Step 1: Write the failing tests** in `incoming.test.ts`:
  - **A pulled unsorted Space:** `state.spaces['~unsorted']` equals `{server:'u1', owner:true, personal:true}`, and
    there's no `spaces` change for it.
  - **A folder pulled into the unsorted Space** is set, with **no** `folder_spaces` link.
  - **Live placements `(f, p1)` and `(f, p2)`** for a folder whose home is `p1` give links in both phone Spaces.
  - **A placement tombstone `(f, p2)`** removes that link. A tombstone for the folder's home in this same pull doesn't
    remove the home link.
  - **A personal Space missing from the pull, while unsorted is still there,** is deleted on the phone with its
    links. Its folders aren't deleted. `wholeOff === false`.
  - **Unsorted missing from the pull** (turned off elsewhere): every personal Space stays on the phone, its entry goes
    from `state.spaces`, and `wholeOff === true`.
  - **A pull without `placements`** (an older server) behaves exactly as today. Assert it with `deepEqual` against an
    existing test's expected result.
- [ ] **Step 2: Run the tests to verify they fail.** Run `npm test`. Expected: failures on the new tests only.
- [ ] **Step 3: Implement.** Apply placements after the folder rows, so the arriving set and the homes are known.
- [ ] **Step 4: Run the tests to verify they pass.** Run `npm test`.
- [ ] **Step 5: Commit:** `git commit -m "Sync: pull personal and unsorted Spaces and placements; notice it turned off elsewhere"`

### Task 4: Engine — turn on, keep up, turn off

**Files:**
- Modify: `src/sync/engine.ts`, `src/sync/remote.ts`, `src/data/StoreProvider.tsx`
- Test: `src/sync/engine.test.ts` (extend `FakeServer`: `personal` and `unsorted` Spaces with the Task 1 rules, a
  `placements` map, invites and joins refused for personal Spaces)

**Interfaces:**
- Consumes: Tasks 2–3.
- Produces:
  - `export const WHOLE_KEY = 'sync.whole'` (`'on'` or absent).
  - `Remote` gains:
    - `createSpace(fields & { personal?: boolean; unsorted?: boolean })`;
    - `place(rows: { space_id: string; folder_id: string }[]): Promise<void>`, an upsert on
      `owner_id,space_id,folder_id` with `deleted_at: null`;
    - `unplace(spaceId: string, folderIds: string[]): Promise<void>`;
    - `clearPlacements(): Promise<void>`.
  - `syncHook(shared: () => SharedMap, personal: () => ReadonlySet<string>)`. `createSync(store, remote,
    onShared: (shared: SharedMap, personal: ReadonlySet<string>) => void, opts?: { backup?: () => void })`.
  - `Sync` gains:
    - `enableWhole(): Promise<void>`. It throws `'not signed in'` without `remote.me()`.
    - `disableWhole(): Promise<void>`.
  - `export function wholeOn(kv: Record<string,string>): boolean`.
  - Push `ORDER` sends `placements` after `folders`.

- [ ] **Step 1: Write the failing engine tests** (two stores for one person = two phones):
  - **Turning on** sends everything. Phone A has Spaces `Work` and `Home`, an idea in both, an idea in none, and a
    schedule with points.
    - After `enableWhole()` and `now()`, the server has 3 Spaces for A (2 personal, 1 unsorted) and every folder,
      block, schedule and occurrence.
    - It has 2 placements for the two-Space idea.
    - `backup` was called once, before the first write was queued.
  - **A fresh phone gets it back.** Phone B (empty, same person) calls `enableWhole()` then `now()`:
    - it has `Work` and `Home`, the two-Space idea in both, the unsorted idea in no Space, the same schedule and
      points;
    - the server still has exactly 3 Spaces for A.
  - **Keeping up:** a new Space made on A after turning on appears on B after `A.now(); B.now()`. Deleting `Home` on A
    deletes its server Space; its ideas end up in `Work` or unsorted, and on B, `Home` is gone and no idea is lost.
  - **Shared with others:** Olive shares Space `S` with Ed, and Olive's idea is in `S` and her personal `Work`. After
    Olive turns this on, Ed still has the idea in `S` (Review Focus 2).
  - **Lost answer:**
    - `createSpace` throws after the server made the Space, once. The next `now()` finds it by `client_ref`, and the
      server holds one copy of each Space.
    - Unsorted refused as a duplicate (23505) → pull and adopt it (Review Focus 3).
  - **Killed halfway:** a store with `WHOLE_KEY = 'on'` but only some Spaces mapped (the state after a crash). One
    `now()` creates the missing ones and sends their folders, with no duplicates (Review Focus 5).
  - **Turning off** deletes the server copy: A's Spaces, rows and placements are gone. A still has every Space, idea
    and point, `wholeOn(kv) === false`, and A's later edits send nothing.
  - **Turned off elsewhere:** after A turns it off, B's next `now()` keeps everything and sets `wholeOn === false`
    (Review Focus 4).
  - **With it off,** every existing engine test passes unchanged.
- [ ] **Step 2: Run the tests to verify they fail.** Run `npm test`.
- [ ] **Step 3: Implement.**
  - **`enableWhole`:**
    1. Back up.
    2. Set `WHOLE_KEY`.
    3. `now()`, so a pull adopts existing personal and unsorted Spaces.
    4. `ensureWhole()`.
  - **`ensureWhole()`** runs at the start of every `once()` while `WHOLE_KEY` is on:
    - It creates the unsorted Space, then each phone Space not in `state.spaces`, one at a time, with the existing
      `sharing` tag for lost answers.
    - It queues `rehome` plus `placementsFor` with the new state in one `queuePushes`.
    - After the push, it deletes the server Spaces of personal entries whose phone Space is gone.
  - **`disableWhole`:**
    - `deleteSpace` for each personal entry, then unsorted last, then `clearPlacements()`.
    - Remove those entries, clear `WHOLE_KEY`, and leave everything on the phone.
    - It goes in this order so a failure partway still reads as "on" and is retried.
  - **`pull`:** when `incoming` says `wholeOff`, clear `WHOLE_KEY` in the same `applyRemote`.
  - **`StoreProvider`:** pass `personal` to `syncHook`; `backup` writes `before-whole-<ms>.json` (Task 5 adds the
    helper).
- [ ] **Step 4: Run the tests to verify they pass.** Run `npm test` and `npx tsc --noEmit`.
- [ ] **Step 5: Commit:** `git commit -m "Sync: keep the whole Budge on the server — turn on, keep up, turn off"`

### Task 5: The switch, the Spaces page, Delete everything

**Files:**
- Modify: `app/settings.tsx` (Your data group), `app/spaces.tsx`, `src/folder/SchedulePart.tsx`, `src/strings.ts`,
  `src/settings/files.ts`, `src/settings/whatsNew.ts`, `src/sync/flows.ts`
- Test: `src/logic/sync/incoming.test.ts` (`sharedWithOthers`) and `src/sync/engine.test.ts` (Delete everything)

**Interfaces:**
- Consumes: `enableWhole`, `disableWhole`, `wholeOn` (Task 4).
- Produces:
  - `writeBeforeWhole(json: unknown): void` in `files.ts`, which keeps the newest 3 `before-whole-*.json`.
  - `export function sharedWithOthers(entry: SyncState['spaces'][string] | undefined): boolean` in `incoming.ts`,
    meaning the entry exists and isn't personal.
  - `turnOnWhole(store, sync)` and `turnOffWhole(store, sync)` in `flows.ts`: sign in if needed (existing
    `ensureSignedIn`), the consent sheet, then the call. A failure shows `S.offline`.

- [ ] **Step 1: Write the failing tests:**
  - `sharedWithOthers(undefined) === false`;
  - `sharedWithOthers({server:'x', owner:true, personal:true}) === false`;
  - `sharedWithOthers({server:'x', owner:true}) === true`;
  - engine: with this on, the Delete everything sequence (`disableWhole()` then the store's delete) leaves the server
    with no rows for A, and a later `now()` uploads nothing (Review Focus 1).
- [ ] **Step 2: Run the tests to verify they fail.** Run `npm test`.
- [ ] **Step 3: Implement:**
  - **Settings → Your data:** a `SwitchRow` "Keep a copy on Budge's server", shown when `canSignIn()`. Below it, a
    status line: "On · last synced 2 min ago" or "Off".
  - **The consent sheet** (`Alert`):
    - title "Keep a copy on Budge's server?";
    - body exactly: "Budge keeps a copy of everything here — ideas, Spaces, schedules and notes — on its server, so you
      can get it all back on a new phone and, later, connect an AI. Pins and drafts stay on this phone. Turn this off
      any time and the copy is deleted.";
    - buttons "Not now" and "Keep a copy".
  - **Turning off asks:** "Delete the copy on Budge's server? Everything stays on this phone."
  - **`spaces.tsx` and `SchedulePart`:** use `sharedWithOthers` for share, invite and leave options and labels, and
    pass `personal` to `homeSpace`.
  - **Delete everything:** await `disableWhole()` first when it's on. If that fails, say so (`S.offline`) and don't
    delete.
  - **What's new 0.13.0:** one line, "Keep a copy of your whole Budge on Budge's server: Settings → Your data. Get it
    all back on a new phone; turn it off and the copy is deleted."
- [ ] **Step 4: Run the four checks plus `npm run test:server`.** Expected: all pass. expo-doctor may still flag the
  six patch updates from before; note them, and don't fix them here.
- [ ] **Step 5: Commit:** `git commit -m "Settings: keep a copy on Budge's server; personal Spaces aren't 'shared'"`

### Task 6: Review, apply, hand off

**Files:**
- Modify: `docs/UPDATES.md`, `docs/HANDOFF.md`
- Create: `docs/PHONE-CHECK-WHOLE.md`

- [ ] **Step 1: Run a full independent review** (fresh reviewer, most capable model) of `feat/whole-budge` against
  the spec, this plan and the shared-Spaces spec. Fix every Critical and Important finding, re-run all checks, and
  commit.
- [ ] **Step 2: Founder steps, added to "Waiting on you" in `docs/UPDATES.md`:**
  - restore the `budge-2` Supabase project;
  - approve applying `20261219000001_whole_budge.sql` to it (through the Supabase connector's `apply_migration`, or
    the SQL editor if that hangs, as noted in HANDOFF).
- [ ] **Step 3: Write `PHONE-CHECK-WHOLE.md`.** Turn it on; add, edit and delete on the phone and see it on a second
  sign-in (the simulator); turn it off and check the phone keeps everything; Delete everything with it on.
- [ ] **Step 4: Merge to main, publish the EAS update, and log it.** Only after the founder says "merge and push".
  Record the commit and update group in `UPDATES.md`, and update HANDOFF's sync section.
