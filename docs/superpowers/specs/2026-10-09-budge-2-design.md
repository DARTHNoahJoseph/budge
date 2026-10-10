# Budge 2 — design

Date: 2026-10-09 · Status: **draft for the founder's review** · Research:
`docs/research/2026-10-09-great-apps-catalogue.md` (12 apps, 325 strengths)

## 1. What Budge 2 is

The same product as Budge — **operations management for people's lifestyles**: park a thought,
shape it, see it through — rebuilt to the quality of the best apps there are (Apple's own apps, X,
Facebook, Instagram, Things 3, Linear, Superhuman, Airbnb, Headspace, Duolingo, Spotify, Notion).

"On par with Twitter and Facebook" means their **quality**, not their model: Budge 2 has no feed,
no followers, no counts. Everything that defines Budge carries over unchanged:

- **Budge computes; the model talks.** No model calls in Budge 2 yet.
- **Nothing scores the user.** No counters, streaks, badges, progress pies, red states.
- **No wasted touches.** A null brief is never sent; silence is a valid output.
- **No copy implies doubt; nobody "pushes through" anything.**
- **Light in delivery, heavy in substance.**
- **No shadiness:** nothing leaves the phone in Budge 2 v1, and the app says so.

### Kept apart from Budge

| | Budge | Budge 2 |
|---|---|---|
| Folder | `~/Documents/budge-app` | `~/Documents/budge-2` |
| Repo | `DARTHNoahJoseph/budge-app` | its own (`budge-2`, private) |
| App name / slug / scheme | Budge / budge / budge | **Budge 2** / `budge-2` / `budge2` |
| Bundle id | `com.darthnoahjoseph.budge` | `com.darthnoahjoseph.budge2` |
| Storage | AsyncStorage keys `budge.*` | its own SQLite file `budge2.db` |
| Backend | Supabase budge-dev / budge-prod | **none in v1**; never Budge's projects |
| Dev server | port 8081, `hnefjby-…` tunnel | port **8082**, its own tunnel |

Nothing is shared at runtime or in code. Logic is **copied** from Budge once (§4.4), with its
tests, and from then on the two copies evolve separately.

## 2. The quality bar

The research distils to ten qualities. Each one has a test Budge 2 must pass; the P5 audit checks
every catalogue row against them.

| Q | Quality | Budge 2 acceptance |
|---|---|---|
| Q1 | Instant | Any touch shows its result in < 100 ms (target 50). Cold start to real content < 1 s on the founder's iPhone. No spinner anywhere; anything that could take > 100 ms shows its shape. |
| Q2 | Touch is physical | All movement is springs and can be interrupted mid-flight. Every touchable has a pressed state. Haptics come from one vocabulary of five. |
| Q3 | Content first | One primary action per screen. Color only means something (a folder's color, a space's color, Budge teal = act). Three tabs. |
| Q4 | Never lose anything | Every edit saves as it happens. Every destructive action has undo. Drafts survive force-quit. Each screen reopens where you left it. |
| Q5 | One way of doing things | Tap = open, hold = options (with preview), drag after hold = move, swipe on a row = its two commonest actions, swipe down = dismiss. Same everywhere. |
| Q6 | Capture from anywhere | Hold the orb and let go (any screen) → capture sheet with the keyboard up in < 150 ms. Natural-language dates; "@Space" files it. |
| Q7 | Value before asking | No account. Onboarding ≤ 3 screens, and you make your first folder inside it. Permissions asked only when the reason is on screen. |
| Q8 | Calm and respectful | Notifications only at the anchor model's moments. No badges with numbers. Today has an end ("That's the day."). Silent by default. |
| Q9 | Personal and transparent | Every computed suggestion has "Why this?". "What Budge knows" shows everything stored. Export and Delete everything. |
| Q10 | Works for everyone | Dynamic Type to the largest accessibility size without clipping; VoiceOver labels and actions on everything; Reduce Motion; light/dark (+ true black); 44 pt targets. |

**Rejected on purpose** (30 rows in the catalogue): streaks, XP, leagues, hearts, progress pies and
rings, public counts, red badges, infinite feeds, autoplay, engagement-ranked ordering, guilt or
re-engagement notifications, upsell interruptions, read tracking, A/B analytics, unlimited nesting.

## 3. The app

### 3.1 Navigation

Three tabs (native tabs, Liquid Glass on iOS 26, solid below): **Home**, **Today**, **Calendar**.
Settings opens from the orb's menu. The orb floats over everything, as in Budge.

