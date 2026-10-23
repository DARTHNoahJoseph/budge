# Notes as Messages — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Notes read as message blocks with their date and time always shown, pinned notes in an order set by holding and dragging, an orb-style fan of options that always closes on an outside tap, and subtasks that can be scheduled onto Today and the Calendar.

**Architecture:** Data first (Storage 8 `schedules.block_id`, store `setNoteSchedule`, sync + Supabase), then Today/Calendar titling, then the Notes UI rewrite in `src/folder/`.

**Tech Stack:** Expo 57 / RN 0.86, Reanimated 4 + worklets 0.10.1, gesture-handler, `@expo/ui` (SwiftUI DatePicker, already linked), SQLite store, `node:test`.

**Spec:** `docs/superpowers/specs/2026-10-23-notes-as-messages.md` (+ mockup Notes tab).

## Global Constraints

- No new native modules (OTA update must work): `@expo/ui` is already in the build via `expo-widgets`; import it from `@expo/ui/swift-ui`. If it isn't a direct dependency, add it with `npx expo install @expo/ui` (same version as installed) — report the version.
- `react-native-worklets` stays 0.10.1. Every UI-thread callback is a `'worklet'`; JS only via `runOnJS`.
- One Undo per user action. Strings in `src/strings.ts`. Reduce Motion respected. 44 pt targets.
- The fan must close on any tap outside its options and that tap must do nothing else.
- Log every change in `docs/UPDATES.md`. Checks: `npm test`, `npx tsc --noEmit`, `npx expo-doctor` (known patch-version failure only), `npx expo export --platform ios`.

## Review Focus

1. Fan open + scroll / tab tap / tap on another note / tap on the scrim → fan closes, nothing else happens (Task 3).
2. Deleting or un-subtasking a scheduled subtask removes the schedule; Undo brings both back (Task 1 tests).
3. A pulled schedule row from an older phone without `block_id` applies (null) (Task 1).
4. Hold-drag on a pinned note inside the scrolling page: no scroll, no card close (Task 3).
5. A scheduled subtask whose text is very long or empty — Today/Calendar titles fall back to the folder title (Task 2 test).

### Task 1: Storage 8, store, sync, server

**Files:** `src/data/schema.ts`, `src/data/store.ts`, `src/logic/sync/incoming.ts`, `supabase/migrations/20261023000001_schedule_block.sql`; tests `src/data/store12.test.ts`, sync tests.
**Produces:** `ScheduleRow.blockId: string | null`; `store.setNoteSchedule(blockId: string, when: { date: string; startMinute: number | null } | null): boolean` (once schedule; duration 60 when timed, null when not; replaces an existing one for that block; null clears) — one Undo; `setNoteKind(id,'text')` and `deleteBlock(id)` also remove that block's schedule in the same mutate; `noteSchedule(state, blockId)` helper or selector.
- [ ] Failing tests: create/update/clear; one Undo each; note-ify and delete remove it and Undo restores; Storage 8 adds column (old export imports); sync round-trip of `block_id` and a row without it → null.
- [ ] Implement; `npm test`, `tsc`; commit. (Controller applies the Supabase migration after review.)

### Task 2: Today and Calendar show scheduled subtasks by their text

**Files:** `src/logic/today/adapter.ts` (and whatever turns schedules into Today/Calendar items), `src/calendar/data.ts`, `src/folder/SchedulePart.tsx` (list shows "‹subtask text›" for a block schedule), tests.
- [ ] Failing tests: a block schedule's item is titled with the subtask text (trimmed, first line); empty/missing block → folder title; urgency color unchanged; check-ins work as for any point.
- [ ] Implement; tests; commit.

### Task 3: Notes UI — message blocks, pinned drag, the fan, scheduling

**Files:** rewrite `src/folder/NotesPart.tsx`, `src/folder/NoteRow.tsx`; replace `src/folder/NoteMenu.tsx` with `src/folder/NoteFan.tsx`; `src/logic/folder/notesView.ts` (+ tests: pinned by position, rest newest first, no headers, undated last; `noteMeta(block)` → "Wed 22 Oct · 3:42 PM[ · edited]" or "Before notes were dated"; `noteFanSpots(touch, cardSize, count)` kept inside the card); strings.
- [ ] Build per the spec's "The Notes tab". The fan: a full-card transparent catcher under the options while open (closes on any tap, swallows it); options as icon + name with the orb glow; opens at the touch point. Tap = open fan; hold still 0.4 s = open fan (haptic); hold then move on a pinned note = drag (lift, follow, drop → `moveNote` within pinned). Schedule: inline `@expo/ui` DatePicker (date and hourAndMinute) + Set / Clear → `setNoteSchedule`.
- [ ] `npm test`, `tsc`, `expo export`; report phone checks; commit.

### Task 4: Records and checks

- [ ] `docs/UPDATES.md` entry (what changed, phone checks, migration applied), `docs/HANDOFF.md` (Notes, Storage 8, tests), What's new line; all four checks; commit. Controller: final review, `eas update`.
