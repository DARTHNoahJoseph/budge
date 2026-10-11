# Budge 2 — handoff

Last updated: 2026-10-11. Start a new session with: **"Read docs/HANDOFF.md and continue."**

Budge 2 is Budge rebuilt to the quality of the best apps there are (Apple's own, X, Facebook,
Instagram, Things 3, Linear, Superhuman, Airbnb, Headspace, Duolingo, Spotify, Notion). Same
product and rules as Budge; a separate app. Founder: Noah.

## Right now — read this first (2026-10-11)

**Phases 1–5, polish 1, done-folder history and the new introduction are all on `main`** (`80ca8b0`, pushed),
phone-served and working on the founder's iPhone in Expo Go. 337 tests on main.

**In progress: branch `backlog-2`** in the worktree `~/Documents/budge-2-b2` (its own `node_modules`). The founder
said "Go" on four backlog items; two and a half are built, committed as WIP, **not yet on the phone**:

| Item | State |
|---|---|
| Resize a point in Day view (drag its bottom edge; snaps 15 min; tick per step; updates the folder's schedule in place with Undo "Now 7–8:30am") | **Built** — `store.updateSchedule` (same id, tested), `resizedDuration` (tested), `src/calendar/DayView.tsx` edge handle, handler in `app/(tabs)/calendar.tsx` |
| "N new updates" pill on Today (X's "new posts"; tap → scroll to top, mark seen) | **Built** — `newSince` (tested), kv `updates.seen`, pill in `app/(tabs)/today.tsx` |
| Optional Face ID lock (on launch, and after > 1 min away) | **Logic only** — `src/logic/app/lock.ts` `shouldLock` (tested); `expo-local-authentication` installed. **To do:** a `LockGate` in `app/_layout.tsx` (AppState: background → remember time; active/launch → `shouldLock` → overlay with the orb + "Unlock" → `LocalAuthentication.authenticateAsync`), and Settings → "Lock with Face ID" (check `hasHardwareAsync`/`isEnrolledAsync`, authenticate once to turn on; kv `lock.v1`). |
| Drag pinned folders on Home to reorder | **Not started.** Plan: in Select mode, pinned cards show a ≡ handle; same pattern as folder lines (`dropTarget` in `src/logic/folder/reorder.ts` + `store.movePin(id, before)`); cards' heights via `onLayout`; read current order at call time (memoized rows). |

**To finish `backlog-2`:** build the two to-dos above → `npm test`, `npx tsc --noEmit`, `npx expo-doctor`,
`npx expo export --platform ios` → independent review (it touches schedules = data) → fix → in `~/Documents/budge-2`:
`git worktree remove --force ../budge-2-b2`, `git merge --ff-only backlog-2`, `npm ci` (new module), restart the dev
server → add rows to a phone checklist → bump `APP_VERSION` in `src/settings/whatsNew.ts` with a line per item.

**Dev server:** Terminal tab "Budge 2 dev server (tunnel)" in `~/Documents/budge-2` (on `main`):
`npx expo start --tunnel --port 8082` → **`exp://ismysdu-darthdaddy-8082.exp.direct`**. `.expo/settings.json` must keep
`"urlRandomness": "ismysdu"` or the address changes and the founder's phone can't find it. After a restart, check
from outside: `curl -s -H "expo-platform: ios" https://ismysdu-darthdaddy-8082.exp.direct/` returns the manifest.
Expo project: **@darthdaddy/budge-2** (founder opens it from Expo Go → Development servers).

**Waiting on the founder:** phone checks (`docs/PHONE-CHECK-P2…P5.md`, `docs/PHONE-CHECK-INTRO.md`) — he's said
"looks good / move forward" throughout; nothing outstanding reported.

**How we've worked (keep doing it):** founder says "go / move forward" → plan briefly → build test-first →
all four checks → fresh independent review (opus subagent) for anything touching data → fix (Important always;
Minors to a "deferred" list in the ledger) → merge to `main` → make sure the phone gets it (bundle via the tunnel) →
plain-words summary. Ledgers: `.superpowers/sdd/*` (git-ignored, in the main checkout).

**Backlog after `backlog-2`:** `docs/AUDIT-P5.md` — 19 Partial / 15 Gap rows. Most agreed-on next: drag folders on
Home (beyond pins), symbol effects, menus that show their gesture, Home by time of day, Space color tinting its page,
Face ID (above). Also the review "deferred minors" in the ledgers. Later: Supabase for Budge 2 (its own project — ask
first: cost), Sign in with Apple, a development build (widgets, Live Activities, share extension), TestFlight (needs the
Apple Developer account), the founder's character art, the three-month reflection (needs folder history).

## Where things are

| What | Where |
|---|---|
| Code | `~/Documents/budge-2` → GitHub `DARTHNoahJoseph/budge-2` (private) |
| Design | `docs/superpowers/specs/2026-10-09-budge-2-design.md` |
| Research (12 apps, 325 strengths) | `docs/research/2026-10-09-great-apps-catalogue.md` — the P5 audit walks every row |
| Plans | `docs/superpowers/plans/` |
| Logic copied from Budge | `src/logic/PORTED.md` (from budge-app `3a6520b`; owned by Budge 2 now) |
| Dev server | Terminal tab "Budge 2 dev server (tunnel)": `npx expo start --tunnel --port 8082 --clear` → `exp://ismysdu-darthdaddy-8082.exp.direct` |

Kept apart from Budge: name "Budge 2", bundle id `com.darthnoahjoseph.budge2`, scheme `budge2`,
database `budge2.db`, port 8082, no backend. Nothing is shared at runtime or in code.

## What's built (Phase 1)

- **Expo SDK 57**, React Native 0.86.3, Reanimated 4.5.1 + worklets **0.10.1**, expo-router native tabs.
- **Design tokens** (`src/design/`): palettes for light, dark and true black, tested against WCAG
  (body text AAA, secondary AA, accent ≥ 3:1, text on accent AA); iOS type scale in Rubik/Fraunces;
  4-pt spacing; two springs (`snappy` never overshoots, `calm` soft) + crossfade for Reduce Motion;
  a five-name haptic vocabulary.
- **Data** (`src/data/`): SQLite (`budge2.db`, WAL) through one synchronous `Sql` interface;
  versioned migrations (all spec tables); a store that shows every change at once, writes it in
  one transaction with its undo entry, and rolls the screen back if the write fails (one quiet
  toast). Undo (50 deep) and drafts survive force-quit. An older database is snapshotted with
  `VACUUM INTO` before migrating.
- **UI primitives** (`src/ui/`): Text (Dynamic Type, never capped), Pressable (press-in on every
  touchable, optional haptic, ≥ 44 pt), Screen (orb lane + large title), Empty, Toast, ThemeProvider.
- **The orb** (`src/orb/`, adapted from Budge): launch screen (big, then glides), tap = menu (glass
  panel), hold and let go = capture, hold and move = drag (spot saved). The touch is a tested tracker
  (`src/logic/orb/gesture.ts`): a cancelled swipe never drags; jitter is measured from the hold. VoiceOver actions.
- **Screens**: Home (thoughts land as rows), Today and Calendar (empty states), Capture (stub:
  saves on every keystroke), Settings (look: system / light / dark / true black).
- **Tests**: 162 (`npm test`) — Budge's 112 ported unchanged + tokens, schema, store, orb rules.

## What's built (Phase 2)

- **Store v2** (`src/data/store.ts`): generic rows; one action = one undo entry (snapshots of every row it
  touched); typing coalesces within 2 s; a toast's Undo only undoes the action it announced
  (`undoMark`/`undo(mark)`); deleting a folder takes and restores its lines, schedule and Spaces; deleting a
  Space never deletes folders; blank folders are discarded with no undo trace. Migration 2 (pin order,
  schedule minutes). A failed migration (or no backup) opens **read-only** with a plain message; backups
  pruned to 3.
- **Capture** understands dates, times, ranges, repeats and `@Space` as you type (`src/logic/capture/parse.ts`,
  17 tests), shows what it understood as chips, and offers Spaces after `@`.
- **Home**: Spaces bar (All · each Space · +), Pinned then everything else by last touched, cards with color
  edge / first line / schedule / spaces; tap zooms into the folder; hold → native preview + menu (Pin, Move,
  Spaces…, Delete); Select for bulk Pin / Spaces / Delete (one undo); pull down → search (commands, Spaces,
  folders, text inside folders).
- **Folder**: title, lines (text / heading / checklist, `/` menu, `# ` and `[] ` shortcuts, Return / Backspace),
  Spaces, color, gravity (Nudge…Judge, never a score), schedule with Remove.
- **Spaces sheet**; **reopens where you left off** (tab, open folder, Home scroll).
- **The orb replaces the tab bar (founder, 2026-10-10)**: the native tab bar is hidden; the orb's home is
  bottom centre (`src/logic/orb/dock.ts`); tap → a glass bar slides out around it (Home · Today · orb ·
  Calendar · Settings, `src/orb/OrbBar.tsx`); drag still moves it anywhere; Settings → "Put the orb back at the
  bottom". Titles start at the top again; screens leave room at the bottom for the orb; toasts and the select
  bar sit above it.
- Tests: 249.

## What's built (Phase 3)

- **Check-ins are stored occurrences** (migration 3): Done / Not today / Tomorrow / Later this week, and a missed
  point's recovery (Budge's `applyRecovery` — history is never rewritten; a move adds a block). One undo each;
  deleting a folder takes its check-ins and Undo brings them back. Travel minutes per folder (user-stated).
- **Adapter** (`src/logic/today/adapter.ts`): folders/schedules/check-ins → Budge's Goal / Schedule /
  ScheduleBlock, so the ported engines run unchanged. Profile defaults (kv `profile.v1`, set in Phase 4).
- **Today**: summary (facts + the shape of the day), Updates as sheets, Morning / Afternoon / Evening / Anytime,
  the check-in fan (tap; hold-and-slide; double-tap = Done), Why for leave-by times, Next up pill, "That's the
  day." with tomorrow's peek.
- **Calendar**: Day (hour planner, now line, overlaps side by side, hold-and-drag to start something → capture
  prefilled), Week (scrub the day letters), Month (dots, tap → Day); pinch between, swipe through.
- Tests: 279.

## What's built (Phase 4)

- **Touches** (`src/logic/touches/plan.ts`): a morning brief (Budge's own words) on days with something on, and a
  heads-up 30 min before a leave-by; never on an empty day, for a checked-in point, in the past or at night; ≤ 60.
  Reconciled with iOS on launch / foreground / 2 s after changes (`src/touches/`), only `b2:` notifications.
  Asked once, in context, on Today after the first timed folder.
- **Settings**: look; typeface + text size (ported prefs, applied in `Text`); orb size with live preview; touches;
  your day; What Budge knows; Export / Import (all or nothing, Budge 2 files only, automatic backup first) /
  Delete everything (two steps, the only thing without Undo); What's new. Searchable.
- **First run**: hello → first folder (or an example) → your day; people who already have folders skip it.
  "What's new" once per version.
- The three-month reflection is deferred until folder history is stored (no faking it).
- Tests: 307.

## Decisions to keep

- Everything in Budge's rules (README): Budge computes, the model talks; nothing scores the user;
  no wasted touches; no doubt, no "push through"; light delivery, heavy substance; no shadiness.
- No spinners; nothing waits on a network; every destructive action undoable.
- Haptics only `select / light / medium / success / warning`; motion only `snappy / calm`.
- Copy lives in `src/strings.ts`.

## Phase 5 (quality audit)

- `docs/AUDIT-P5.md`: all 262 catalogue rows tagged P1–P5 checked against the code — 203 built, 10 built in
  this phase, 20 partial (gap named), 19 not built yet, 8 n/a, 2 deferred. The partials and gaps are the backlog.
- Built here (where several great apps agree): mark a folder done + Completed on Home; swipe a point on Today
  (right = Done, left = Not today); recent searches; shake to undo (iOS-style prompt); export as Markdown.
- Cold start measured on the founder's phone in development: 214–302 ms.
- Tests: 324.

## Also built after Phase 5 (all on main)

- **The orb's fan** (founder): Home · Spaces · Today · Calendar · Settings, 9 to 3 o'clock; plain icons, a soft
  orb-style glow only while touched; tap a page or slide off the orb onto one; Spaces opens a ring of Spaces.
  (`src/orb/OrbFan.tsx`, `src/logic/orb/{fanMenu,gesture}.ts`.) The tab bar is hidden; the orb rests bottom centre.
- **Polish 1:** drag lines in a folder (handle ≡), a line toolbar above the keyboard, folder icons, large titles that
  shrink to a compact title on scroll.
- **Done folders keep their past days on the calendar** (dimmed) — founder's choice.
- **The introduction (v2), learn by doing:** hello → first idea → its Space → meet the orb (tap, slide to Today) →
  a practice check-in → your day (+ touches if the idea had a time). Settings → Show the introduction again.
  "What's new" is 0.5.0.

## Founder direction to keep (2026-10-10)

- **The orb's fan**: icons and names only, no circles; a soft orb-style glow behind an icon only while it's being
  touched; tap *or* slide off the orb onto a page; a tight icon-to-name gap.
- **Opening slides → an introduction to Budge**: the founder likes them and wants them to grow into a real
  introduction — how ideas (folders) work, how Spaces work, and more. Its own piece of work (spec first).

## Next, in order

1. Founder's phone check of Phase 1 → fixes → merge `phase-1` to `main`.
2. Phase 2 plan: Home board, folders (blocks), real capture (natural-language dates, @space), Spaces,
   search + commands, pins, reorder, undo toasts, state restoration.
3. Phases 3–5 per the spec.