| Screen | What it is | Key behaviours |
|---|---|---|
| **Home** | The board: pinned folders, then folders by last touched; Space chips across the top | Pull down → search; long-press Home tab → switch Space; hold a card → preview + options; drag → reorder |
| **Folder** | Zooms open from its card. One scroll: title, color, Space(s), gravity, blocks | Blocks: text, heading, checklist, schedule. "/" inserts a block. Markdown shortcuts. Swipe down closes. Blank folder is discarded on close (as Budge) |
| **Capture** | Sheet from the orb (hold) or the + on Home | Keyboard up at once; parses "tomorrow 5pm", "every Mon", "@Gym" as you type and previews it; draft kept per keystroke |
| **Today** | The day as one chained agenda: Morning / Afternoon / Evening, Updates, then "That's the day." | Check-in fan (Done / Not today / Tomorrow) with magnify + haptic ticks; double-tap = Done with undo; "Next up" pill; "Why this?" on computed lines |
| **Calendar** | Day · Week · Month | Pinch between them; scrub with haptics; drag in Day to create/resize a block |
| **Search** | Over Home | Instant local search of folders and blocks; also commands ("New space", "Go to Gym", "Settings") |
| **Settings** | Customize (typeface, text size, orb size/side, true black), Touches (per anchor), What Budge knows, Export / Import / Delete everything, What's new | Searchable; live previews; haptic detents on sliders |
| **Onboarding** | ≤ 3 screens | Says plainly what Budge does and doesn't do; you make your first folder; optional sample folder; notifications asked only when you schedule something |

### 3.2 Look and feel

