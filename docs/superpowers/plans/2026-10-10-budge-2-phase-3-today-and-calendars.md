# Budge 2 — Phase 3: Today and calendars — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The founder can run a day from Budge 2: Today lays the day out as one agenda (Morning / Afternoon / Evening / Anytime) with a computed summary, a "Next up" pill, Updates that need him, and an end ("That's the day."); each point checks in with the fan (Done / Not today / Tomorrow or Later this week) or a double-tap (Done, with Undo); a missed point offers its real recovery options; every computed line can say why. Calendar shows Day, Week and Month — pinch between them, scrub days with haptic ticks, drag in Day to start something at that time.

**Architecture:** Budge's ported engines (`expandSchedules`, `buildWeekPayload`, `summarizeDay`, `updatesFromSchedule`, `recoveryOptions`, `applyRecovery`, `fanOptions`/`placeFan`/`pickChoice`) do the computing, unchanged. A pure adapter turns Budge 2's folders + schedules + stored occurrences into the `Goal` / `Schedule` / `ScheduleBlock` types they expect. Check-ins are stored occurrences (Budge's model: the history is never rewritten; recovery adds a block). Calendar geometry is pure and Node-tested; screens only draw.

**Tech Stack:** As Phases 1–2. No new native modules (gestures: react-native-gesture-handler + Reanimated, already installed).

**Spec:** `docs/superpowers/specs/2026-10-09-budge-2-design.md` §3.1 (Today, Calendar), §2 (Q1–Q10), §4.3–4.4. Research rows tagged **P3**.

## Global Constraints

Everything in Phases 1–2's constraints still holds (identity, no network, worklets 0.10.1, Expo Go modules only, copy rules, no spinners, five haptics, two springs, 44 pt targets, one action = one undo entry, every destructive action has an Undo toast only when it happened, strings in `src/strings.ts`, checks before every commit, commit trailer). In addition:

- **Budge computes; the model talks.** Every number and time on Today is computed by the ported engines; every sentence is rule-written. No model calls.
- **Nothing scores the user.** No counts of done vs missed, no percentages, no streaks. "Not today" reads as a decision, never a failure; a missed block reads "Moved on" once decided.
- **No wasted touches.** Updates appear only when the ported rules produce them.
- The ported engines are not edited; if one needs a change, stop and record a ruling.
- Data change (Task 1) gets the full independent review before `main`.
- The week starts on Sunday (US), as Budge.

## Review Focus

1. **Undo of a check-in** restores the point exactly (pending, no extra moved block). Test: Task 1 `undo of a recovery removes the moved block and the decision`.
2. **A once-scheduled folder with no time** ("dentist oct 12") shows under Anytime on that day, never at midnight in the planner. Test: Task 2 `untimed schedules are anytime items, not blocks`.
3. **A point after midnight / across midnight** (11pm–1am) stays on its start day and doesn't break the Day view. Test: Task 4 `a block across midnight is clipped to its day`.
4. **Deleting a folder that has check-ins** — its occurrences go with it and come back with Undo. Test: Task 1 `deleting a folder takes its occurrences, undo brings them back`.
5. **"That's the day."** shows only when nothing pending is left today — never on an empty day (an empty day has its own line). Test: Task 3 `the day ends only when it had something and nothing is left`.

---

### Task 1: Occurrences — check-ins and recovery in the store (data change)

**Files:** Modify `src/data/schema.ts` (migration 3), `src/data/rows.ts`, `src/data/store.ts`; tests in `src/data/store3.test.ts`.

**Interfaces:**
- Migration 3: `CREATE TABLE occurrences (id TEXT PRIMARY KEY, folder_id TEXT NOT NULL, schedule_id TEXT, date TEXT NOT NULL, start_minute INTEGER NOT NULL, duration_minutes INTEGER NOT NULL, origin TEXT NOT NULL, status TEXT NOT NULL, completed_at TEXT, recovery_choice TEXT)`; index `(date)`, `(folder_id)`. `DROP TABLE checkins` (never written).
- `Table` adds `'occurrences'`. `State.occurrences: Record<string, StoredBlock>` where `StoredBlock = ScheduleBlock & { folderId }` mapped from rows (`goalId` = `folder_id`).
- Store: `checkIn(block: ScheduleBlock, choice: 'done' | 'missed' | 'postpone'): boolean` — `done` → put the occurrence with `status 'done'`, `completedAt` now; `missed` → `status 'missed'`; `postpone` → the occurrence `missed` with `recoveryChoice` = the postpone target + the moved block from `applyRecovery`, one entry. `recover(block, optionId): boolean` — sets `recoveryChoice` and (for tomorrow / this-week) adds the moved block via `applyRecovery`, one entry. Labels: `'Checked in'`, `'Moved'`. `deleteFolder`/`deleteFolders` also remove the folder's occurrences. `setTravel(folderId, minutes: number | null): boolean` on the folder's schedule (`travel_minutes`, `travel_source 'user-stated'`).
- Tests: `checking in done stores the occurrence`; `postpone stores the miss and the moved block in one undo entry`; `undo of a recovery removes the moved block and the decision`; `deleting a folder takes its occurrences, undo brings them back`; `a v2 database migrates to 3 with everything intact`; `setTravel stores user-stated minutes`.

### Task 2: The adapter — Budge 2's data in the brief engine's shapes

**Files:** Create `src/logic/today/adapter.ts`, `src/logic/today/adapter.test.ts`.

**Interfaces:** `toEngine(s: { folders; schedules; occurrences }, now: Date): { goals: Goal[]; schedules: Schedule[]; stored: ScheduleBlock[]; colors: Record<string, string>; anytime: { folderId: string; title: string; date: string }[] }`; `DEFAULT_PROFILE: UserProfile` (work 9–17, sleep 23:00, wake 7:00, brief 7:30); `profileFrom(kv): UserProfile` (kv `profile.v1` JSON, fields validated, else default).
- Goal from folder: `title || 'Untitled'`, `gravity` 1–5 → `'light' | 'moderate' | 'real' | 'heavy' | 'critical'` (null → `'moderate'`), character = the matching band (null → `'budge'`), `kind 'habit'`, `state 'active'` (completed folders excluded), `recoverability 'movable'`, `dateHardness 'rolling'`, `cadencePerWeek` = days in its weekly schedule (once → 1), `sessionMinutes` = duration or 60, `travelMinutes` from its schedule.
- Schedule from a timed ScheduleRow: weekly → same days; once → `recur 'once'`, `date`; `durationMinutes ?? 60`. Untimed rows → `anytime`.
- Colors: folder color hex → `'nudge' | 'mudge' | 'budge' | 'hudge' | 'judge'` by `CHARACTER`; violet / none → none (engine defaults to budge).
- Tests: `a weekly folder becomes a goal and a weekly schedule`; `gravity maps to the five bands`; `untimed schedules are anytime items, not blocks`; `completed folders are left out`; `colors map to character keys`; `profileFrom falls back field by field`.

### Task 3: Today's model

**Files:** Create `src/logic/today/model.ts`, `src/logic/today/model.test.ts`.

**Interfaces:** `todayModel(input: { engine: ReturnType<typeof toEngine>; profile: UserProfile; now: Date; dismissed: string[] }): { summary: DaySummary; sections: { id: 'morning' | 'afternoon' | 'evening'; blocks: PlannerBlock[] }[]; anytime: { folderId; title }[]; nextUp: PlannerBlock | null; updates: TodayUpdate[]; ended: boolean; tomorrow: { count: number; first: string | null } }` — built with `expandSchedules(…, weekStart, 7)` + `buildWeekPayload`; sections split at 12:00 and 17:00 by start; `nextUp` = first pending block whose end is after now; `ended` = today had blocks and none pending; `tomorrow` peek from the same payload.
- `why(block: PlannerBlock, goal: Goal): string | null` — the leave-by reason: `"Leave by 3:20 — it's 40 min to get there (you said)."`; null when no travel.
- Tests: `points fall into morning, afternoon and evening`; `next up is the first pending point not yet over`; `the day ends only when it had something and nothing is left`; `an empty day says so and does not end`; `updates come from the ported rules, dismissed ones hidden`; `why explains a leave-by time in the user's own numbers`; `tomorrow peek counts tomorrow's points`.

### Task 4: Calendar geometry

**Files:** Create `src/logic/calendar/geometry.ts`, `src/logic/calendar/geometry.test.ts`.

**Interfaces:** `monthGrid(ymd: string): string[][]` (weeks Sun–Sat, 6 rows, leading/trailing days from neighbours); `weekOf(ymd: string): string[]` (Sun–Sat); `HOUR_PT = 56`; `DAY_START = 6 * 60`, `DAY_END = 22 * 60` (stretched to include any block outside); `dayRange(blocks): { start: number; end: number }`; `minuteToY(m, range): number`; `yToMinute(y, range, snap = 15): number`; `layoutDay(blocks: { id; startMinute; endMinute }[]): { id; top; height; column; columns }[]` (overlaps side by side; a block across midnight clipped to 24:00); `nextLevel(level: 'day' | 'week' | 'month', pinch: 'in' | 'out')`.
- Tests: `month grid always has six weeks starting on Sunday`; `week of a date runs Sunday to Saturday`; `range stretches to fit early and late blocks`; `minute ↔ y round-trips and snaps to 15`; `overlapping blocks share the width`; `a block across midnight is clipped to its day`; `pinching out goes day → week → month and stops`.

### Task 5: The fan and Today

**Files:** Create `src/today/Fan.tsx`, `src/today/PointRow.tsx`, `src/today/NextUp.tsx`, `src/today/UpdateSheets.tsx`; rewrite `app/(tabs)/today.tsx`.

- **PointRow:** color dot, title, time, leave-by; tap → the fan opens at the finger (choices from `fanOptions`, placed by `placeFan`, magnify the one under the finger, `haptic('select')` on each change); press-and-hold 400 ms → slide and release (`pickChoice`); double-tap → Done + `haptic('success')` + Undo toast. Missed-and-undecided points show the recovery choices the same way. "Why?" (info button) shows `why()` inline. Done points read "Done." in ink-soft with a quiet check (Things 3: finished, not celebrated).
- **Today page:** large title "Today" + date; summary card (`facts` + `note`); `NextUp` pill (title, time, leave-by) pinned above the orb; Updates as sheets (tap through, hold to read, progress segments by position); sections; Anytime; when `ended`: "That's the day." + tomorrow's peek ("Tomorrow: 2 things, first at 7am"); empty day: the summary's own line.
- Copy (strings.ts): section titles, "Next up", "That's the day.", tomorrow peek, Why labels.

### Task 6: Calendar

**Files:** rewrite `app/(tabs)/calendar.tsx`; create `src/calendar/DayView.tsx`, `src/calendar/WeekView.tsx`, `src/calendar/MonthView.tsx`, `src/calendar/Scrubber.tsx`.

- Segmented Day · Week · Month at the top (kv `calendar.level`); pinch in/out moves between them (`nextLevel`, `haptic('light')`); the selected day is shared by all three (kv `calendar.day`).
- **Day:** hour planner (`layoutDay`, `minuteToY`), now line, blocks in their folder color; tap a block → its folder; hold on an empty slot and drag down → a ghost block snapping to 15 min with ticks; release → capture opens prefilled (`"<day> <start>-<end> "`).
- **Week:** seven columns with the same geometry, day letters on top; hold and slide on the letters → a box glides, `haptic('select')` per day, release selects the day (scrubbing, as Budge).
- **Month:** `monthGrid`, dots in folder colors per day, today circled; hold and slide → week bar glides with ticks; tap a day → Day.
- Swipe left/right → previous / next day / week / month.

### Task 7: Folder travel, phone check, handoff, review

- Folder screen: under its schedule, "Getting there: [ ] min" (numeric field) → `setTravel`; shown only when the folder has a timed schedule.
- `docs/PHONE-CHECK-P3.md` — rows for every behaviour in Tasks 5–7 and each Review Focus line.
- `docs/HANDOFF.md` updated. All checks; commit; push. Full independent review (data change) before `main`.
