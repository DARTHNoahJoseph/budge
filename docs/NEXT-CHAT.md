# Budge 2 — handoff for the next chat (as of 2026-10-24)

Start the new chat in `~/Documents/budge-2` with:

> Read docs/NEXT-CHAT.md, then docs/UPDATES.md and docs/HANDOFF.md, and continue.

This file is the bridge from the 2026-10-20 → 10-23 chat. `docs/HANDOFF.md` is the full product picture;
`docs/UPDATES.md` is the running change log with the "Waiting on you at the computer" list. Read all three.

---

## 1. How we work (read first)

- **Founder:** Noah. Steers mostly **from the phone** (Remote Control) during the day; gets to the Mac later.
- **Every change goes in `docs/UPDATES.md`** (newest first, with commits) and its "Waiting on you at the computer"
  list stays current — it must be a one-stop catch-up. `CLAUDE.md` now requires this.
- **Usage costs money.** Start every request with **one line of goal and a short numbered list of steps**, then do
  exactly those. Reuse existing research before commissioning new research. Scale process to risk: small UI fixes →
  build directly with a test and the checks; keep independent reviews for data, sync, security (CLAUDE.md). Always
  test for "resistance" (edge cases, ways the flow can fail) before shipping.
- **Fixes reach the phone over the air**: after checks pass, publish with
  `eas update --channel preview --platform ios --environment preview --message "<what changed>"`
  and log the update group id in UPDATES.md. Tell the founder to fully close and reopen the app twice.
- **Mockups first for UI**: the founder likes iterating on a tappable mockup (see §6) before building.
- `CLAUDE.md` rules still apply (checks, `react-native-worklets` stays 0.10.1, `npx expo install` for native
  modules, never touch `~/Documents/budge-app` except the recorded one-time read of its export format).
- **Worklet rule (crashed once):** any Reanimated / gesture-handler callback that runs on the UI thread must be a
  `'worklet'` and reach JS only through `runOnJS`.

## 2. Where the code is

- **`main` / `phase-8` on GitHub** (`570fdcb`): everything through 2026-10-23, merged and pushed — the import, the
  folder card, notes as messages, the note-adding fix, and another session's "Tell Budge is a conversation"
  (`c6264d4`, `a890185`). `feat/import-budge1` is done (merged).
- **Checked out now: branch `fan-idea`** (from `main`), head `e3ff5bd` — the 2026-10-24 orb fan change (`425b690`) +
  its log. **Not merged into `main`, not pushed.** The founder was asked "merge `fan-idea` into main and push?" —
  awaiting their answer (they may try it on the phone first). To do it: `git switch main && git merge --ff-only
  fan-idea && git push origin main phase-8` (fast-forward `phase-8` too: `git branch -f phase-8 main`), after
  `git fetch` — **another session pushes to `main` too** (it did on 2026-10-23), so fetch and merge first if it moved.
- Tests: **681 passing**; `tsc` clean; `expo export --platform ios` OK.
- **On the phone:** everything on `fan-idea` (latest update below).
- A separate worktree `~/Documents/budge-2-b2` holds branch `backlog-2` (older WIP, behind its origin). We didn't
  touch it this chat; leave it alone unless asked.
- `expo-doctor`: one known failure — Expo packages a few patch versions behind SDK 57 (pre-existing), and it also
  lists `@expo/ui`, which is **pinned exactly at 57.0.22 on purpose** (matches the native code in the installed build;
  do not bump without a new build).

## 3. The app on the founder's phone

- **Preview build with automatic updates** (EAS, profile `preview`, channel `preview`, runtime `0.1.0` =
  app version): https://expo.dev/accounts/darthdaddy/projects/budge-2/builds/7b5962e6-2473-449d-afe4-56772c9cb6fe
  The founder has it installed and is using it.
- **Latest published update:** group `e09998e6-a128-41d7-b237-c43eebd6969f` (commit `425b690`, the orb fan,
  2026-10-24). Before it: `59559a85-…` (Tell Budge chat, `670206a`), `93de0cc7-…` (note-adding fix, `513f8fb`),
  `b90b3ff1-…` (notes as messages), `1047c851-…` (swipe lettering), `21231f14-…` (folder card).
- Updates are published from whatever branch is checked out — a branch not yet on `main` can still be on the phone.
- **New builds** (only for new native modules or a version bump): `EXPO_NO_KEYCHAIN=1 eas build --profile preview
  --platform ios` — needs the founder at the Mac for Apple sign-in + 2FA (their Apple account was locked once by
  keychain retries; `EXPO_NO_KEYCHAIN=1` avoids that). iPhone UDID registered; certs, profiles (app, widget, share
  extension) and push key exist on EAS.
- **Development build** also exists (profile `development`); it needs `npm start` (port **8082**). Budge 1 runs in
  Expo Go from `~/Documents/budge-app` on port **8081** (`npx expo start --port 8081`) — only needed to export from
  Budge 1.