- **Type:** Rubik for UI (Budge's B face), Fraunces for big titles, scaled by Dynamic Type; the
  ported typeface/size preferences apply on top.
- **Color:** wordmark palette is canonical (Nudge amber, Mudge green, Budge teal, Hudge cyan, Judge
  red; violet reserved). Tokens for light, dark and true black. Teal = the action color.
- **Space:** 4-pt base, 8-pt rhythm; 20-pt page margins; radii 10/14/22.
- **Motion:** two springs — `snappy` (tools: ~200 ms feel, no overshoot) and `calm` (the orb,
  arrivals: slower, soft). Reduce Motion → crossfades.
- **Haptics:** `select` (scrub ticks, fan items), `light` (pressed/lift), `medium` (drop/commit),
  `success` (Done), `warning` (destructive confirm). Nothing else.
- **Icons:** SF Symbols via `expo-symbols`, weight matched to adjacent text.
- **The orb:** carried over (geometry ported); breathes, is the loading screen. **Tap** = menu.
  **Hold 300 ms and let go without moving** = capture. **Hold 300 ms and move** = drag the orb to a
  new spot (as Budge). The two are told apart by movement after the hold, never by timing alone.

## 4. Architecture

### 4.1 Stack (pinned to what runs today in Budge on this Mac)

Expo SDK 57 · React Native 0.86.3 · React 19.2.3 · TypeScript ~6.0.3 · expo-router ~57.0.25
(native stack + native tabs) · react-native-reanimated 4.5.1 + react-native-worklets **0.10.1** ·
react-native-gesture-handler · react-native-screens ~4.26 · react-native-svg 15.15.4 ·
expo-sqlite · expo-haptics · expo-symbols · expo-glass-effect · expo-notifications ·
expo-font + Rubik/Fraunces · expo-file-system/sharing/document-picker (export/import) · expo-sensors (shake to undo, Phase 5) · @react-native-community/slider.
Every native module must be in Expo Go for SDK 57 — no development build until the Apple
Developer account is approved.

### 4.2 Folders

```
app/                 routes only (thin): (tabs)/home, today, calendar; folder/[id]; capture; settings/*; onboarding/*
src/ui/              the component library: Text, Button, Card, Sheet, Chip, Row, Pressable, Toast, Empty…
src/design/          tokens (color, type, space, radius), motion springs, haptics
src/data/            db.ts (open + migrate), schema.ts, repos/ (folders, blocks, spaces, schedules, checkins, drafts, settings), undo.ts, store.ts (reactive)
src/logic/           pure, Node-tested: ported Budge logic + new parsers (dates, @space), search, ordering
src/orb/             the orb (ported geometry + prefs, native view)
docs/                spec, plans, research, HANDOFF.md
```

Rule: `src/logic/` imports nothing from React, Expo or `src/data/`; everything there runs in Node
tests. Screens never write SQL; they call repos through the store.

### 4.3 Data

One SQLite database (`budge2.db`), versioned migrations, WAL on.

| Table | Holds |
|---|---|
| `spaces` | id, name, color, position |
| `folders` | id, title, color, symbol, gravity (1–5 bands), pinned, created/touched/completed_at, deleted_at |
| `folder_spaces` | folder ↔ space (many-to-many, as in Budge) |
| `blocks` | id, folder_id, kind (text/heading/check/schedule), body, checked, position |
| `schedules` | id, folder_id, recur (once/daily/weekly), days, date, start, end, travel_minutes, travel_source |
| `checkins` | id, schedule_id, date, choice (done/not_today/tomorrow/later_week), at |
| `drafts` | key (e.g. `capture`, `folder:<id>`), body, updated_at |
| `kv` | settings and UI state (typeface, text size, orb spot, last screen, scroll positions) |
| `undo` | the last 50 inverse operations (survives restarts) |

- **Writes are local and synchronous to the screen**: a repo call updates the in-memory store
  (screens re-render at once) and writes SQL in the same call through expo-sqlite's synchronous
  API, inside one transaction with its undo entry — serialized by construction. A failed write
  rolls the store back and shows a plain message — the only error users can meet in v1.
- **Undo**: every repo mutation returns its inverse; `undo()` applies the last one. Delete is a
  soft delete (`deleted_at`) until undo can no longer reach it.
- **Migrations**: before running any migration on an existing database, Budge 2 writes a backup
  copy of the file; a failed migration restores it and opens read-only with a message.
- **The brief engine** (ported) is fed by an adapter that turns folders + schedules into the
  `Goal` / `Schedule` / `ScheduleBlock` types it already understands — the same role
  `idealog/map.ts` plays in Budge, without the WebView.
- **Import** reads Budge 2's own export (JSON). Importing a Budge (v1) board export is Later.

### 4.4 Ported from Budge (copied with their tests, then owned by Budge 2)

`types/index.ts`; `services/{time,schedules,goals,brief,serial}.ts`; `updates/{types,fromSchedule}.ts`;
`today/{week,payload,summary,fan}.ts`; `orb/{geometry,prefs}.ts`; `theme/textPrefs.ts` (Budge's
`theme/tokens.ts` values seed `src/design/palette.ts`; `orb/menu.ts` is rewritten for Budge 2's tabs).
Not ported: everything under `idealog/` (WebView board), `storage/`, `backend/`, `feedback/`.

### 4.5 Notifications (P4)

The anchor model exactly as Budge: morning brief, decision-point touch, pre-departure nudge;
computed by the ported brief engine; scheduled locally. Asked for only when the first schedule
exists. Denial is handled once, plainly. Per-anchor switches in Settings → Touches.

## 5. Phases

Each phase: a written plan first, then build with tests first for logic; it ends when all checks
pass and the founder has done a phone check in Expo Go. Bugs found in a phone check are fixed
before the next phase starts.

| Phase | Builds | Done when |
|---|---|---|
| **0 · Spec** | This doc + the catalogue | Founder approves |
| **1 · Foundation** | Expo app (Budge 2 identity), tokens, `src/ui/` primitives, motion + haptics, SQLite + migrations + store + undo, ported logic with tests, the orb, three empty tabs, launch = ground + orb | Opens on the phone; orb breathes; tabs switch; dark/light; Dynamic Type; tests green |
| **2 · Board and folders** | Home, folder screen with blocks, capture (NL dates, @space), Spaces, search + commands, pins, reorder, multi-select, undo toasts, drafts, state restoration | Founder can live in it for ideas |
| **3 · Today and calendars** | Today agenda + fan + Next up + "That's the day", Updates, Day/Week/Month with pinch and scrub, check-ins | Founder can run a day from it |
| **4 · First run and touches** | Onboarding, notifications (anchor model), Settings (Customize, Touches, What Budge knows, Export/Import/Delete, What's new), three-month reflection engine | A fresh install is good without help |
| **5 · Quality audit** | Walk all 325 catalogue rows; measure Q1 budgets on the phone; VoiceOver and largest-text pass; fix | Every "P1–P5" row is verified built; numbers recorded in HANDOFF |

After P5 (each its own spec): Supabase backend for Budge 2 (its own project — a cost, so the founder
approves first), Sign in with Apple and sync, development build → widgets, Live Activities, App
Intents, share extension; TestFlight.

## 6. Testing

- **Logic**: Node's test runner over `src/logic/` (as Budge: compile with `tsconfig.test.json`,
  `node --test`). Ported tests must pass unchanged on day one; new parsers (dates, @space), the
  folder → brief adapter, search and ordering are written test-first.
- **Data**: repos and undo are tested against an in-memory fake with the same interface as the
  SQLite layer; migrations get a test that runs every migration on a fresh schema.
- **Checks** (each commit): `npm test`, `npx tsc --noEmit`, `npx expo-doctor`,
  `npx expo export --platform ios`.
- **Phone check** at the end of every phase, with a checklist like Budge's runbook.
- **Performance** (P5): cold-start and tap-to-result timings logged in dev builds of the JS
  (`performance.now()` marks), read on the founder's phone.

## 7. Out of scope for v1

Backend, accounts, sync, sharing, any model call, the five characters' art (the orb stands in), the
Field Guide, the Precautionary Layer (no suggestions are generated yet, so nothing needs screening),
widgets / Live Activities / Siri (need a development build), Android polish (it should run; it isn't
tuned), importing Budge (v1) data.
