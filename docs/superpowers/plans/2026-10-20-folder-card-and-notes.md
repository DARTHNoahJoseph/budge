# The Folder Card, Notes and One Urgency — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Folders open as a 70% card with a binder tab rail (Urgency, Spaces, Schedule, Notes), a habit/task fan, dated notes with pins, subtasks and custom order; urgency is the folder's only color; Home draws folders like the folder icon.

**Architecture:** Data first (Storage 7 columns + store actions, sync columns + Supabase migration), then pure view-model logic in `src/logic/folder/` with tests, then the Budge 1 import update, then the UI: the card route and shell, the Schedule calendar, Notes, and Home's folder button. The UI follows the mockup `docs/mockups/folder-card-tabs.html` for anything the text leaves open.

**Tech Stack:** Expo 57 / React Native 0.86, expo-router (Stack), Reanimated 4 + react-native-worklets 0.10.1, react-native-gesture-handler, react-native-svg, expo-symbols, SQLite store (`src/data/store.ts`), `node:test`.

**Spec:** `docs/superpowers/specs/2026-10-20-folder-page-and-notes.md` (and the mockup it names).

## Global Constraints

- `react-native-worklets` stays 0.10.1; no new native modules (everything needed is installed).
- Every user-facing string in `src/strings.ts`. Every control has an accessibility label; Reduce Motion turns movement into crossfades (`useReduceMotion`, `CROSSFADE_MS`).
- Motion: only `SPRINGS.snappy` (tools, the fan) and `SPRINGS.calm` (the card arriving); the tab light-up is a 1150 ms timing.
- Every user action is one Undo (`store.mutate` / existing patterns); Delete folder stays undoable.
- Callbacks passed to `withTiming`/`withSpring` that run on the UI thread must be worklets (`'worklet'`) — see the OrbFan fix `e481522`.
- No streaks, counts of days, or reminders in Notes.
- Log every change in `docs/UPDATES.md` (CLAUDE.md).
- Checks: `npm test`, `npx tsc --noEmit`, `npx expo-doctor` (its one failure — Expo patch versions — predates this work), `npx expo export --platform ios`.

## Review Focus

1. **Shared Spaces with an older phone**: a pulled row without the new columns must apply with defaults (pinned 0, notes_custom 0, nulls) — Task 2 test.
2. **Reordering notes in a folder with undated (null `created_at`) notes and pins** — order stays stable, Undo restores it — Tasks 1 and 3 tests.
3. **Very long titles and notes** (wrap, no clipped text) in the card and the folder button — Task 5/7/8 manual check list in the report; folder-button path test with tiny and huge sizes (Task 3).
4. **Swipe-down vs scrolling inside the card**: dragging a note or scrolling Notes must not close the card; only a downward drag starting on the card's top (grab bar/title area) or when the page is scrolled to the top closes it — Task 5.
5. **Urgency cleared while the Home filter is set to that urgency** — the folder leaves the filtered view; the filter itself never breaks — Task 3 test (urgency filter parsing) + Task 8.

---

### Task 1: Storage 7 and the store

**Files:** Modify `src/data/schema.ts`, `src/data/store.ts`; Test `src/data/store11.test.ts` (new), `src/data/schema.test.ts`.

