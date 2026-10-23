# Notes as messages

Founder, 2026-10-23, after using Notes: notes are for leaving yourself messages. Each should read like an organized
message — its own block, text over the background, the date and time under it on the bottom left in a slightly
smaller size; newest at the top; pinned ones above, in an order you set by holding the note and dragging it; tap or
hold a note and its options fan out like the orb; tapping anywhere else closes the fan (it got stuck in the mockup —
it must never get stuck); a subtask can be scheduled with a date and time. "Let's full send the update."
Reference: the Notes tab of the mockup `docs/mockups/folder-card-tabs.html` (https://claude.ai/artifact/F4zLg3Veg9cd8MfJ2nznHB).
This replaces the "Notes" section of `2026-10-20-folder-page-and-notes.md`; everything else there stands.

## The Notes tab

- **Top:** "+" and the "Add note" box with a **☐ Subtask** toggle (as now). Return adds the note, dated now; the box
  stays ready.
- **Pinned** notes first, under a small "Pinned" label, in the order you set. Then **every other note newest first**.
  No day headers, no "Your order" heading, no ≡ handles.
- **Each note is a message block:** soft background (`ground`; pinned ones tinted a little with the accent), rounded
  (≈ 16 pt), padding ≈ 11/13 pt. Inside: the text (≈ 15 pt, wraps), a checkbox on the left if it's a subtask (ticks in
  place; a done subtask is struck through and faint), a small pin glyph on the right if pinned, a **scheduled chip**
  ("🗓 Fri 24 Oct · 10:00 AM", accent on a light accent pill) if it's a scheduled subtask, and under everything the
  **date and time it was written**, bottom left, ≈ 11.5 pt, faint, always shown ("Wed 22 Oct · 3:42 PM", plus
  " · edited"; undated notes say "Before notes were dated").
- **Tap a note, or hold it still (≈ 0.4 s, haptic):** its options **fan out from where it was touched**, like the orb
  (`src/orb/OrbFan.tsx`): icon + name, no circles, the orb's soft glow under the finger, `SPRINGS.snappy`, 30 ms
  apart, spread over the top from 9 o'clock to 3 o'clock, kept inside the card. Options: **Pin / Unpin**, **Subtask /
  Note**, **Schedule / Reschedule** (subtasks only), **Edit**, **Delete** (red; undoable with a toast). Choosing one
  runs it and tucks the fan in. **Tapping anywhere that isn't an option closes the fan** — the empty space around it,
  another note, the page, the tabs — and that tap does nothing else. A plain scroll never opens it.
- **Hold a pinned note and drag:** after the hold, moving the finger lifts the note (shadow) and it follows; letting
  go puts it there among the pinned notes (`moveNote`). Unpinned notes can't be dragged (they're newest first).
- **Edit:** the note's text becomes editable in place; it saves as you type (as now) and ends on Return or tapping
  away.
- **Schedule (subtasks):** an inline picker under the note — **date** and **time** with iOS's own picker
  (`@expo/ui` SwiftUI `DatePicker`, already in the app through `expo-widgets`), **Set** and (when scheduled) **Clear**.
  Set creates/updates the subtask's one-time time; Clear removes it.
- VoiceOver: each note reads its text, "Pinned"/"Subtask"/"Done", when it was written and when it's scheduled; a
  custom action opens the options; the options are buttons; Move up/Move down actions on pinned notes.

## Scheduled subtasks

- Stored as a **one-time schedule** of the folder (`schedules` row, `recur: 'once'`, date, start minute or none,
  duration 60 if timed) with a new **`block_id`** pointing at the subtask. One subtask has at most one.
- It shows wherever the folder's times show — **Today, Calendar, the Schedule tab's list and calendar** — titled with
  the **subtask's text** (the folder's title beside it where there's room), in the folder's urgency color.
- Making the subtask a plain note, or deleting it, removes its schedule in the same Undo. Ticking it done doesn't.
- **Storage 8:** `schedules.block_id TEXT`. **Sync:** `block_id` travels with schedules; Supabase migration adds
  `schedules.block_id text` (founder pre-approved schema changes for shared Spaces, 2026-10-20; applied before the
  update ships).

## Not changing

Home keeps showing each folder's latest note line (open question to the founder). Unpinned notes stay newest first.
Store actions from 2026-10-20 stay (setNotesNewestFirst stays but nothing in the UI uses custom order for unpinned
notes; a folder already in "Your order" shows newest first).

## Testing

Pure: notes order (pinned by position, rest newest first, undated last), meta label, fan spots (inside the card for
touches near each edge). Store: setNoteSchedule create/update/clear, removal on note/delete, one Undo each; Storage 8;
sync round-trip of block_id. Today/Calendar: a subtask schedule appears titled by the subtask. The four project
checks; an independent final review; publish with `eas update`.
