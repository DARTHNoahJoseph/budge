# Budge 2 — Phase 2: Board and folders — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The founder can live in Budge 2 for ideas: Home shows pinned folders and the rest by last touched, scoped by Space; a folder zooms open from its card into one scroll of blocks (text, heading, checklist); capture understands "tomorrow 5pm", "every Mon and Wed 7am" and "@Gym" as you type; Spaces are made, renamed, colored, reordered and deleted; pull down on Home searches everything and runs commands; every destructive action shows an Undo toast; the app reopens where you left it.

**Architecture:** The Phase 1 store becomes a small generic row store: one `mutate()` call is one user action — it snapshots every row it touches, applies the change to in-memory tables (the screen updates at once), writes SQL in one transaction, and records one undo entry that restores those exact snapshots. All parsing, search, ordering and selection logic is pure and Node-tested in `src/logic/`. Native iOS context menus, previews and the zoom transition come from expo-router's `Link.Menu`, `Link.Preview` and `Link.AppleZoom` (in Expo Go).

**Tech Stack:** As Phase 1 (Expo SDK 57, expo-router ~57.0.25, Reanimated 4.5.1 + worklets 0.10.1, expo-sqlite, expo-symbols, expo-haptics). No new native modules.

**Spec:** `docs/superpowers/specs/2026-10-09-budge-2-design.md` (§2 quality bar, §3.1 Home / Folder / Capture / Search, §4.3 data). Research rows tagged **P2** in `docs/research/2026-10-09-great-apps-catalogue.md`.

## Global Constraints

Everything in Phase 1's Global Constraints still holds (identity, no network, worklets 0.10.1, Expo Go modules only, copy rules, no spinners, five haptics, two springs, 44 pt targets, checks before every commit, commit trailer). In addition:

