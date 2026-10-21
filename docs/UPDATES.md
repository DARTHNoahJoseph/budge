# Budge 2 — update log

Noah steers the work from the phone during the day; this file is the one-stop catch-up for the computer.
Newest first. Every change made while Noah is away gets an entry here, committed with the work.
`docs/HANDOFF.md` stays the full picture; this is what changed and what's waiting on you.

## Waiting on you at the computer

Do these in order; tick them off by deleting the line.

1. **Install the preview build with automatic updates** (built 2026-10-20), if you haven't:
   https://expo.dev/accounts/darthdaddy/projects/budge-2/builds/7b5962e6-2473-449d-afe4-56772c9cb6fe — open on the
   iPhone, Install. It replaces the earlier preview build. Open it twice: the first open downloads the latest update
   (published 2026-10-20), the second runs it.
2. **Bring your board in once** on that build: Settings → Your data → Import from Budge 1 → your
   `budge-board-2026-10-20.json` (or Import a Budge 2 export → the converted `budge-2-from-budge-1-2026-10-20.json`).
3. **Decide on the branch.** All of today's work is on `feat/import-budge1` (not pushed, not merged). `phase-8` has the
   OrbFan fix (`e481522`) and is one commit ahead of `origin/phase-8` (not pushed). Say "merge and push" when ready.
From then on, a JavaScript-only fix reaches your phone with
`eas update --channel preview --message "<what changed>"` — no reinstall (Claude publishes these as fixes land).

Dev servers (only needed for the development build / Expo Go): Budge 2 `npm start` (port 8082); Budge 1
`npx expo start --port 8081` in `~/Documents/budge-app`.

## 2026-10-21

- **Home: cards are folder buttons; the filter is "Urgency…".** Each card is drawn as a folder (tab on the top left) in
  its urgency color, washed 12% behind the title; no urgency draws in the quiet gray. A habit or task shows its
  symbol; the line under the title is the newest note's first line, else the time, else "No notes yet". The menu's
  "Color…" is now "Urgency…" with Nudge … Judge; an old saved color that isn't one of the five means no filter.
- **The folder card's Notes, in full.** "Add note" on top with a ☐ Subtask switch (Return adds it and keeps the box
  ready; what you're typing survives closing the app). Pinned notes first under a pin heading, then the rest newest
  first under day headers. Tap a note to see when it was written (tap again to hide); hold it for a small menu — Make
  it a subtask / a note, Pin to top / Unpin, Edit, Delete (Undo brings it back), Cancel. Subtasks tick in place. Drag
  the ≡ on a note's right to move it within its group; the first move switches to "Your order", with a Newest first
  button to switch back. Old headings show as bold notes. VoiceOver reads each note's time, and Move up / Move down
  on the ≡ reorder without dragging. Not on your phone yet.
- **The folder card's Schedule has a calendar.** Under the times, ‹ title › moves a week or a month, with a Week | Month
  switch. Days the folder occurs on are filled in its urgency color with a dot; today is outlined. Display only.
- **The folder card (part 2 — the card itself).** Opening a folder (from Home, Today, Calendar, Search, Capture, Tell,
  or on launch) now shows it as a card over the screen it came from: the screen dims and the card rises to 70% of the
  screen; faint "SWIPE DOWN TO CLOSE" lettering floats above it. Swipe it down (from its top, or from the page when the
  page is scrolled to the top) or tap outside it to close; no Close or Mark done buttons (done stays swipe-right and the
  menu on Home). The title is large and editable in place; the habit/task button at the top right fans out Habit, Task
  (and Clear) like the orb. Tabs down the left — Urgency, Spaces, Schedule, Notes — light up over about a second; Notes
  is open to start; tap the open tab to close it and see the overview (each part's value, and Delete folder, which
  needs a second tap within 3 s; Undo brings it back). Urgency: five chips, Judge first. Spaces: the folder's Spaces
  and "+ Space". Schedule and Notes are simple for now (the calendar and the full Notes come next). The folder's icon
  picker is gone (the habit/task icon replaces it). Tapping a folder on Home no longer zooms into a page. Not on your
  phone yet.

## 2026-10-20

- **Sync carries the new columns.** Note dates and pins, and a folder's kind and own-order flag, now travel in shared
  Spaces (a row from an older phone still applies, with defaults). The Supabase migration
  `20261020000003_notes_and_kind.sql` is written but not yet applied to project `budge-2` — apply it before any build
  that sends these.
- **Storage 7 (folder card, part 1 — the data).** Notes are dated (made / edited; notes from before stay undated) and
  can be pinned; a folder can be a habit or a task and can keep its notes in your own order. Urgency is now a folder's
  only color: on update, a folder with a character color and no urgency gets that urgency, every urgency gets its
  color, and other colors go (older exports get the same when imported). The folder page loses its color dots (the
  Urgency picker sets the color); the new card comes in later steps. Not on your phone yet.

- **Update published to your phone** (EAS Update, channel `preview`, update group
  `f0d8ce19-ce83-4a24-9d74-f6adebecbedc`, from commit `920a408`). Brings the installed preview build up to date:
  Settings without the Done button, Home most urgent first, the Budge 1 urgency repair, Import from Budge 1 with
  urgency. The folder page redesign is **not** in it yet — it's still the mockup, waiting on your OK of the spec.

