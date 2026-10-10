# Budge 2 — Phase 4: First run and touches — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A fresh install is good without help: three short onboarding screens (what Budge is and isn't, your first folder, your day's shape); Budge speaks only at the anchor moments (a morning brief on days with something on; a heads-up before you need to leave), asked for only once there's something to say; Settings has everything a person expects — Customize (typeface, text size, orb size), Touches (each anchor on/off), What Budge knows, Export / Import / Delete everything, What's new.

**Architecture:** Touches are planned by a pure function over the same engine view Today uses (`buildBriefSchedule` for briefs; leave-by for departures), then reconciled with the OS by a small native module (cancel ours, schedule the plan) — on launch, on foreground and 2 s after any change. Settings and onboarding are screens over the store and kv. Export is the store's tables as one JSON file; Import replaces them after an automatic backup export.

**Tech Stack:** As before, plus `expo-notifications`, `expo-sharing`, `expo-document-picker`, `@react-native-community/slider` (all in Expo Go; install with `npx expo install`).

**Spec:** §3.1 (Settings, Onboarding), §4.5 (Notifications), §2 Q7–Q9. Research rows tagged **P4**.

## Global Constraints

All earlier constraints hold. In addition:
- **No wasted touches.** No notification on a day with nothing on; nothing fires for a point already checked in; never more than one brief a day; never a notification at night (between `sleepStartMinute` and `wakeMinute`).
- **Notification denial is handled, not nagged:** asked once, in context, after the user's first timed folder; if denied, one plain line in Settings → Touches, never again on its own.
- **Transparency:** "What Budge knows" lists exactly what's stored and says nothing leaves the phone. Export gives all of it.
- Delete everything is two steps (button → confirm sheet with the count of what goes) and cannot be undone — the only action without Undo, and it says so.
- Onboarding ≤ 3 screens before the board; every screen skippable; no account.

## Review Focus

1. **A point checked in before its brief/departure time** → that touch is gone at the next reconcile. Test: Task 1 `checked-in points get no touch`.
2. **Bedtime**: a departure heads-up that would land in the night isn't scheduled. Test: Task 1 `nothing fires at night`.
3. **Import of a file from a different app or a newer version** is refused with a plain message and changes nothing. Test: Task 3 `import refuses foreign and newer files`.
4. **Import replaces everything only after a backup** — a failed import leaves the old data intact. Test: Task 3 `a failed import changes nothing`.
5. **iOS's 64 pending notification limit** — the plan never exceeds it (soonest first). Test: Task 1 `never more than 60 touches`.

---

### Task 1: Planning touches (pure)

**Files:** `src/logic/touches/plan.ts`, `src/logic/touches/plan.test.ts`.

`type TouchPrefs = { brief: boolean; departure: boolean }` (kv `touches.v1`, default both on); `parseTouchPrefs(raw)`; `planTouches({ engine, profile, prefs, now }): { id: string; kind: 'morning-brief' | 'pre-departure'; fireAt: Date; title: string; body: string }[]` — briefs from the ported `buildBriefSchedule` over `expandSchedules(…, today, HORIZON_DAYS)`; departures for pending blocks with a leave-by: fire 30 min before leave-by ("Leave by 4:20pm for Gym" / body "It's 40 min to get there — 5pm start."); drop anything in the past, at night, or for a non-pending block; sort by time; cap 60. Ids stable (`brief:<date>`, `depart:<blockId>`).
Tests: `a day with nothing on gets no brief`; `a brief at the profile's brief time with Budge's own wording`; `departure 30 min before leave-by`; `checked-in points get no touch`; `nothing fires at night`; `prefs turn each kind off`; `never more than 60 touches`; `ids are stable across runs`.

### Task 2: Reconciling with the OS