- **Supabase** project `budge-2` (ref `cjqqpokymxlrwvbjlllr`). Migrations applied this chat (founder pre-approved
  schema changes for shared Spaces): `notes_and_kind` (blocks.created_at/edited_at/pinned, folders.kind/notes_custom)
  and `schedule_block` (schedules.block_id). Files in `supabase/migrations/`. Apply future ones with the Supabase
  tools before publishing an update that sends the new columns.

## 4. What was built this chat (all on `feat/import-budge1`, all published)

1. **OrbFan crash fix** (`e481522`, on phase-8): the orb menu's close callback wasn't a worklet.
2. **Import from Budge 1** — Settings → Your data → Import from Budge 1 reads Budge 1's "Export my board" JSON and
   adds it alongside (never into shared Spaces), one Undo, no duplicates on re-import. Character color names →
   color **and** urgency; habit/task → `folders.kind`; notes and day-log entries → dated notes. Spec/plan
   `docs/superpowers/{specs,plans}/2026-10-20-import-from-budge-1.md`. Also a converted Budge 2 export of the founder's
   board was made for "Import a Budge 2 export". (CLAUDE.md records the one-time read of budge-app's export format.)
3. **Home: most urgent first** by default (Judge → Nudge, unset last; pins on top).
4. **Settings:** "Swipe down to close" note at the top (Done button removed). The Apple-style Settings redesign is
   **not started** (see §5).
5. **Storage 6** (Budge 1 folders get urgency from their color), **Storage 7** (dated, pinnable notes; folder kind;
   urgency is the folder's only color), **Storage 8** (`schedules.block_id` for scheduled subtasks).
6. **EAS Update** set up (`expo-updates`, channels per profile).
7. **The folder card** (spec `2026-10-20-folder-page-and-notes.md`, plan `2026-10-20-folder-card-and-notes.md`):
   - Opens as a card at 70% of the screen over where you came from; swipe down (from the top, or from the page when
     scrolled to the top) or tap outside to close; faint "SWIPE DOWN TO CLOSE" lettering just above it (placed in
     points — a percentage didn't land on device).
   - Large editable title; **habit/task button** top right that fans out like the orb (starts "not set").
   - **Tab rail** down the left (Urgency `flame`, Spaces `square.grid.2x2`, Schedule `clock`, Notes `note.text`),
     rounded on the left, light up over ~1.15 s, others shaded; Notes open by default; tap the lit tab for the
     **overview** (values, Save as template, **Delete folder = double tap within 3 s**, with Undo).
   - **Urgency** chips (Judge first; setting urgency sets color, one Undo). **Spaces** chips + "+ Space".
     **Schedule**: the times (for whom, remove, travel) + a **Week/Month calendar** with the week/month on top and
     ‹ › arrows; days marked in the urgency color.
   - No Close/Completed buttons — complete a folder by swiping right on Home.
   - **Home's folder button** is drawn like the folder icon (urgency-colored outline, sloped tab top-left, soft
     fill), habit/task icon when set, title + latest note line. Home's filter is "Urgency…".
8. **Notes as messages** (spec/plan `2026-10-23-notes-as-messages.md`): each note is a block with its date and time
   underneath; "+ Add note" with ✓ and ☐ Subtask on top; pinned first (hold and drag to reorder), the rest newest
   first; **tap or hold a note → options fan out like the orb** (Pin, Subtask/Note, Schedule, Edit, Delete) and
   **any tap outside closes it** (full-screen catcher + a timer backstop); **scheduled subtasks** (iOS's own picker
   via `@expo/ui`) appear on Today, the Calendar and the Schedule tab under their own text.
9. **Note-adding fix** (`513f8fb`): ✓ in the box and a bar above the keyboard; tapping away / closing / switching
   tabs adds what you typed (with Undo); blank and double adds refused; the new note scrolls into view and glows.
   Rules + tests: `src/logic/folder/addNote.ts`.
10. **Tell Budge is a conversation** (another session, merged 2026-10-23): a chat page — type or tap the mic in the
    message box; Budge answers with what it understood; Do it. Opens from the **mic** at the top right of Home.
11. **The orb's fan** (2026-10-24, branch `fan-idea`): **Home · Today · + Idea · Calendar · Settings**. + Idea (the
    middle) starts a new idea log (Capture); Spaces left the fan — Home's Space bar switches (tap), manages (hold) and
    adds (+) Spaces. Home's Tell Budge button went back from + to a **mic**, since + now means "new idea".
    Files: `src/logic/orb/menu.ts` (+ test), `src/orb/OrbFan.tsx`, `app/(tabs)/index.tsx`.

## 5. Open — what's next

**Waiting on the founder (ask, don't assume):**
0. **Merge `fan-idea` into `main` and push?** (asked 2026-10-24; see §2). Phone check of the fan: five entries with
   + in the middle; + opens a new idea; slide off the orb onto + and let go; the mic on Home opens Tell Budge.
1. **Phone check** of the folder card, notes and note-adding — the lists are in `docs/UPDATES.md` ("What to check on
   the phone" in the 2026-10-21 and 2026-10-23 entries). Gestures were never tried on a device by us: swipe-to-close,
   scrolling Notes without closing, dragging pinned notes, the habit/task fan, the note fan.
2. **Phone check of the Tell Budge chat** (published 2026-10-23; see `docs/PHONE-CHECK-P6.md`).
3. **Open questions:** (a) should Home keep showing each folder's latest note line? (the founder's "it left a small
   message on the folder" may refer to it — kept for now); (b) notifications for a subtask's time still use the
   folder's title — fine or change?
4. **"+ Add a time" from inside a folder** — a separate session designed it (Once / Every week, iOS pickers, adds
   beside existing times in the Schedule tab) and is **waiting for the founder's OK to build**: session
   `local_9e53fc4d-1688-40e2-912c-2086165cdc11` ("Add a time from inside a folder"). It shares this checkout;
   coordinate so two sessions don't edit `src/folder/SchedulePart.tsx` at once.
5. **Settings redesign, Apple-style** (grouped categories opening into pages). Not started. Last question asked:
   what matters most — finding things faster, room to grow, looking like iPhone Settings, or something else.
6. **Shared Spaces, next phase.** Research done: `docs/research/reports/Shared spaces in team workflows.md`.
   Proposed phase 1 (not yet spec'd; founder asked to research then implement "these dynamics"): an "Anyone" owner
   with one-tap "I'll take it" / "Give back"; two update lanes (direct for assigned/due, gathered digests 1–3×/day);
   private "new since you looked" markers (no badges); invite links + leave rules (assigned points return to Anyone,
   notes stay, 30-day rejoin); per-person quiet hours. Never build: per-person stats, read receipts, "last active",
   nag buttons, leaderboards, a ping per edit.
7. **Budge 1 → Budge 2 on the phone**: the founder brings their board in once (Import from Budge 1 with
   `budge-board-2026-10-20.json`, or Import a Budge 2 export). Folders imported before Storage 7 lack Habit/Task —
   set them with the new button or re-import into a fresh install.

**Known caveats:**
- If an update is rolled back, older JS sees a newer storage version and opens read-only (no data lost).
- Phones still on an old update in a shared Space don't know subtask times; have everyone in a Space update.
- Deferred minors (worth a cleanup pass): calendar day cells read raw ISO dates to VoiceOver; ‹ › title double
  live-region; white text on light urgency chips is ~2.6–2.9:1 contrast; dead code (SlashMenu, GravityPicker, old
  strings, `folds.v1` kv); note drafts left after a folder is discarded; undo labels say "line" not "note";
  `setTravel` writes travel onto subtask times (harmless); subtask date check is format-only; lifted pinned note's
  zIndex is group-local; `NoteRow.tsx` could split out its schedule picker.

## 6. Where things are

- **Specs:** `docs/superpowers/specs/` — `2026-10-09-budge-2-design.md`, `2026-10-14-shared-spaces.md`,
  `2026-10-20-import-from-budge-1.md`, `2026-10-20-folder-page-and-notes.md`, `2026-10-23-notes-as-messages.md`.
- **Plans:** `docs/superpowers/plans/` (same names).
- **Research:** `docs/research/2026-10-09-great-apps-catalogue.md` (the ten qualities, 325 strengths),
  `docs/research/reports/Captivating notes in personal apps.md`,
  `docs/research/reports/Shared spaces in team workflows.md` (+ notes in `docs/research/research_notes/`).
- **Mockup** (the reference for the folder card and notes): `docs/mockups/folder-card-tabs.html`, published at
  https://claude.ai/artifact/F4zLg3Veg9cd8MfJ2nznHB (private to the founder; republish the same file to update it).
- **Code map:** card + parts `src/folder/` (`Card.tsx`, `TabRail.tsx`, `KindFan.tsx`, `Overview.tsx`,
  `UrgencyPart.tsx`, `SpacesPart.tsx`, `SchedulePart.tsx`, `CalendarStrip.tsx`, `NotesPart.tsx`, `NoteRow.tsx`,
  `NoteFan.tsx`); route `app/folder/[id].tsx`; pure logic `src/logic/folder/` (`urgency`, `notesView`, `calendar`,
  `shape`, `addNote`, `overview`, `reorder`); Budge 1 import `src/logic/budge1/`; store + migrations `src/data/`;
  sync `src/logic/sync/`; Home card `src/board/FolderCard.tsx`; Today/Calendar adapter `src/logic/today/adapter.ts`.
- **Founder's Budge 1 files:** their export `budge-board-2026-10-20.json` (uploaded in the chat) and the converted
  `budge-2-from-budge-1-2026-10-20.json` (sent to them; regenerate from the export with the importer if needed).