- **Data changes get a full independent review before `main`** (CLAUDE.md): Task 1 and Task 2 are data changes.
- One user action = one undo entry (spec Q4). Undo stays 50 deep and survives relaunch.
- Every destructive action (delete folder, delete space, delete block, remove from space, bulk actions) shows an Undo toast (`S.undo`) for 5 s.
- Deleting a Space never deletes folders (as Budge).
- Two levels only: Spaces → folders. No nesting (catalogue Notion #26, rejected).
- Gravity is chosen by the user per folder, 1–5, named by the characters (Nudge, Mudge, Budge, Hudge, Judge); never inferred, never shown as a score.
- Every user-facing string in `src/strings.ts`.

## Review Focus

1. **Undo of a folder delete brings back everything with it** — its blocks, its schedule and its Spaces — not just the folder row. Test: Task 1 `undo of deleteFolder restores blocks, schedules and space links`.
2. **A capture with ambiguous time** ("at 7") becomes 7 am if it's before 7 am now, else 7 pm — never a time that already passed today. Test: Task 3 `bare hour picks the next one that hasn't passed`.
3. **"@gym" when no Space is called Gym** stays in the title as text; it never silently creates a Space. Test: Task 3 `unknown @space stays text`.
4. **Deleting the Space you're looking at** takes Home back to all folders, not to an empty page. Test: Task 4 `homeSections falls back to all when the space is gone`.
5. **An older Phase 1 database** (user_version 1) migrates to 2 with its folders, drafts, undo and kv intact, after the backup. Test: Task 1 `a Phase 1 database migrates to 2 with everything intact`.

---

### Task 1: Generic row store with one-entry-per-action undo (data change)

**Files:**
- Modify: `src/data/schema.ts` (append migration 2), `src/data/store.ts` (rewrite internals; keep Phase 1's public methods as wrappers), `src/data/store.test.ts` (keep every Phase 1 test passing unchanged; add new)
- Create: `src/data/rows.ts`, `src/data/rows.test.ts`

**Interfaces:**
- Migration 2: `ALTER TABLE folders ADD COLUMN pin_order REAL` (null = not pinned; replaces reading `pinned`); `UPDATE folders SET pin_order = touched_at WHERE pinned = 1`; drop the undo entries written by Phase 1 (`DELETE FROM undo`) — their op format is replaced. `pinned` stays in the table, unused.
- Produces (`src/data/rows.ts`): `type Table = 'folders' | 'blocks' | 'spaces' | 'folder_spaces' | 'schedules'`; `KEYS: Record<Table, string[]>` (`folder_spaces` → `['folder_id','space_id']`, others `['id']`); `type Row = Record<string, SqlValue>`; `rowKey(table: Table, row: Row): string`; `type Snapshot = { table: Table; key: string; before: Row | null }`.
- Produces (`src/data/store.ts`):
  - Domain types: `Folder` (Phase 1 fields; `pinned: boolean` now derived from `pinOrder !== null`; add `pinOrder: number | null`), `Block { id; folderId; kind: 'text' | 'heading' | 'check'; body: string; checked: boolean; position: number }`, `Space { id; name; color; position }`, `ScheduleRow { id; folderId; recur: 'once' | 'weekly'; days: number[]; date: string | null; startMinute: number | null; durationMinutes: number | null }`.
  - `State` adds `blocks: Record<string, Block>`, `spaces: Record<string, Space>`, `folderSpaces: Record<string, string[]>` (folderId → spaceIds), `schedules: Record<string, ScheduleRow>`.
  - `interface Tx { put(table: Table, row: Row): void; remove(table: Table, key: Row): void }` — `put` upserts.
  - `Store.mutate(label: string, fn: (tx: Tx, state: State) => void): boolean` — applies `fn`'s puts/removes to a copy of the tables, snapshots each touched row's prior value, shows the new state, writes SQL in one transaction with one undo entry `{ label, snaps: Snapshot[] }`; on throw rolls back exactly as Phase 1. Returns success.
  - `Store.undo(): string | null` — restores the newest entry's snapshots (put `before` rows, remove rows whose `before` is null) in one transaction; returns its label (for the toast) or `null`.
  - Wrappers (one `mutate` each): `createFolder`, `updateFolder`, `deleteFolder` (removes the folder **and** its blocks, schedules and folder_spaces rows — hard delete; undo restores all), `setPinned(id, pinned)`, `movePin(id, before: string | null)` (uses `between()` from Task 4), `addBlock(folderId, kind, after?: string)`, `updateBlock(id, patch)`, `moveBlock(id, before: string | null)`, `deleteBlock(id)`, `createSpace(name, color)`, `updateSpace(id, patch)`, `moveSpace(id, before)`, `deleteSpace(id)` (removes the space and its folder_spaces rows only), `setFolderSpaces(folderId, spaceIds)`, `setSchedule(folderId, s: Omit<ScheduleRow, 'id' | 'folderId'> | null)`, `deleteFolders(ids)`, `addToSpace(ids, spaceId)` — bulk actions are one entry.
  - **Migration failure (spec §4.3, carried from the Phase 1 review):** if a migration throws, `openExpoSql` restores the `VACUUM INTO` backup over the database, and the store opens **read-only** — every mutation returns false and the app shows `S.readOnly` once ("Budge 2 couldn't update its storage. Your things are safe and readable; changes are paused."). If the backup itself fails, don't migrate: open read-only. Keep at most the 3 newest backups.
  - **Selectors:** `useStoreState` gets an `isEqual` (shallow) parameter via `useSyncExternalStoreWithSelector`; selectors returning derived arrays must pass it (Phase 1 review, Minor 5).
  - Typing into a block or a title must not flood undo: `updateBlock` / `updateFolder` with only text fields **coalesce** into the previous entry when it has the same label and target and is < 2 s old (the entry keeps its oldest `before`).

- [ ] **Step 1: Write the failing tests** (`rows.test.ts`: `rowKey for composite and single keys`; `a read-only store refuses every mutation and keeps state`; `store.test.ts` additions): `mutate shows changes at once and persists them`; `one mutate is one undo entry` (a bulk delete of 3 folders → one `undo()` brings all 3 back); `undo of deleteFolder restores blocks, schedules and space links`; `deleteSpace keeps its folders`; `undo returns the action label`; `typing coalesces into one undo entry` (fake clock: 5 `updateBlock` body edits 300 ms apart → 1 entry; one more 3 s later → 2 entries); `rolls back every table when the write throws`; `a Phase 1 database migrates to 2 with everything intact` (build a v1 db with Phase 1's `MIGRATIONS[0]` only, insert a pinned folder + draft + kv, open `createStore` → `userVersion === 2`, folder `pinOrder !== null`, draft and kv present, `canUndo() === false`); `undo survives a new store on the same file` (Phase 2 entries).
- [ ] **Step 2:** `npm test` → new tests FAIL; Phase 1 store tests still compile (wrapper signatures unchanged except `undo()` now returns `string | null` — update the Phase 1 assertions from `true/false` to `!== null`/`=== null` and ledger it).
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test` → all pass. `npx tsc --noEmit` clean (screens using `undo()` updated).
- [ ] **Step 5: Commit** `"Budge 2: generic row store — one undo entry per action, cascading folder delete, migration 2"`.

### Task 2: Capture parser — dates, times, repeats and @spaces

**Files:**
- Create: `src/logic/capture/parse.ts`, `src/logic/capture/parse.test.ts`

**Interfaces:**
- Produces: `type Parsed = { title: string; spaceIds: string[]; schedule: { recur: 'once' | 'weekly'; days: number[]; date: string | null; startMinute: number | null; durationMinutes: number | null } | null; tokens: { start: number; end: number; kind: 'date' | 'time' | 'repeat' | 'space' }[] }`; `parseCapture(text: string, now: Date, spaces: { id: string; name: string }[]): Parsed`.
- Grammar (case-insensitive, words only — no model): `today`, `tonight` (= today, start 19:00 if no time), `tomorrow`, weekday names and 3-letter forms (`mon`, `tues`, `thurs` too) → next occurrence (today counts if the time is still ahead; `next <day>` = the one after), `on oct 12` / `oct 12` / `10/12` (US month/day; past dates roll to next year); times `5pm`, `5:30pm`, `5:30 pm`, `17:00`, `at 5`, `noon`, `midnight`; ranges `5-6pm`, `5pm-6:30pm`, `from 5 to 6` → `durationMinutes`; repeats `every day` / `daily` (days 0–6), `every weekday` / `weekdays` (1–5), `weekends` (0,6), `every mon`, `every mon and wed`, `every mon, wed and fri`, `mondays`; `@Name` matches a Space by case-insensitive prefix of its name (longest match wins; spaces in names matched by `@Deep work` up to the longest existing name).
- Rules: matched phrases are removed from `title` (whitespace collapsed, trailing ` at`/` on` dropped); a repeat with no time keeps `startMinute: null`; a time with no date → `once` today if ahead of `now`, else tomorrow; a bare hour 1–11 with no am/pm → the next of am/pm that hasn't passed today (else tomorrow at the am time); `tokens` mark every matched range in the **original** text (for highlighting).

- [ ] **Step 1: Write the failing tests** — fixed `now = new Date(2026, 9, 10, 9, 30)` (Sat 10 Oct 2026, 09:30 local): `plain text is just a title`; `tomorrow 5pm` → once 2026-10-11 1020; `today at 8am` (passed) → once 2026-10-11? **No** — explicit `today` keeps today: once 2026-10-10 480 (the user said today); `at 7` → once today 1140 (7 pm, since 7 am passed); `at 10` → once today 600; `tonight` → today 1140; `mon 7am` → 2026-10-12 420; `next mon` → 2026-10-19; `sat 8am` (passed today) → 2026-10-17; `oct 12 noon` → 2026-10-12 720; `9/1` → 2027-09-01; `5-6pm` → start 1020 duration 60; `from 5 to 6:30pm` → 1020 / 90; `every day 6am` → weekly [0..6] 360; `weekdays` → weekly [1..5] null; `every mon and wed 7am` → [1,3] 420; `mondays` → [1]; `gym @Gym tomorrow 6pm` → title `gym`, spaceIds ['g'], once 2026-10-11 1080; `@deep work` matches Space "Deep work" over "Deep"; `unknown @space stays text` (`call @mom` with no Mom space → title `call @mom`, spaceIds []); `tokens point into the original text` (for `lift tomorrow 6pm`: date token covers `tomorrow`, time covers `6pm`); `title never ends with a dangling at or on`.
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS (all suites).
- [ ] **Step 5: Commit** `"Budge 2: capture parser — dates, times, repeats, @spaces (pure, tested)"`.

### Task 3: Board logic — ordering, sections, search, commands

**Files:**
- Create: `src/logic/board/order.ts`, `src/logic/board/order.test.ts`, `src/logic/board/search.ts`, `src/logic/board/search.test.ts`, `src/logic/board/describe.ts`, `src/logic/board/describe.test.ts`

**Interfaces:**
- Produces (`order.ts`): `between(a: number | null, b: number | null): number` (fractional index: midpoint; `null` ends → ±1024 from the other; both null → 1024); `homeSections(s: { folders: Record<string, F>; folderSpaces: Record<string, string[]>; spaces: Record<string, unknown> }, spaceId: string | null): { pinned: F[]; rest: F[]; spaceId: string | null }` where `F` has `id, pinOrder, touchedAt, completedAt` — pinned by `pinOrder` asc, rest by `touchedAt` desc, completed folders excluded; a `spaceId` that no longer exists → behaves as `null` and returns `spaceId: null`.
- Produces (`search.ts`): `type Hit = { kind: 'folder' | 'block' | 'space' | 'command'; id: string; title: string; snippet?: string; folderId?: string }`; `COMMANDS: readonly { id: 'new-folder' | 'new-space' | 'settings' | 'today' | 'calendar'; title: string; words: string[] }[]`; `search(query: string, s: { folders; blocks; spaces }, limit = 30): Hit[]` — case- and accent-insensitive; every query word must prefix-match a word of the target; ranking: exact title > title prefix > title word > block text; commands rank first when matched; `go to <space>` / a space name returns that space as a hit; empty query → `[]`.
- Produces (`describe.ts`): `describeSchedule(s: ScheduleRow, today: string): string` — e.g. `Tomorrow · 5:00 PM`, `Mon & Wed · 7:00 AM`, `Every day`, `Weekdays · 6:00–7:00 AM`, `Sat, Oct 17`; uses the ported `formatMinute`.

- [ ] **Step 1: Write the failing tests**: `between` (`between(1,2)=1.5`, `between(null,0)=-1024`, `between(5,null)=1029`, `between(null,null)=1024`); `homeSections pins first in pin order`; `homeSections rest by last touched`; `homeSections hides completed`; `homeSections scopes to a space`; `homeSections falls back to all when the space is gone`; search: `matches title words by prefix`, `ignores case and accents` (`cafe` finds `Café`), `every word must match`, `exact title ranks first`, `finds text inside blocks with a snippet`, `commands match their words` (`new sp` → new-space first), `go to gym finds the space`, `empty query finds nothing`; describe: the five examples above with `today = '2026-10-10'`.
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS.
- [ ] **Step 5: Commit** `"Budge 2: board logic — pin ordering, home sections, search and commands, schedule wording"`.

### Task 4: UI kit additions

**Files:**
- Modify: `src/ui/Toast.tsx` (action support), `src/ui/index.ts`, `src/strings.ts`
- Create: `src/ui/Chip.tsx`, `src/ui/Sheet.tsx` (header row: title + Done), `src/ui/ColorDots.tsx`, `src/ui/GravityPicker.tsx`, `src/ui/undo.ts`

**Interfaces:**
- The look reaches native parts too: `ThemeProvider` calls `Appearance.setColorScheme(choice === 'system' ? null : choice === 'light' ? 'light' : 'dark')` so the keyboard, sheets and tab bar follow an in-app Dark/True black (Phase 1 review, Minor 7).
- `toast(msg: string, action?: { label: string; onPress: () => void })` — with an action it stays 5 s and the action is a 44 pt button.
- `undoToast(store: Store, msg: string): void` (`src/ui/undo.ts`) → `toast(msg, { label: S.undo, onPress: () => { const l = store.undo(); if (l) haptic('light') } })`.
- `<Chip label selected? color? onPress onLongPress? accessibilityLabel />` — pill, `RADIUS.l`, selected = `p.ink` fill / `p.ground` text; optional color dot.
- `<ColorDots value onChange />` — the six `CHARACTER` colors + none; `haptic('select')` on change.
- `<GravityPicker value: number | null onChange />` — five segments labelled Nudge…Judge in their character colors, with one line of help `S.gravityHelp`; never a number, never a bar.
- Strings: `undo: 'Undo'`, `deleted: (what) => \`Deleted ${what}\``, `gravityHelp: 'How much this one matters to you. It changes how Budge keeps it in view — never how it judges you.'`, `gravityNames: ['Nudge','Mudge','Budge','Hudge','Judge']`, plus the Home/Folder/Space/Search strings used in Tasks 5–8.

- [ ] **Step 1:** Implement. **Step 2:** `npx tsc --noEmit` clean; `npm test` green. **Step 3: Commit** `"Budge 2: UI kit — chips, color dots, gravity picker, undo toasts"`.

### Task 5: Home — the board

**Files:**
- Modify: `app/(tabs)/index.tsx` (rewrite)
- Create: `src/board/FolderCard.tsx`, `src/board/SpaceBar.tsx`, `src/board/SearchOverlay.tsx`, `src/board/useRestoredScroll.ts`

**Interfaces:**
- Consumes: Task 1 store wrappers; Task 3 `homeSections`, `search`, `COMMANDS`, `describeSchedule`; Task 4 kit.
- Behaviour:
  - **SpaceBar** under the title: `All` + one `Chip` per Space (by `position`) + `+` (opens Spaces sheet, Task 7). Selected space saved in kv `home.space`; the page tints its title dot with the space color.
  - **Sections:** Pinned (if any) then the rest, as `FolderCard`s in one column. Card = title (or `S.untitled`), first text block's first line (inkSoft, 2 lines), schedule line via `describeSchedule`, color as a 4 pt left edge, space dots. Same geometry for every card.
  - **Card interactions** via expo-router: `<Link href={/folder/${id}}>` + `Link.AppleZoom` (zoom into the folder); `Link.Preview` (long-press preview of the folder); `Link.Menu` with actions Pin/Unpin, Spaces…, Delete (`destructive`). Delete → `deleteFolder` + `undoToast`.
  - **Reorder pins:** in the Pinned section, Menu → "Move to top" / "Move up" / "Move down" (`movePin`). (Drag-reorder is Phase 5 polish — ledger.)
  - **Multi-select:** "Select" in the header → cards show a circle; tap toggles; a bottom bar: Pin, Add to space…, Delete (bulk = one undo entry).
  - **Pull down to search:** overscroll past 64 pt with `haptic('select')` at the threshold opens `SearchOverlay` (a full-screen sheet, keyboard up): results grouped Commands / Spaces / Folders / In folders; tap → navigate / run.
  - **Tap the Home tab while on Home** → scroll to top (native tabs default; verify).
  - **Restoration:** `useRestoredScroll('home')` saves `contentOffset.y` to kv `scroll.home` (throttled 300 ms) and restores it on mount.
  - **Empty states:** no folders → `Empty` with `S.homeEmptyTitle/Body`; a Space with none → `S.spaceEmpty(name)` and a button "Add a folder here".
- [ ] **Step 1:** Implement. **Step 2:** checks (tsc, test, doctor, export). **Step 3: Commit** `"Budge 2: Home — spaces bar, pinned and recent folders, zoom/preview/menu, select, pull-to-search"`.

### Task 6: The folder

**Files:**
- Create: `app/folder/[id].tsx`, `src/folder/BlockRow.tsx`, `src/folder/SlashMenu.tsx`, `src/folder/blocksInput.ts`, `src/folder/blocksInput.test.ts` (pure: markdown shortcuts)
- Modify: `app/_layout.tsx` (register `folder/[id]` with `presentation: 'card'`, swipe-down to close via the zoom transition)

**Interfaces:**
- Produces (`blocksInput.ts`, pure): `shortcut(body: string): { kind: 'heading' | 'check'; body: string } | null` — `# ` → heading, `[] ` / `[ ] ` / `- [ ] ` → check; `slashQuery(body: string): string | null` — body starting with `/` → the text after it.
- Behaviour: `Link.AppleZoomTarget` wraps the header so the card zooms into it. One scroll: title (`TYPE.title`, editable, autofocus when the folder is new and blank), `ColorDots`, Spaces chips (tap to toggle membership), `GravityPicker`, schedule line (if any) with "Remove" → `setSchedule(null)` + undo toast, then blocks: text (multiline), heading, check (tap circle toggles `checked`, `haptic('light')`). Return in a block → new text block after it; Backspace in an empty block → delete it and focus the previous. `/` opens `SlashMenu` (Text, Heading, Checklist). Every edit goes through `updateBlock` (coalescing undo). Closing (swipe down / back) with the folder blank (no title, no blocks with text, no schedule, no spaces, default color, no gravity) → hard delete with no toast (Budge's rule). Saves the open folder id in kv `folder.open` and clears it on close (Task 8 restores it).
- [ ] **Step 1: Write the failing tests** for `blocksInput.ts`: `# makes a heading`, `[] and - [ ] make a checklist item`, `plain text stays text`, `slashQuery reads after the slash`. **Step 2:** FAIL → implement → PASS. **Step 3:** build the screen. **Step 4:** checks. **Step 5: Commit** `"Budge 2: the folder — zoom in, one scroll, blocks with / menu and shortcuts, color, spaces, gravity"`.

### Task 7: Capture v2 and Spaces management

**Files:**
- Modify: `app/capture.tsx` (rewrite)
- Create: `app/spaces.tsx` (sheet), `src/capture/ParsedPreview.tsx`

**Interfaces:**
- Capture: same draft key `capture`; under the text field, `ParsedPreview` shows chips for what was understood (date, time, repeat, spaces) in `p.accentBright`, computed by `parseCapture(text, new Date(), spacesList)` on every change; typing `@` shows a row of matching Space chips — tap inserts `@Name `. If Home is scoped to a Space, it's pre-selected (removable chip). Save → one `mutate("Caught a thought")`: folder (title), `setFolderSpaces`, `setSchedule` → `haptic('success')`, clear draft, close. Empty text → Save disabled.
- Spaces sheet: list by `position`; tap → rename inline; color via `ColorDots`; Menu: Move up / Move down / Delete (undo toast — "Folders stay where they are"); "+ New space" row at the bottom (name field + color).
- [ ] **Step 1:** Implement. **Step 2:** checks. **Step 3: Commit** `"Budge 2: capture understands dates, repeats and @spaces as you type; Spaces sheet"`.

### Task 8: Restoration, phone check, handoff

**Files:**
- Modify: `app/_layout.tsx`, `app/(tabs)/_layout.tsx`, `docs/HANDOFF.md`
- Create: `docs/PHONE-CHECK-P2.md`

- [ ] **Step 1: Restoration.** Save the last tab in kv `nav.tab`; on launch go to it. If kv `folder.open` is set and the folder exists, reopen it on top (no zoom). Home scroll and Space restore via Task 5.
- [ ] **Step 2:** `docs/PHONE-CHECK-P2.md` — Do/Expect rows for every behaviour in Tasks 5–8 and each Review Focus line, plus "Phase 1 checks still pass".
- [ ] **Step 3:** Update `docs/HANDOFF.md` (what's built, decisions, next = Phase 3). Run all checks; commit; push the branch.
- [ ] **Step 4:** Full independent review of the branch (data changes) before `main`; then the founder's phone check.
