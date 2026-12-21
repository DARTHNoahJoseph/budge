# Whole-Budge sync follow-ups (before AI station part 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clear the work `docs/HANDOFF.md` lists for whole-Budge sync before AIs come in: split the whole-Budge code
out of `engine.ts`, fix three known server issues, and send each batch of the phone's changes in one transaction.

**Architecture:**
- The engine split is a move with no behaviour change: `createSync` keeps its interface. The whole-Budge parts move
  to `src/sync/whole.ts`, and the homes calculation in `pull()` becomes a pure, tested function.
- One new migration fixes three things:
  - `share_personal` and `join_space` blank live lines left under a deleted idea;
  - `spaces.shared_txid` makes a Space shared in place reach the owner's other phones whole;
  - a unique index stops duplicate personal Spaces.
- A new `push_batch(ops)` RPC runs a batch of writes in one transaction. Each write has its own savepoint, so one
  refused write doesn't stop the rest, and other phones never pull half a batch.

**Tech Stack:** TypeScript, node:test, Postgres/Supabase (migrations, `supabase/tests/*.test.sql`), supabase-js, Expo.

**Spec:** `docs/superpowers/specs/2026-12-19-budge-ai-station-design.md`: part 1, plus "Risks" ("Whole-Budge sync is
the biggest change to Budge's data so far"). The issues fixed here are listed in `docs/HANDOFF.md` → "Whole-Budge
sync — AI station part 1" → "Known issues" and "Before part 2". Rulings from part 1 are in
`docs/superpowers/plans/2026-12-19-whole-budge-sync-rulings.md`; every one still holds.

## Global Constraints

- Never edit a shipped migration. Add `supabase/migrations/20261221000001_whole_followups.sql`.
- Use only Budge 2's own Supabase project `budge-2`, never Budge 1's projects (CLAUDE.md). Nothing is applied to the
  server in this plan: applying waits for the founder at the Mac, together with part 2's migration.
- **Older builds keep working.** Every table write an older build makes over REST behaves exactly as before. `pull`
  and `pull_whole` keep their signatures and payload keys.
- **With whole-Budge sync off, behaviour is exactly as today**, apart from the three server fixes.
- Q4, nothing is lost: a refused write is dropped on the server side only, and the phone keeps its copy, as today. A
  failure that isn't a refusal leaves the whole batch queued.
- Checks: `npm test`, `npx tsc --noEmit`, `npx expo export --platform ios`, and `npm run test:server` (needs
  `PATH=/opt/homebrew/opt/postgresql@17/bin:$PATH`).
- Work on branch `feat/station-2`. Log every change in `docs/UPDATES.md`, newest first, with commits.
- A full independent review before merge, because this touches data. Critical and Important findings get fixed.

## Review Focus

1. **The split changes nothing.** `src/sync/engine.test.ts` passes with only its imports changed. This is checked in
   Task 1.
2. **One refused write in a batch** (row-level security, a constraint, a foreign key) is dropped alone. The others in
   the same call still land, and the call doesn't fail. A network or server failure lands nothing and leaves
   everything queued. SQL and engine tests in Task 3.
3. **A change for a row the server doesn't have** (patch count 0) still ends with the row sent whole to where it
   lives now. Engine test in Task 3.
4. **A Space shared in place reaches the owner's switch-off phones and older builds whole**, earlier ideas included,
   from a cursor taken before the share. SQL test in Task 2.
5. **Two phones turning it on at once** end with one server Space per phone Space, linked on both, with no idea lost.
   Engine test in Task 2.

---

### Task 1: Split whole-Budge sync out of the engine; homes as a pure function

**Files:**
- Create: `src/sync/whole.ts`, `src/logic/sync/homes.ts`, `src/logic/sync/homes.test.ts`
- Modify: `src/sync/engine.ts`, `src/sync/engine.test.ts` (imports only)

**Interfaces:**
- Produces: `src/logic/sync/homes.ts` exports

  ```ts
  export function nextHomes(input: {
    homes: ReadonlyMap<string, string>;       // folder → phone Space id, before this pull
    folders: readonly Row[];                  // pulled.folders
    changes: readonly { table: string; key: string; row: Row | null }[]; // incoming(...).changes
    departed: readonly { folder: string; space: string }[];             // incoming(...).departed
    spaces: SyncState['spaces'];              // incoming(...).state.spaces
    byRows: boolean;                          // whole && !r.wholeOff
  }): Map<string, string>
  ```

  `nextHomes` is the block in `pull()` that builds `nextHomes` today: from `const nextHomes = new Map(homes)` up to
  the `folder_spaces` loop, moved as it is.
- Produces: `src/sync/whole.ts` exports `createWhole(ctx: WholeContext)`. It returns the whole-Budge parts
  `createSync` uses: `ensureWhole`, `deleteGone`, `leftBehind`, `makeUnsorted`, `makePersonal`, `queueMade`, `link`,
  `addTodo`, the bodies of `enableWhole`/`disableWhole`, the pull's personal-Space filter (`going`), and the stray
  sweep. `WholeContext` carries what those closures read today: `store`, `remote`, `state`, `on`, `synced`, `tell`,
  `pull`, and getters for `stopping` and `leaving`. Constants and pure helpers (`WHOLE_KEY`, `WHOLE_TODO_KEY`,
  `WHOLE_SWEEP_KEY`, `wholeOn`, `readTodo`) move with them, and `engine.ts` re-exports the ones other files import.
- `Sync`, `createSync`, `deleteEverything` and `replaceEverything` keep their exact signatures and behaviour.

- [ ] **Step 1: Write `homes.test.ts`** (it fails, since `nextHomes` doesn't exist yet). Use the three-character-plus
  ids the engine tests use. Cases:
  - `a live pulled row in a personal Space sets its home (byRows)`: homes `{}`, folders `[{id:'folder001', space_id:'srvA'}]`, spaces `{ spA: { server: 'srvA', owner: true, personal: true } }` → `folder001 → spA`.
  - `an applied folder tombstone removes the home (byRows)`: homes `{folder001: 'spA'}`, changes `[{table:'folders', key:'folder001', row:null}]` → no entry.
  - `a tombstone incoming skipped keeps the home`: same, but no change for it → `folder001 → spA`.
  - `with it off, a link added sets the home and one taken away clears it`: byRows false; `folder_spaces` change key `'folder001\u0000spB'` with a row → `spB`. Then with row null and home `spB` → no entry.
  - `with it on, your own placement taken away leaves the home where the row is`: byRows true, home `spA`, `folder_spaces` change `'folder001\u0000spA'` row null, not in `departed`, `spA` still in spaces → `folder001 → spA`.
  - `with it on, a link taken away moves nothing unless the row left or the Space went`: same with `departed: [{folder:'folder001', space:'spA'}]` → no entry; and separately with `spA` missing from `spaces` → no entry.
- [ ] **Step 2:** Run `npm test`. Expected: `homes.test` fails (module not found).
- [ ] **Step 3:** Implement `nextHomes` in `src/logic/sync/homes.ts` by moving the block out of `pull()`. `pull()`
  calls it.
- [ ] **Step 4:** Move the whole-Budge parts into `src/sync/whole.ts` behind `createWhole(ctx)`. `createSync` builds
  the context once and calls through it. No logic changes, comments move with their code, and `engine.ts` is about
  500 lines or fewer.
- [ ] **Step 5:** Run `npm test` and `npx tsc --noEmit`. Expected: every test passes (820 + the new ones), and
  `git diff --stat src/sync/engine.test.ts` shows import lines only.
- [ ] **Step 6: Commit** `Sync: whole-Budge parts move to whole.ts; the pull's homes are a pure, tested function`.

### Task 2: Server follow-ups — orphan lines, shared_txid, one personal Space per phone Space

**Files:**
- Create: `supabase/migrations/20261221000001_whole_followups.sql`, `supabase/tests/whole_followups.test.sql`
- Modify: `src/sync/whole.ts` (`makePersonal`), `src/sync/engine.test.ts` (FakeServer models the index; new test)

**Interfaces:**
- Produces, on the server:
  - `public.blank_orphans(sid text) returns void`, security definer, `search_path = ''`, with execute revoked from
    `public`, `anon` and `authenticated`, so it's internal only. Every live (`deleted_at is null`) block, schedule
    and occurrence in Space `sid` whose folder row in `sid` is tombstoned gets `deleted_at = now()` plus the same
    blanking `share_personal` gives tombstones. These rows get a fresh stamp: they're ordinary deletes, and part 1's
    rule R21 keeps them from touching a copy that moved to another Space.
    - The blanking keeps no history. `keep_history` (create or replace) also skips while
      `current_setting('budge.blanking', true)` equals the row's Space; `blank_orphans` sets that setting for the
      transaction and clears it after. The existing `history` rows of the rows it blanks are deleted too. Otherwise
      the old body would sit in `history`, which every member can read.
  - `create or replace function public.share_personal(sid)`: as it is now, plus a call to `blank_orphans(sid)` before
    the tombstone blanking, so the blanking covers what it just tombstoned. It also sets
    `shared_txid = pg_current_xact_id()` on the flip.
  - `create or replace function public.join_space(...)`: as it is now, plus `blank_orphans(space)` before the
    joiner's member row is inserted.
  - `alter table public.spaces add column shared_txid xid8`.
  - `pull(since)` and `pull_whole(since)` (create or replace, same payload keys): a Space whose `shared_txid` is in
    `[lo, hi)` counts as fresh for the caller, exactly like one joined in that window.
  - `create unique index spaces_personal_ref on public.spaces (owner_id, client_ref) where personal and client_ref is not null`.
- Produces, on the phone: in `makePersonal(id)`, a `createSpace` refused with code `23505` means the Space is already
  there. Fetch everything (`pull(true)`), which links it by `client_ref` under ruling R35. If it's still not linked,
  rethrow. This mirrors `makeUnsorted`.

- [ ] **Step 1: Write `whole_followups.test.sql`**, in the style of `whole_budge.test.sql` (users set through
  `request.jwt.claim.sub`, `set role authenticated`). Each check raises on failure:
  - **Orphans on share:**
    - Olive has a personal Space with folder `f` tombstoned and its block `b` live (body `'secret'`).
    - Olive calls `share_personal`.
    - Then `b` has `deleted_at` set and `body = ''`, and Olive's `pull_whole('0')` has no block with body `'secret'`.
  - **Orphans on join:**
    - A shared Space holds a tombstoned folder with a live block (body `'secret'`).
    - Ed joins with an invite.
    - Then that block has `deleted_at` set and `body = ''`.
    - No `history` row in that Space contains `'secret'`, including history from an edit by another member made
      before the folder was deleted.
    - A live block under a live folder in the same Space is unchanged.
  - **shared_txid:**
    - Olive has a personal Space with a live folder `f1`.
    - `cur := (pull('0')->>'cursor')` is taken before anything else happens.
    - Olive calls `share_personal`.
    - Then `pull(cur)` includes the Space and `f1`, and `pull_whole(cur)` includes `f1`.
    - A Space shared before `cur` is not re-sent whole by `pull(cur)`.
  - **Unique personal ref:**
    - Two inserts of a personal Space with the same `(owner_id, client_ref)`: the second raises `23505`.
    - The same `client_ref` on a non-personal Space, or on another owner's personal Space, is allowed.
- [ ] **Step 2:** Run `npm run test:server`. Expected: it fails, because `shared_txid` and `blank_orphans` don't
  exist.
- [ ] **Step 3:** Write the migration. Copy each replaced function from its latest version (`whole_budge.sql`, or
  `shared_spaces.sql` for `join_space` as amended in `whole_budge.sql`) and change only what's listed above. Header
  comment: what each fix closes, in plain words.
- [ ] **Step 4:** Run `npm run test:server`. Expected: `ok whole_followups.test.sql`, with every earlier test file
  still ok.
- [ ] **Step 5: Engine test** `two phones turning it on at once end with one personal Space, linked on both`:
  - FakeServer's `createSpace` refuses with `{ code: '23505' }` a personal Space whose `(owner, client_ref)` already
    exists.
  - Olive's phone A and phone B share Space ids (export, then import).
  - Both turn it on, and both run `ensureWhole` before either pulls.
  - Then the server has one Space for that client_ref, both phones link it, and every idea in it is on the server
    once.
- [ ] **Step 6:** Implement the `makePersonal` change. Run `npm test` and `npx tsc --noEmit`. Expected: everything
  passes.
- [ ] **Step 7: Commit** `Server: lines under deleted ideas blanked on share and join; a Space shared in place reaches every phone whole; one personal Space per phone Space`.

### Task 3: Send each batch in one transaction — `push_batch`

**Files:**
- Modify: `supabase/migrations/20261221000001_whole_followups.sql` (it isn't shipped yet), `supabase/tests/whole_followups.test.sql`
- Modify: `src/sync/engine.ts` (`push()`), `src/sync/remote.ts`, `src/sync/engine.test.ts` (FakeServer)

**Interfaces:**
- Produces, on the server: `public.push_batch(ops jsonb) returns jsonb`. It's security **invoker**, so row-level
  security and column grants apply exactly as they do to today's REST writes, with `search_path = ''`. Execute is
  granted to `authenticated` only.
  - `ops` is an array, applied in order. Each element is one of:
    - `{ "op": "upsert", "table": T, "rows": [row, ...] }`: insert, or on conflict `(space_id, id)` update exactly
      the keys present in each row. That's what supabase-js `upsert` does today.
    - `{ "op": "patch", "table": T, "space_id": s, "id": i, "fields": {...} }`: update those keys where the row is
      live. Its result carries `count`.
    - `{ "op": "tombstone", "table": T, "space_id": s, "ids": [...] }`: `deleted_at = now()`.
    - `{ "op": "space", "id": s, "fields": {...} }`: update the Space's name, color and symbol.
    - `{ "op": "place", "rows": [{ "space_id", "folder_id" }, ...] }`: upsert placements with `deleted_at = null`.
    - `{ "op": "unplace", "space_ids": [...], "folder_ids": [...] }`.
  - `T` is one of `folders`, `blocks`, `schedules` or `occurrences`. Any other table, or a column that isn't in the
    table, refuses that op with `42501` or `42703`.
  - Each op runs in its own `begin … exception` block. An error whose SQLSTATE starts with `23`, `22` or `42` (the
    phone's `isPermanent`) is recorded for that op, and the call carries on. Any other error is re-raised, so nothing
    lands.
  - Returns `{ "results": [{ "ok": true, "count"?: n } | { "ok": false, "code": sqlstate }, ...] }`, one entry per op
    in order. An `upsert` of several rows that gets refused is retried row by row inside the call, and its result
    lists the refused rows' indexes as `"refused": [k, ...]`. This matches today's `sendRows`.
- Produces, on the phone:
  - `Remote.pushBatch(ops: BatchOp[]): Promise<BatchResult[]>`, defined in `engine.ts` next to `Remote`, with the
    types mirroring the JSON above. `remote.ts` calls `rpc('push_batch', { ops })`.
  - `push()` builds one `ops` list per batch of 200, in the same `ORDER`, and sends it in one call. A patch with
    `count: 0` falls back as it does today (sent whole where the row lives now) in a second call. Strays go in that
    second call too. `donePushes` runs only after the calls succeed. `attempt`, `sendRows` and `sendPlacements` go
    away, or shrink to helpers that read the results.
  - `createSpace`, `sharePersonal`, `deleteSpace`, `removeOthers`, `disableWhole`, `invite`, `join` and `leave` stay
    as their own calls.

- [ ] **Step 1: SQL tests** (append to `whole_followups.test.sql`):
  - `push_batch` upserts a folder and its block in one call, and both share one `txid`.
  - One op Ed can't do (a folder in Olive's personal Space) comes back `{ok:false, code:'42501'}`. The op after it in
    the same call lands.
  - A patch for a missing row returns `count: 0`.
  - A tombstone sets `deleted_at`.
  - `place`, then `unplace`, leaves the placement tombstoned.
  - An unknown table is refused.
  - A row with an unknown column is refused.
  - An upsert of 3 rows where the middle one breaks a check lands rows 1 and 3, and reports `refused: [1]`.
  - A signed-out call raises `28000`.
- [ ] **Step 2:** Run `npm run test:server`. Expected: these fail, because `push_batch` doesn't exist.
- [ ] **Step 3:** Implement `push_batch`. Build every statement with `format('%I', …)` from the whitelisted table
  and column names. Values go in through `jsonb_populate_record(null::public.<table>, row)` with the column list taken
  from the row's keys, so a key that wasn't sent never overwrites a column. Rerun the server tests. Expected: pass.
- [ ] **Step 4: Engine tests** (FakeServer gets `pushBatch`, which runs ops on a copy and keeps it only if no
  non-permanent error was thrown):
  - `a batch is one call`: three edits in two tables cause exactly one `pushBatch` call.
  - `a refused op is dropped alone`: one folder refused (FakeServer returns `ok:false, code '42501'` for it) and one
    accepted. Then the accepted one is on the server and the queue is empty.
  - `a network failure lands nothing and keeps everything queued`: `pushBatch` throws `new Error('offline')`. Then
    the server is unchanged and `pendingPushes` is unchanged.
  - `a patch the server doesn't have is sent whole`: an existing test of this kind keeps passing; add one if none
    covers the batch path.
  - Every existing engine test passes. Where one asserts per-method calls (`upsert`/`patch`/`tombstone`/`place`/
    `unplace`), update it to assert the equivalent ops, and say so in the report.
- [ ] **Step 5:** Implement the `push()` change and `remote.pushBatch`. Run `npm test`, `npx tsc --noEmit` and
  `npm run test:server`. Expected: all pass.
- [ ] **Step 6: Commit** `Sync: each batch of changes goes up in one transaction (push_batch); a refused write is dropped alone`.

### Task 4: Final review and hand-off notes

**Files:**
- Modify: `docs/HANDOFF.md`, `docs/UPDATES.md`

- [ ] **Step 1:** Run the full independent review of this plan's commits (most capable model), against the spec, this
  plan and part 1's rulings. Fix every Critical and Important finding, and rerun all checks.
- [ ] **Step 2: Update HANDOFF.** In "Known issues", strike the three fixed items and the split-pulls item, and point
  to this plan. Under "Before part 2", note that it's done. Add an "Apply note": before applying
  `20261221000001_whole_followups.sql`, run
  `select owner_id, client_ref, count(*) from public.spaces where personal and client_ref is not null group by 1,2 having count(*) > 1`
  on `budge-2`. It must return no rows, or the unique index fails, and any duplicates are then the founder's call.
- [ ] **Step 3:** Add a log entry to `docs/UPDATES.md`. Applying the migration, merging and publishing happen at the
  end of part 2's plan, in one sitting with the founder, and the app needs `push_batch` on the server before the
  update ships.
- [ ] **Step 4: Commit** `Docs: whole-Budge follow-ups`.