**Interfaces — Produces:**
- `Block` + `createdAt: number | null; editedAt: number | null; pinned: boolean`. `Folder` + `kind: 'habit' | 'task' | null; notesCustom: boolean`. `toBlock/blockRow/toFolder/folderRow` map `created_at, edited_at, pinned, kind, notes_custom`.
- Store methods (each one Undo unless noted; return false when nothing changed):
  - `addNote(folderId: string, body: string, opts?: { subtask?: boolean }): Block | null` — kind `'check'` if subtask else `'text'`, `createdAt = now`; position: in custom order, before the first unpinned note; else after the last (position only matters in custom order).
  - `updateBlock` — a body change also sets `editedAt = now` (coalesced with the typing, so one edit).
  - `setNotePinned(id: string, pinned: boolean): boolean`.
  - `setNoteKind(id: string, kind: 'text' | 'check'): boolean` (unchecks when becoming text).
  - `moveNote(id: string, beforeId: string | null): boolean` — within its group (pinned or not); writes positions for the folder's notes in the current shown order (so switching from newest-first keeps what the person saw) and sets the folder's `notesCustom = true`; one Undo.
  - `setNotesNewestFirst(folderId: string): boolean` — `notesCustom = false`.
  - `setUrgency(folderId: string, gravity: number | null): boolean` — writes `gravity` and `color` (`CHARACTER` color for 1–5 = nudge…judge, or null).
  - `setKind(folderId: string, kind: 'habit' | 'task' | null): boolean`.
  - `updateFolder` no longer accepts `color` (urgency owns it); `createFolder`/`createFolderWith` callers that pass a color: keep working by mapping a character color to its urgency, else ignore it.
- Storage 7 SQL (one migration): add the five columns (`blocks.created_at INTEGER`, `blocks.edited_at INTEGER`, `blocks.pinned INTEGER NOT NULL DEFAULT 0`, `folders.kind TEXT`, `folders.notes_custom INTEGER NOT NULL DEFAULT 0`), then the one-urgency update: gravity from a character color where gravity is null; color from gravity where gravity is set; color null where gravity is null and color isn't a character color (compare `upper(color)`; hexes from `CHARACTER`).

- [ ] **Step 1: Failing tests** (`store11.test.ts`, `schema.test.ts`):
  - `storage 7: urgency and color become one` — fixtures for each rule (character color no gravity → gravity; gravity 4 with violet → cyan; violet no gravity → null; gravity null color null stays).
  - `storage 7 guard`: the migration's hexes equal `CHARACTER` in order (as Storage 6's test does).
  - `addNote stamps createdAt and adds one Undo; Undo removes it`; `subtask: kind check`.
  - `editing a note's text sets editedAt once while typing (coalesced)`.
  - `setNotePinned / setNoteKind (unchecks) / each one Undo`.
  - `moveNote switches to custom order, keeps the shown order for the others, Undo restores order and the flag`; with an undated note and a pinned note present.
  - `setNotesNewestFirst clears the flag`.
  - `setUrgency writes gravity and color together; null clears both; one Undo`.
  - `setKind sets, clears; one Undo`.
  - `an old export (version 6) still imports` (columns default).
- [ ] **Step 2:** `npm test` → FAIL. **Step 3:** implement. **Step 4:** `npm test` all pass; `npx tsc --noEmit` clean (fix every caller the type changes reach). **Step 5:** commit "Storage 7: dated, pinnable notes; habit or task; urgency is the color".

### Task 2: Sync the new columns

