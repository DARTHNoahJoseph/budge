# The folder page, Notes, and one urgency

Founder, 2026-10-20: the folder page is empty at the top; there's no notes portion ("very important"); color and
urgency were one thing in Budge 1 and should be again; checklist items look out of place — use Notes for them; bring
Budge 1's essentials over (urgency first, then habit or task, title, schedule, notes). Research behind the Notes
design: `docs/research/reports/Captivating notes in personal apps.md` (recommendations referred to as R1–R11).

## Goal

A folder reads top to bottom the way Budge 1's ideas did, starts right at the top, and has a Notes section people
want to use: every note dated, the time a tap away, nothing that nags. Urgency is the one thing that colors a folder.

Success: open any folder and the urgency, Spaces, habit/task and title are visible without scrolling; adding a note
is one tap into a box that's always there; tapping a note shows when it was written and tapping again hides it;
checklist steps live in Notes; a folder's color always matches its urgency; Home cards show the latest note.

## The page, top to bottom

1. **Top row**, slim: **Completed** (left; founder: not "Mark done" — on a completed folder it reads "Not completed")
   · Close (right), at the top of the safe area with the page's normal margins — no empty band above it. The title and
   everything below move up with it.
2. **Urgency**: five chips, Nudge · Mudge · Budge · Hudge · Judge, each in its character color; the chosen one is
   filled, the rest outlined. Tapping the chosen one again clears it (no urgency). This replaces both the "How much
   it matters" picker and the folder's color dots (see "One urgency").
3. **Spaces**: the folder's Spaces as chips, plus "+ Space" — moved up from the bottom (founder).
4. **Habit or task**: a two-option segmented control, Habit · Task, neither chosen for a new folder; tapping the
   chosen one clears it. Brought back from Budge 1.
5. **Title** — as now (large, multiline).
6. **Schedule** — as now (times, for whom, travel), when there is one.
7. **Notes** (below).
8. **Icon** — at the bottom, as now. (The color picker is gone.)
9. **Delete folder** — at the very bottom, in red. **It needs a double tap** (founder): the first tap changes it to
   "Tap again to delete" for 3 seconds (a light haptic); a second tap within that time deletes the folder, closes the
   page and shows the usual toast with Undo. Waiting it out, or scrolling away, resets it. VoiceOver: one activation
   with a confirm ("Delete folder? · Delete"), since a double tap is VoiceOver's own activate gesture.

## Notes

A folder's notes are its lines, reshaped. Each note is a row in `blocks` (so it already saves, undoes and syncs),
now carrying **when it was written**.

- **Shown oldest first, newest at the bottom**, next to the box where the next one is written (R1, R2), under quiet
  **day headers**: "Today", "Yesterday", then "Tue 14 Oct" (and "Tue 14 Oct 2025" for another year). No "23 days
  ago" (R3). Notes from before notes were dated (no date) sit at the top under no header.
- **Tap a note to show its date and time underneath** ("Tue 14 Oct · 3:42 PM", plus " · edited" if it changed) in
  small faint text; **tap it again to hide it** (founder: like Hinge). Only one note shows its time at a time.
  VoiceOver reads every note with its time, and day headers are headings (R4).
- **"Add a note…" box** at the end of the notes, always there (R1). Its placeholder follows the folder: a habit asks
  "How did it go?", a task "What's next on this?", anything else "Add a note…" (R6). Return adds the note (dated now)
  and keeps the box ready for the next; nothing to press "Send".
- **A note can be a step**: a small checkbox control on the box makes the next note a checklist step; a step shows a
  checkbox you can tick in place (founder: checklist items belong in Notes). Steps are notes too — dated, timed,
  ordered by when they were written.
- **Editing**: tap a note's text to edit it (as now); saving a changed note marks it edited (the time it was edited is
  kept; the written time never changes). Deleting a note is undoable, as everything is.
- **Headings** stay readable: an existing heading shows as a note in bold. New notes can't be headings (the day
  headers do that job).
- **Drag to reorder** is removed: notes are ordered by when they were written.
- **No streaks, gaps, counts or reminders**, ever (R5). Nothing says how long since the last note.
- **Home cards** show the first line of the folder's latest note under the title, one line, faint (R7).
- Search already finds a folder by its lines' text; it now finds it by its notes (the same rows).

Not in this version: photos and voice in notes, markers/reactions, "On this day" (R8, R10, R11 — later).

## One urgency

Urgency (gravity 1–5) is the folder's only color: a folder's `color` is always its character's color
(`CHARACTER` in `src/design/palette.ts`), or none when it has no urgency.

- Setting urgency sets both `gravity` and `color` in the same change (one Undo). There's no other way to set a
  folder's color.
- **Storage 7** (one-time): every folder whose color is a character color and has no urgency gets that urgency
  (Storage 6 did this for Budge 1 folders only); every folder with an urgency gets its character's color; a folder
  with a color that isn't a character's and no urgency loses the color (it can't be shown any more).
- Home's "Color…" filter becomes "Urgency…" (Nudge … Judge), filtering by gravity. A saved color filter is read as
  the matching urgency, or dropped.
- Spaces keep their own colors.
- The Budge 1 import already sets both (color and gravity from the character name).

## Habit or task

A new nullable `folders.kind`: `'habit' | 'task' | null`. Set on the folder page (4). It changes the notes
placeholder and is shown nowhere else yet. **Budge 1 import** brings `kind` across (it was dropped before);
**Storage 7** can't recover it for folders already imported — re-importing isn't needed for anything else, so the
update log tells the founder how to set it (or re-import into a fresh install).

## Storage and sync

- **Storage 7** (phone): `blocks.created_at INTEGER`, `blocks.edited_at INTEGER` (ms, nullable),
  `folders.kind TEXT` (nullable), plus the one-urgency update above. Existing lines keep `created_at` null (shown
  undated, at the top). Only adds nullable columns, so older exports still import.
- New notes get `created_at = now`; a text change sets `edited_at = now` (coalesced typing counts as one edit).
- **Budge 1 import** dates notes: each `notes` paragraph → `created_at` = the idea's `createdAt`; each day-log entry
  → its own date (at noon local, or `createdAt` if it has one), body without the "Oct 3 —" prefix, no "Log" heading.
  `kind` → `folders.kind`.
- **Server** (shared Spaces): a Supabase migration adds `blocks.created_at bigint`, `blocks.edited_at bigint`,
  `folders.kind text check (kind in ('habit','task'))`. It must be applied to project `budge-2` **before** a build or
  update that sends these columns reaches anyone. Founder approved applying it (2026-10-20): it's applied with the
  Supabase tools as part of the build, before any update is published.
- Exports carry the new columns; `checkImport` needs no change (plain column names).

## Testing

- Pure logic, test-first: grouping notes into days and labelling headers (today/yesterday/date/other year, undated
  first); the time label; placeholder by kind; latest-note line for Home; urgency ↔ color (set, clear, Storage 7 on
  each case); urgency filter parsing (old color filter → urgency); Budge 1 import dating and kind.
- Store: adding a note stamps `created_at`; editing stamps `edited_at` once per coalesced edit; setting urgency
  writes gravity and color in one Undo; nothing else can set color.
- Sync: the new columns round-trip through outgoing/incoming; a row from an older phone without them still applies.
- The four project checks; an independent review (data + sync change); the founder checks the page on the phone.

## Not in scope

Photos/voice in notes, markers, "On this day", reminders of any kind, showing habit/task on Home, Settings redesign
(separate spec).
