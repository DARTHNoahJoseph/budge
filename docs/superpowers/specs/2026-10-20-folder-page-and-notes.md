# The folder card, Notes, and one urgency

Founder, 2026-10-20, over many rounds on the mockup `docs/mockups/folder-card-tabs.html`
(https://claude.ai/artifact/F4zLg3Veg9cd8MfJ2nznHB — **the mockup is the reference for anything this text leaves
open**). Research behind Notes: `docs/research/reports/Captivating notes in personal apps.md`. Approved to plan and
build: "Update the folder spec to match the mockup, then plan and build it."

## Goal

A folder opens as a card over Home, reads the way Budge 1's ideas did (urgency, Spaces, habit or task, title,
schedule, notes), and has Notes people want to use: every note dated, the time a tap away, pins, subtasks, their own
order, nothing that nags. Urgency is the one thing that colors a folder.

## Home: the folder button

Each folder on Home is drawn like the folder icon, at full size:
- an outline in the folder's urgency color (CHARACTER color; grey `inkFaint` with no urgency), stroke ≈ 1.8 pt,
  rounded body corners (≈ 14 pt), and a **tab on the top left** (≈ 36% of the width, ≤ 150 pt, ≈ 10 pt tall) with a
  rounded top-left corner and a **right side that slopes down** into the body;
- filled with a soft shade of the same color (≈ 12% over `surface`);
- inside: the habit/task icon in the full color **only when set** (no folder icon), the title (headline), and the
  first line of the latest note (subhead, one line), else the schedule, else "No notes yet".
Drawn with `react-native-svg` to the card's measured size so the stroke weight is constant. Pins, select mode, the
drag handle, swipe right = done and hold for the menu keep working as now. Home keeps "most urgent first".

## The folder card