- **Mockup: the folder card with side tabs** — `docs/mockups/folder-card-tabs.html`, published at
  https://claude.ai/artifact/F4zLg3Veg9cd8MfJ2nznHB. Tapping a folder rolls up a card (~70% of the screen) with binder
  tabs down the left edge: Urgency, Spaces, Habit · Task, Schedule, Notes; the tabs are icons that light up over
  about a second when tapped; faint "SWIPE DOWN TO CLOSE" lettering floats above the card (no pill), and swiping the
  card down closes it. No ✕ in the parts (tap the lit tab again to close it); part names slightly larger; Notes has
  an "Add a note" box on top and lists notes newest first; tabs round on their left edge and join the page on the right, like folder tabs; no line between tabs and page, and an open tab casts a slight shadow over the others for depth; no "Completed" at the top; the folder title is large and sits above the tabs; no Close button (swipe down, or tap outside the card); the Schedule tab has a Week and Month calendar with the week
  or month on top and arrows to move through it, the folder's days marked in its urgency color; hold a note to get "Make it a subtask?" (and back again); the notes box always says "Add note"; hold a note to pin it to the top (or make it a subtask); drag ≡ to reorder
  (switches to "Your order", with "Newest first" to go back); Habit or task is now a button at the card's top right
  (two circling arrows = habit, a check = task). Tapping it fans the choices out like the orb (30 ms apart, no bounce);
  every folder starts at "not set". The folder button: Claude's artifact-chip tile widened to hold the folder's info — a soft shade of the urgency color
  drawn with the folder icon's own look: a rounded outline in the full urgency color with a tab on the top left (its
  right side sloping down), a soft shade inside; no folder icon; title and latest note inside, plus the habit/task icon
  once set; the tabs stay neutral. The habit/task fan behaves like the orb's: icon and name, no
  circles, a soft glow under the finger; tap to open, or press and slide onto a choice and let go.
  For your OK before the spec is updated.

- **Research: shared Spaces in team workflows** — `docs/research/reports/Shared spaces in team workflows.md`. How
  shared Spaces can keep families, teams and companies on top of work together; 12 ranked things to build (owner
  "Anyone" + "I'll take it", two update lanes, private "new since you looked", invite/leave rules, quiet hours…) and a
  never-build list (per-person stats, read receipts, "last active", nag buttons). Next: a spec for you to approve.
- **Spec updated** (`ecbe5a5`): "Completed" instead of "Mark done"; a Delete folder button at the bottom that needs a
  double tap; Supabase change approved (founder) — it'll be applied as part of the build.

- **Spec written, waiting on your approval: the folder page, Notes, and one urgency** —
  `docs/superpowers/specs/2026-10-20-folder-page-and-notes.md`. Page order: top row, urgency, Spaces, habit/task,
  title, schedule, Notes, icon. Dated notes (tap to show the time, tap to hide), checklist steps inside Notes, urgency
  = the folder's only color. Nothing built yet. It also needs a small Supabase change (new columns) applied before it
  ships.

- **Research: captivating notes** — `docs/research/reports/Captivating notes in personal apps.md` (notes behind it in
  `docs/research/research_notes/`). How the best apps make leaving notes inviting, why it works, and 11 ranked
  recommendations for Budge 2's Notes. Feeds the folder page redesign (in design — nothing built yet).

All on `feat/import-budge1` unless noted. Tests: 599 passing; `tsc` clean; `expo export --platform ios` OK;
`expo-doctor`'s one failure (9 Expo packages a few patch versions behind SDK 57) predates this work.

- **Settings: Done button removed** (founder). The sheet keeps the grab bar and "Swipe down to close" at the top.
- **Updates over the air** (`d4951df`). `expo-updates` + EAS Update; each build profile has its own channel
  (`development` / `preview` / `production`), `runtimeVersion` follows the app version. Needs one new build (step 1).
- **Storage 6: Budge 1 folders get their urgency** (`732d3ec`). A one-time database upgrade: folders imported from
  Budge 1 (`b1:…`) with no urgency and one of the five character colors get Nudge 1 … Judge 5. Urgency you set, and
  folders made in Budge 2, are untouched.
- **Home: most urgent first by default** (`eba7296`). Judge → Nudge, no urgency last, ties by last touched; pins keep
  their order. Most recent / Newest made / A–Z still in Home's menu.
- **Import from Budge 1 sets urgency and color from the character name** (`01be0ed`, `eeae8d1`). Budge 1 stored
  colors as names (`hudge`), which Budge 2 couldn't show.
- **Settings: "Swipe down to close"** (`5b83148`).
- **Import from Budge 1** (spec `docs/superpowers/specs/2026-10-20-import-from-budge-1.md`, plan
  `docs/superpowers/plans/2026-10-20-import-from-budge-1.md`). Settings → Your data → Import from Budge 1 reads Budge 1's
  "Export my board" file and adds it alongside (never into shared Spaces), one Undo, no duplicates on re-import.
  Independent review done; phone checklist `docs/PHONE-CHECK-BUDGE1.md`. CLAUDE.md records the one-time read-only
  exception for Budge 1's export format.
- **OrbFan crash fixed** on `phase-8` (`e481522`): closing the orb menu called a JS function on the UI thread.
- **EAS**: `eas-cli` 25.2.0; development build installed on your iPhone (device registered, certificates and push key
  made).