**Files:** Modify `src/logic/sync/incoming.ts` (`PHONE_COLUMNS`), `src/logic/sync/outgoing.ts` if it lists columns; Create `supabase/migrations/20261020000003_notes_and_kind.sql`; Test the sync tests that cover round-trips (find them: `grep -rl PHONE_COLUMNS\|incoming( src`), and `supabase/tests` if `npm run test:server` can run locally (report if it can't).

**Interfaces — Produces:** blocks sync `created_at, edited_at, pinned`; folders sync `kind, notes_custom`. A pulled row missing them applies with `pinned 0, notes_custom 0`, nulls.

- [ ] **Step 1: Failing tests:** `new columns round-trip phone → server row → phone`; `a row without the new columns applies with defaults`.
- [ ] **Step 2–4:** implement; migration SQL: `alter table public.blocks add column created_at bigint, add column edited_at bigint, add column pinned integer not null default 0 check (pinned in (0,1)); alter table public.folders add column kind text check (kind in ('habit','task')), add column notes_custom integer not null default 0 check (notes_custom in (0,1));` and update the `pull` function only if it lists columns explicitly (it uses `to_jsonb(r)`, so it shouldn't). `npm test`, `tsc`.
- [ ] **Step 5:** commit. (The controller applies the migration to Supabase project `budge-2` after review — not the implementer.)

### Task 3: Folder view logic (pure)

**Files:** Create `src/logic/folder/notesView.ts`, `src/logic/folder/calendar.ts`, `src/logic/folder/urgency.ts`, `src/logic/folder/shape.ts` + tests; Modify `src/logic/board/order.ts` only if needed for the urgency filter.

**Interfaces — Produces:**
- `urgency.ts`: `URGENCY: { gravity: 1|2|3|4|5; key: 'nudge'|…|'judge'; color: string }[]`; `colorForGravity(g: number | null): string | null`; `gravityForColor(hex: string | null): number | null`; `URGENCY_FILTERS` (Nudge…Judge with hex) and `readUrgencyFilter(hex: string | null): string | null` (a character hex stays; anything else → null).
- `notesView.ts`: `type NoteRow = { kind: 'header'; label: string; id: string } | { kind: 'note'; block: Block }`; `notesView(blocks: Block[], custom: boolean, today: string): { pinned: Block[]; rest: NoteRow[]; ordered: boolean }` — pinned (custom: by position; else newest first, undated last); rest: custom → notes by position, no headers; else newest first with day headers ("Today", "Yesterday", "Tue 14 Oct", "Tue 14 Oct 2025"), undated last without a header. Headings count as notes. `noteTime(b: Block): string | null` → "Tue 14 Oct · 3:42 PM" (+ " · edited"), fixed English names, 12-hour clock.
- `calendar.ts`: `weekOf(date: string)`, `monthOf(date: string)`, `shift(view, date, by: -1|1)`; `calendarModel(view: 'week'|'month', anchor: string, schedules: ScheduleRow[], today: string): { title: string; days: { date: string; day: number; inMonth: boolean; today: boolean; on: boolean }[] }` — titles "Oct 18 – 24", "Oct 26 – Nov 1", "Dec 27 – Jan 2", "October 2026"; weeks start Sunday; month = 42 days; `on` from weekly days / once dates (reuse `weekdayOf`).
- `shape.ts`: `folderPath(w: number, h: number, stroke = 1.8): string` — the outline from the spec (tab ≈ 36% ≤ 150, tab height 10, slope 10, body radius 14, tab top-left radius 7, stroke kept inside).

- [ ] **Step 1: Failing tests** for each function (exact strings above; month/year rollovers; a once date; `on` for weekly days; headers across a year; undated last; custom order ignores dates; `folderPath` starts with `M`, ends with `Z`, stays within `[0,w]×[0,h]` for w,h in {40×30, 390×80, 2000×400}; filter reading keeps character hexes and drops violet).
- [ ] **Steps 2–5:** implement, `npm test`, commit.

### Task 4: Budge 1 import — kind and dated notes

**Files:** Modify `src/logic/budge1/plan.ts`, `src/logic/budge1/plan.test.ts`.

- [ ] **Step 1: Failing tests:** `kind habit/task → folders.kind; anything else null`; `notes paragraphs get created_at = createdAt`; `day-log entries become notes dated by createdAt, else date at noon local, no date prefix, no "Log" heading`; existing tests updated where they pinned the old "Log" format.
- [ ] **Steps 2–5:** implement; rows include `created_at`, `edited_at: null`, `pinned: 0`, folders `kind`, `notes_custom: 0`; `npm test`; commit.

### Task 5: The folder card — route, shell, rail, overview, urgency, spaces, habit/task fan

**Files:** Modify `app/_layout.tsx` (folder route: `presentation: 'transparentModal'`, `animation: 'none'`, `gestureEnabled: false`); Rewrite `app/folder/[id].tsx` as the card shell; Create `src/folder/Card.tsx` (scrim, rising card at 70% height, swipe-down, floating lettering, grab bar), `src/folder/TabRail.tsx`, `src/folder/KindFan.tsx`, `src/folder/Overview.tsx`, `src/folder/UrgencyPart.tsx`, `src/folder/SpacesPart.tsx`; Modify `src/board/FolderCard.tsx` (remove `Link.AppleZoomTarget`/zoom link if it conflicts; open with `router.push`); strings.

**Interfaces — Consumes:** Task 1 store actions; Task 3 `urgency.ts`. **Produces:** `app/folder/[id].tsx` renders `<Card onClose>` with the title, `KindFan`, `TabRail` (`tab: 'urgency'|'spaces'|'schedule'|'notes'|null`, default `'notes'`), and the open part; parts for schedule and notes are placeholders filled by Tasks 6 and 7 (`src/folder/SchedulePart.tsx`, `src/folder/NotesPart.tsx` exporting `SchedulePart({ folderId })`, `NotesPart({ folderId })`).

- [ ] **Step 1:** Build per the spec sections "The folder card", "The habit/task button", "The tab rail", "The overview", "Urgency", "Spaces"; the mockup for spacing. Swipe-down: a Pan on the top area (grab bar + title row), plus closing when the page's scroll is at the top and the drag is downward. Close = animate down then `router.back()`; scrim tap the same. Delete = double tap within 3 s → `deleteFolder`, close, `undoToast`.
- [ ] **Step 2:** `npx tsc --noEmit`, `npm test`, `npx expo export --platform ios` (bundles). Report a manual check list (what to look at on the phone).
- [ ] **Step 3:** commit.

### Task 6: Schedule part with the calendar

**Files:** Create `src/folder/SchedulePart.tsx` (move the existing schedule UI out of the old folder page: times, for whom, remove, travel, "+ Add a time"), `src/folder/CalendarStrip.tsx`.

**Interfaces — Consumes:** `calendarModel`, `shift` (Task 3).
- [ ] Build per "Schedule"; ‹ › move by week/month; Week | Month segmented control; days `on` filled with the urgency color at ~22% + dot; today outlined. tsc, test, export; commit.

### Task 7: Notes part

**Files:** Create `src/folder/NotesPart.tsx`, `src/folder/NoteRow.tsx`, `src/folder/NoteMenu.tsx`; strings.

**Interfaces — Consumes:** Task 1 actions (`addNote`, `updateBlock`, `setNotePinned`, `setNoteKind`, `moveNote`, `setNotesNewestFirst`, `deleteBlock`), Task 3 `notesView`, `noteTime`.
- [ ] Build per "Notes": add box on top with ☐ Subtask toggle; pinned group; day headers / "Your order" + Newest first; tap → time under the note (one at a time); hold 0.5 s → menu (subtask/note, pin/unpin, edit, delete, cancel) with a haptic; ≡ handle drag within the group (Gesture.Pan on the handle, lift + shadow, drop calls `moveNote`); subtasks tick in place. VoiceOver labels include the time. tsc, test, export; commit.

### Task 8: Home — the folder button and the urgency filter

**Files:** Modify `src/board/FolderCard.tsx` (the `Body`), `app/(tabs)/index.tsx` (filter menu), strings.

**Interfaces — Consumes:** `folderPath`, `URGENCY_FILTERS`, `readUrgencyFilter`, `colorForGravity`.
- [ ] Body: `react-native-svg` `Path` from `folderPath(width, height)` measured with `onLayout`, stroke = urgency color (else `inkFaint`), fill = that color at 12% over `surface`; habit/task symbol (`arrow.triangle.2.circlepath` / `checkmark.circle`) only when set; title; latest note's first line (newest by `createdAt`, falling back to the first line as now), else schedule, else "No notes yet"; pins/select/drag/menu unchanged. Filter: "Urgency…" with Nudge…Judge; saved filter read through `readUrgencyFilter`. tsc, test, export; commit.

### Task 9: Records, checks, apply, publish

- [ ] `docs/UPDATES.md` entry (what changed, Supabase migration applied, what to check on the phone); `docs/HANDOFF.md` (folder card, notes, Storage 7, test count); What's new line (`src/settings/whatsNew.ts`).
- [ ] All four checks.
- [ ] Commit.
- [ ] (Controller) apply the Supabase migration, final independent review, then `eas update --channel preview`.