Opening a folder (from Home, Today, Calendar, Search, Capture, Tell, a notification) shows it as a **card over the
screen it came from**: the screen behind dims (scrim), and the card rises from the bottom to **70% of the screen
height** (spring, `SPRINGS.calm`; Reduce Motion: a crossfade).
- **Closing:** swipe the card down (it follows the finger; let go past ≈ 90 pt or with a downward fling and it
  closes, else it springs back), or tap the scrim. There is **no Close button and no Completed button** (completing
  stays swipe-right on Home and the folder's menu). VoiceOver: an "Close folder" accessibility action on the card
  and the scrim is a button labelled "Close folder".
- **"SWIPE DOWN TO CLOSE"** floats just above the card's top edge, centered: plain uppercase block lettering, no pill,
  ≈ 13 pt (≈ 1/16 inch tall), letter-spaced, `ink` at ≈ 42% opacity; it fades in as the card arrives.
- **Top of the card:** a grab bar, then the **title**, large (≈ 34 pt, heavy, editable in place, wraps), and at the
  top right the **habit/task button**.
- **Below the title:** the **tab rail** down the left edge and the **page** to its right.

### The habit/task button

Shows the current choice as its icon in `accentBright` with a small label: two arrows circling (Habit), a check in a
circle (Task), or a faint dashed circle (Not set). **Every new folder starts at Not set.** It works like the orb's
fan (`src/orb/OrbFan.tsx`): tap → the choices spring out around it, 30 ms apart, from 9 o'clock down to 6 o'clock
(Habit, Task, and Clear when one is set); each choice is its icon and name, **no circles**, with the orb's soft glow
only while touched; tap one, or tap anywhere else to tuck them in. Or press and slide straight onto a choice (it
glows under the finger, a select haptic as it changes) and let go to choose. Choosing sets `folders.kind`.

### The tab rail

Four tabs, icons only (SF Symbols): **Urgency** (`flame`), **Spaces** (`square.grid.2x2`), **Schedule** (`clock`),
**Notes** (`note.text`). Rounded on their **left** edge, square on the right where they join the page; no line between
rail and page. Tapping a tab opens its part on the page; tapping the open tab again closes it (back to the
overview). The open tab **lights up over ≈ 1.15 s**: its icon brightens to its color (urgency color on the Urgency
tab, else `accentBright`) with a soft glow and grows 6%, its background becomes the page's, and it casts a soft
shadow; the other tabs dim slightly with a shadow along their right edge, as if the open page lies over them. The
Urgency tab shows a small dot in the urgency color. VoiceOver: each tab's label is "<name>: <current value>".
**Notes is open when a folder opens.** Each part's heading (≈ 15 pt, uppercase, faint) — no close buttons.

### The overview (no tab open)

Rows for Urgency, Spaces, Schedule and Notes with their current values (e.g. "Judge" in its color, "SoHarlem",
"Wednesdays · 7–11 pm", "4 notes"); tapping a row opens that tab. Below: **Delete folder** in red — **it needs a
double tap**: the first tap shows "Tap again to delete" for 3 s (light haptic); a second tap inside that time
deletes, closes the card and shows the usual toast with Undo. VoiceOver: one activation with a confirm.

### Urgency

Five chips, Judge first (Judge · now, Hudge · next up, Budge · this week, Mudge · soon, Nudge · whenever), each
outlined in its color, the chosen one filled. Tapping the chosen one again clears it. **Setting urgency sets both
`gravity` and `color` (one Undo)** — see "One urgency".

### Spaces

The folder's Spaces as chips (color dot + name) and "+ Space" (opens the existing folder-spaces sheet).

### Schedule

The schedule line(s) as now (times, for whom, travel), "+ Add a time" when there's none, then a **calendar**:
- a header with **the week ("Oct 18 – 24", or "Oct 26 – Nov 1") or the month ("October 2026")** between **‹ ›**
  buttons that move a week or a month;
- a **Week | Month** switch;
- a grid with day letters S M T W T F S: Week = one row; Month = six rows with neighbouring months' days faded;
- the days the folder occurs on (from its schedules: weekly days, once dates) **highlighted in the urgency color**
  with a dot; today outlined.
Display only in this version.

### Notes

- **"+ Add note"** box at the **top** (placeholder "Add note" everywhere), with a **☐ Subtask** toggle beside it.
  Return adds the note (dated now) and keeps the box ready; the new note appears right under the box.
- **Order:** **pinned** notes first under a "Pinned" heading (pin glyph); then the rest **newest first** under day
  headers ("Today", "Yesterday", "Tue 14 Oct", "Tue 14 Oct 2025" for another year). Undated notes (made before notes
  were dated) come after the dated ones, under no header.
- **Tap a note** to show its date and time under it ("Tue 14 Oct · 3:42 PM", plus " · edited"); tap again to hide
  it. One at a time. VoiceOver reads every note with its time; day headers are headings.
- **Hold a note** (≈ 0.5 s, haptic) for a small menu: **Make it a subtask** / **Make it a note**, **Pin to top** /
  **Unpin**, **Edit**, **Delete** (undoable), Cancel. (Edit opens the note's text for editing; saving a change marks
  it edited.)
- **Subtasks** are notes with a checkbox (`kind: 'check'`) that ticks in place.
- **Drag to reorder:** each note has a **≡** handle on its right; dragging moves it within its group (Pinned, or the
  rest), with the note lifting while it moves. The first drag switches the folder to **"Your order"**: the day
  headers step aside, a "Your order" heading shows with a **Newest first** button that switches back. New notes go
  to the top of your order.
- **No streaks, gaps, counts or reminders**, ever.
- Existing headings show as bold notes; new notes can't be headings.

## One urgency

Urgency (gravity 1–5) is the folder's only color: `color` is always `CHARACTER[name]` for its gravity, or null.
- Setting urgency writes `gravity` and `color` together (one Undo). Nothing else sets a folder's color; the color
  picker is gone from the folder.
- **Storage 7** (one-time): a folder with no urgency and a character color gets that urgency; every folder with an
  urgency gets its character color; a folder with no urgency and any other color loses the color.
- Home's "Color…" filter becomes **"Urgency…"** (Nudge … Judge), filtering by gravity. A saved color filter is read
  as the matching urgency, or dropped.
- Spaces keep their own colors.

## Data

**Storage 7** (phone):
- `blocks.created_at INTEGER`, `blocks.edited_at INTEGER`, `blocks.pinned INTEGER NOT NULL DEFAULT 0`;
- `folders.kind TEXT` (`'habit' | 'task' | null`), `folders.notes_custom INTEGER NOT NULL DEFAULT 0` (1 = "Your
  order": notes ordered by `position`);
- the one-urgency update above. Existing blocks keep `created_at` null. Only adds columns, so older exports import.

Store: `Block` gains `createdAt: number | null`, `editedAt: number | null`, `pinned: boolean`; `Folder` gains
`kind: 'habit' | 'task' | null`, `notesCustom: boolean`. New notes stamp `createdAt = now`; a text change sets
`editedAt = now` (coalesced typing = one edit). New store actions (each one Undo): add a note (text or subtask) at the
top; pin/unpin; make subtask/note; move a note within its group (switches the folder to custom order, writing
positions); back to newest first; set urgency (gravity + color); set kind.

**Sync** (shared Spaces): the new columns sync like the others — `blocks.created_at/edited_at/pinned`,
`folders.kind/notes_custom` (note pins and order are the folder's, shared; folder pins stay personal as now).
Supabase migration adds them (`bigint`, `bigint`, `integer not null default 0 check (pinned in (0,1))`,
`text check (kind in ('habit','task'))`, `integer not null default 0 check (notes_custom in (0,1))`); **applied to
project `budge-2` before any build or update that sends them** (founder approved, 2026-10-20). A row from an older
phone without them still applies (defaults).

**Budge 1 import:** `kind` → `folders.kind`; each `notes` paragraph → a note with `created_at` = the idea's
`createdAt`; each day-log entry → a note dated by its `createdAt`, else its date at noon local, body without the date
prefix; no "Log" heading. Storage 7 can't recover `kind` for folders already imported — re-importing into a fresh
install does, and the update log says so.

## Testing

- Pure logic, test-first: notes view (pinned, newest-first day groups, undated last, custom order, labels), time
  label, calendar model (week/month ranges, headers across months/years, which days the folder occurs on), overview
  values, urgency ↔ color, urgency filter parsing, folder-button geometry (the outline path for a size), Budge 1
  import dating/kind.
- Store: Storage 7 on each case; each new action and its Undo; editedAt once per coalesced edit; urgency writes
  gravity + color in one Undo.
- Sync: new columns round-trip; a row without them applies.
- The four project checks; an independent review (data + sync change); the founder checks it on the phone.

## Not in scope

Photos/voice in notes, markers, "On this day", reminders, tapping a calendar day to schedule, Settings redesign,
shared-Space features beyond syncing the new columns (that's the shared Spaces spec).