**Files:** `src/touches/scheduler.ts`, `src/touches/useTouches.ts`; root layout mounts `useTouches()`.
- `npx expo install expo-notifications`; app.json plugin. Foreground handler shows banners quietly (no sound).
- `reconcile(plan)`: read our scheduled notifications (identifier prefix `b2:`), cancel those not in the plan or changed, schedule the new ones (date trigger). Runs on launch, app foreground, and 2 s after the store's schedules/occurrences/kv `touches.v1`/`profile.v1` change. Permission: never requested here.
- Asking: on Today, once the user has a timed folder and has never been asked — a quiet card "Want a heads-up before things? A morning brief on days with something on, and a nudge before you need to leave." [Yes, please] [Not now]. Yes → system prompt; denied → kv `touches.asked = denied` and Settings shows one line.

### Task 3: Export, Import, Delete everything (data)

**Files:** `src/data/transfer.ts`, `src/data/transfer.test.ts`; store gains `exportAll(): object`, `importAll(json): { ok: true } | { ok: false; reason: string }`, `deleteEverything(): boolean`.
- Export shape: `{ app: 'budge-2', version: <schema LATEST>, exportedAt, tables: { folders, blocks, spaces, folder_spaces, schedules, occurrences, kv, drafts } }` (raw rows). Share via `expo-sharing` as `budge-2-YYYY-MM-DD.json`.
- Import: validate `app === 'budge-2'` and `version <= LATEST` and table shapes; write an automatic backup export to the cache dir; replace all tables in one transaction; clear undo. A failure rolls back.
- Delete everything: all tables in one transaction; clears undo; leaves `kv` `onboarded` so the app doesn't re-onboard unless asked.
- Tests: `export then import round-trips every table`; `import refuses foreign and newer files`; `a failed import changes nothing`; `delete everything empties every table and undo`.

### Task 4: Settings

**Files:** `app/settings.tsx` (sections), `app/settings/*.tsx` as pushed pages inside the sheet's own stack where needed.
- **Customize:** Typeface (ported `FACES`, live preview line) and Text size (`SIZES`) → kv `text.v1`; `Text` applies `nativeText(prefs)` (family for headings/body, scale multiplier); Orb size slider ¼"–1" (`ORB_MIN`–`ORB_MAX`) with haptic detents at ½" and live preview of the orb; Put the orb back at the bottom; Look (system / light / dark / true black).
- **Touches:** Morning brief on/off, Heads-up before leaving on/off, brief time (time picker) — or the one denial line with "Open Settings".
- **Your day:** wake, sleep (profile).
- **What Budge knows:** counts per kind ("12 folders, 31 lines, 3 spaces, 4 schedules, 9 check-ins") + "All of it stays on this phone. Nothing is sent anywhere." + Export.
- **Data:** Export, Import, Delete everything.
- **What's new:** current version's notes (shown once automatically after an update, then here).
- Settings is searchable (a field at the top filters rows by their labels).

### Task 5: Onboarding

**Files:** `app/onboarding/{index,first,day}.tsx`; root layout routes there when kv `onboarded` is unset.
1. **Hello** — the orb big; three short lines in Budge's voice: what it does (organizes your thoughts into folders, lays out your day), what it doesn't (no account, nothing leaves your phone, no streaks or scores), and that it speaks rarely. [Start] · Skip.
2. **First folder** — "What's one thing on your mind?" a capture field with the parser chips; [Make it] → creates the folder; "Or add an example" → a sample folder ("Try Budge 2" with three lines explaining the orb, the fan, search), deletable like any other.
3. **Your day** — wake and sleep time pickers (defaults 7am / 11pm) → profile; [Done] → board, the orb glides to its spot (Airbnb-style arrival, once).
Then the "What's new" flag for this version is set so it doesn't show on first run.

### Task 6: Phone check, handoff, review

- `docs/PHONE-CHECK-P4.md`; HANDOFF updated; full independent review (Task 3 is data); push.

**Deferred (ruling):** the three-month reflection engine (spec §5 P4) needs a history of how a folder looked when it began — nothing stores that yet. It moves to after Phase 5 with a `folder_history` table; no reflection is faked from today's data.
