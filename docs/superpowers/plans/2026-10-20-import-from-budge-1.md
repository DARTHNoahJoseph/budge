# Import from Budge 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Settings → Import from Budge 1 adds a Budge 1 board export (`budge-board` v1) to Budge 2 alongside what's there, once, with one Undo.

**Architecture:** Two pure modules in `src/logic/budge1/` — `read.ts` (refuse or accept the file) and `plan.ts` (board → Budge 2 rows + summary) — then one store method that writes the plan in a single transaction whose undo entry also restores the imported-id kv. Settings picks the file, shows the summary in an Alert, and imports.

**Tech Stack:** TypeScript, Expo 57 / React Native 0.86, SQLite via the store (`src/data/store.ts`), `node:test` + `node:assert/strict` (tests compiled by `npm test`).

**Spec:** `docs/superpowers/specs/2026-10-20-import-from-budge-1.md`

## Global Constraints

- Never read, write or import anything from `~/Documents/budge-app` beyond the one recorded exception (already done; the facts are in the spec). No runtime or code dependency on it.
- Nothing imported goes into a shared Space; nothing is queued in the outbox.
- All ids derived from Budge 1 ids: folder `b1:<ideaId>`, schedule `b1:<ideaId>:<scheduleId or index>`, note block `b1:<ideaId>:n<k>`, log heading `b1:<ideaId>:lh`, log block `b1:<ideaId>:l<k>`, new space `b1s:<spaceId>`, daily-log folder `b1:daylogs`, its blocks `b1:daylogs:<date>`.
- Imported-id kv key: `import.budge1.ids` (JSON array of Budge 1 idea ids, plus `"daylogs"` once the board log is in).
- Undo label: `Import from Budge 1`.
- Every user-facing string lives in `src/strings.ts` under `S.budge1`.
- Block positions: `(i + 1) * 1024`, as `createFolderWith` does.
- Checks before done: `npm test`, `npx tsc --noEmit`, `npx expo-doctor`, `npx expo export --platform ios`; then an independent review (CLAUDE.md: data change).

## Review Focus

1. **A huge board** (hundreds of ideas, long notes) — one transaction, one undo entry, no per-row re-render; expect it to finish without freezing. Task 4 test imports 500 ideas.
2. **Idea ids that already exist as Budge 2 rows but aren't in the kv set** (kv lost by a Budge 2 import/restore) — must skip that idea, not overwrite the folder. Task 2 test.
3. **Strings with odd content** — `title` non-string, `notes` non-string, `dayLog` not an array, `schedules` not an array, `days` with strings in it — dropped field, never a crash. Task 2 test.
4. **Undo after a shared-space sync ran** — undo must still remove exactly the imported rows and restore the kv. Task 3 test (undo restores kv) + Task 4 test (outbox stays empty).
5. **Picking a non-JSON or a huge non-board file** — refused with "Nothing was changed.", no backup written. Task 1 tests + Task 5 ordering (read before backup).

---

### Task 1: Read the file

**Files:**
- Create: `src/logic/budge1/read.ts`
- Test: `src/logic/budge1/read.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type B1Schedule = { id?: unknown; recur?: unknown; days?: unknown; date?: unknown; time?: unknown; endTime?: unknown };
  export type B1Idea = { title?: unknown; notes?: unknown; color?: unknown; schedules?: unknown; dayLog?: unknown;
    completed?: unknown; completedAt?: unknown; createdAt?: unknown; updatedAt?: unknown; spaces?: unknown };
  export type B1Board = { ideas: Record<string, B1Idea>; daylogs: Record<string, { text?: unknown; updatedAt?: unknown }>;
    spaces: Record<string, { name?: unknown; color?: unknown; order?: unknown }> };
  export type ReadResult = { ok: true; board: B1Board } | { ok: false; message: string };
  export function readBudge1(text: string): ReadResult;
  ```
  (Fields are `unknown`: `plan.ts` narrows each one. A missing `spaces` becomes `{}`.)

- [ ] **Step 1: Write the failing tests** — one per outcome, asserting `message` equals the `S.budge1` string:
  - `'{'` → `S.budge1.unreadable`
  - `'[]'`, `'{"kind":"x"}'` → `S.budge1.notBudge1`
  - `'{"app":"budge-2","version":5,"tables":{}}'` → `S.budge1.isBudge2`
  - `{kind:'budge-board',version:2,...}` → `S.budge1.newer`; `version:0` and `version:'1'` → `S.budge1.notBudge1`
  - `board.ideas` an array, `board.daylogs` missing, `board.spaces` a string, one idea `null` → `S.budge1.damaged`
  - a minimal valid file without `spaces` → `ok: true`, `board.spaces` deep-equals `{}`
- [ ] **Step 2: Add the strings to `src/strings.ts`** under `budge1`:
  `unreadable: "This file can't be read. Nothing was changed."`,
  `notBudge1: "This isn't a Budge 1 export. In Budge 1, use Settings → Export my board. Nothing was changed."`,
  `isBudge2: "This is a Budge 2 export — use Import a Budge 2 export instead. Nothing was changed."`,
  `newer: "This export is from a newer Budge. Nothing was changed."`,
  `damaged: "This Budge 1 export is damaged. Nothing was changed."`
- [ ] **Step 3: Run `npm test`** — Expected: the new tests FAIL (module missing).
- [ ] **Step 4: Implement `readBudge1(text: string): ReadResult`.**
- [ ] **Step 5: Run `npm test`** — Expected: all pass.
- [ ] **Step 6: Commit** — `git add src/logic/budge1 src/strings.ts && git commit -m "Budge 1 import: read the export file"`

### Task 2: Plan the rows

**Files:**
- Create: `src/logic/budge1/plan.ts`
- Test: `src/logic/budge1/plan.test.ts`

**Interfaces:**
- Consumes: `B1Board` (Task 1); `weekdayOf`, `durationBetween` from `src/logic/services/schedules.ts`; `Row` from `src/data/rows.ts`.
- Produces:
  ```ts
  export type PlanInput = {
    board: B1Board; today: string /* YYYY-MM-DD */; now: number /* ms */;
    spaces: { id: string; name: string; position: number }[];  // Budge 2's spaces
    shared: ReadonlySet<string>;                               // Budge 2 space ids that are shared
    imported: ReadonlySet<string>;                             // from kv import.budge1.ids
    existing: ReadonlySet<string>;                             // Budge 2 folder ids present now
  };
  export type Summary = { folders: number; done: number; spacesMatched: number; spacesMade: number;
    schedules: number; logDays: number; skipped: number;
    monthly: { title: string; date: string }[]; dropped: string[] /* folder titles */ };
  export type Plan = { rows: { table: Table; row: Row }[]; imported: string[] /* the new full kv array */; summary: Summary };
  export function planBudge1(input: PlanInput): Plan;
  ```
  Rows use Budge 2's column names exactly (`folders`: id, title, color, symbol, gravity, pinned, pin_order, created_at, touched_at, completed_at; `blocks`: id, folder_id, kind, body, checked, position; `schedules`: id, folder_id, recur, days (JSON text), date, start_minute, duration_minutes, travel_minutes, travel_source, assigned_to; `spaces`: id, name, color, position, symbol; `folder_spaces`: folder_id, space_id). Match what `folderRow` / `blockRow` / `scheduleRow` in `src/data/store.ts` write — if those helpers can be exported without changing behavior, export and reuse them.

Rules are the spec's "Turning it into Budge 2 rows" section; the tests below pin them.

- [ ] **Step 1: Write the failing tests** (a `board()` helper building a `B1Board` from partial ideas; `input()` with empty sets and `today = '2026-10-20'`):
  - `notes paragraphs become text blocks`: notes `"a\n\nb\n\n\nc"` → 3 text blocks `a`,`b`,`c`, positions 1024, 2048, 3072.
  - `day log after notes, oldest first`: entries `2026-10-03 "x"`, `2025-01-02 "y"`, `2026-10-03 ""` → heading `Log`, then `Jan 2, 2025 — y`, `Oct 3 — x` (empty skipped).
  - schedules, one test per row of the spec table:
    `daily 09:00–09:30` → recur `daily`, start 540, duration 30;
    `weekly days [3,1,1,9,'x']` → days `[1,3]`;
    `weekly date 2026-10-22, no days` → weekly `[4]`;
    `once 2026-11-01 time 22:00 endTime 01:00` → duration 180;
    `no recur, date, no time` → once, start null, duration null;
    `time 10:00, endTime missing` → duration 60;
    `monthly date 2026-01-31` with today `2026-10-20` → once `2026-10-31`, in `summary.monthly`;
    `monthly date 2026-01-31` with today `2026-11-05` → once `2026-11-30`;
    `weekly no days no date` → no row, title in `summary.dropped`.
  - `schedule ids`: two schedules sharing id `"s"` → ids `b1:i1:s` and `b1:i1:1` (second falls back to its index).
  - `completed idea`: `completed: true, completedAt: '2026-09-01T10:00:00.000Z'` → `completed_at` = that ms; `completed: true` with no `completedAt` → `updatedAt` ms.
  - `touched_at from updatedAt, else createdAt, else now`.
  - `bad fields are dropped, not fatal`: `title: 5` → `Untitled`; `notes: {}`, `dayLog: 'x'`, `schedules: null`, `color: 3` → folder with no blocks, color null.
  - `board daily log`: daylogs `2026-10-02`, `2026-10-01` → folder `b1:daylogs` titled `Budge 1 daily log`, blocks `Oct 1 — …`, `Oct 2 — …`; not in any space; `summary.logDays` 2; with `imported` containing `daylogs` → no such folder.
  - spaces:
    `matches an unshared space by trimmed, case-insensitive name` (` work ` ↔ `Work`) → `folder_spaces` to the existing id, no new space, `spacesMatched` 1;
    `never a shared space`: only match is shared → new space `b1s:<id>` named `Work (Budge 1)`;
    `no match` → new space with its name and color, position after Budge 2's highest, Budge 1 `order` kept between new ones;
    `unused Budge 1 space isn't made`; `unknown space id on an idea is ignored`; `idea with no spaces has no folder_spaces`.
  - re-import: idea in `imported` → skipped (`summary.skipped` 1); idea not in `imported` but `b1:<id>` in `existing` → skipped; `plan.imported` = old ∪ new ids, sorted.
- [ ] **Step 2: Run `npm test`** — Expected: FAIL (module missing).
- [ ] **Step 3: Implement `planBudge1`.** Date labels: `Oct 3` when the year is `today`'s, else `Oct 3, 2025` (fixed English month abbreviations, not locale formatting — tests must be stable). Monthly: day of month of `date`, in `today`'s month if that day ≥ today's day else next month, clamped to the month's last day.
- [ ] **Step 4: Run `npm test`** — Expected: all pass.
- [ ] **Step 5: Commit** — `git commit -m "Budge 1 import: turn a board into Budge 2 rows"`

### Task 3: Undo can restore kv

**Files:**
- Modify: `src/data/store.ts` (`Entry` type ~line 213, `record()` ~523, `undo()` ~592, `mutate` opts ~87)
- Test: `src/data/store10.test.ts` (new, same setup as `store9.test.ts`)

**Interfaces:**
- Produces: `mutate(label, fn, opts?: { …existing, kv?: Record<string, string> })` — kv values written in the same transaction; the undo entry stores each key's previous value (`string | null`) as `kv: { key: string; before: string | null }[]`; `undo()` writes them back (null → delete the key) in its transaction and updates `state.kv`. Entries without `kv` behave exactly as now (old undo rows in the database still load).

- [ ] **Step 1: Write the failing tests:**
  - `a mutate with kv writes it and undo puts the old value back`: `setKv('k','a')`; `mutate('x', tx => tx.put('folders', …), { kv: { k: 'b' } })` → `getState().kv.k === 'b'`; `undo()` → `'a'`.
  - `undo removes a kv key that wasn't there before`: same with no prior `k` → after undo `'k' in kv` is false.
  - `kv survives a relaunch and so does its undo`: reopen a store on the same db file (as other store tests do) → `kv.k === 'b'`, then `undo()` → key gone.
  - `old undo entries without kv still undo`.
- [ ] **Step 2: Run `npm test`** — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm test`** — Expected: all pass, including every existing store test.
- [ ] **Step 5: Commit** — `git commit -m "Store: an undo step can carry settings it changed"`

### Task 4: `store.importBudge1`

**Files:**
- Modify: `src/data/store.ts` (Store interface + implementation, next to `importAll`)
- Test: `src/data/store10.test.ts`

**Interfaces:**
- Consumes: `Plan` (Task 2), `mutate` with `kv` (Task 3).
- Produces: `importBudge1(plan: Plan): boolean` — false (nothing changed) when there are no rows or the write didn't hold. One `mutate('Import from Budge 1', …, { kv: { 'import.budge1.ids': JSON.stringify(plan.imported) } })`.
- Also produces, for Task 5: `budge1Imported(): Set<string>` — parses `kv['import.budge1.ids']` (bad JSON → empty set).

- [ ] **Step 1: Write the failing tests** (build plans with `planBudge1` from small boards):
  - `writes every row in one undo step`: after import, folders/blocks/schedules/spaces present; `undoLabel() === 'Import from Budge 1'`; one `undo()` removes all of them and `budge1Imported()` is back to empty.
  - `re-importing the same board adds nothing`: second `planBudge1` with `imported: store.budge1Imported()` has no rows; `importBudge1` returns false.
  - `a deleted imported folder doesn't come back`: import, `deleteFolder('b1:i1')`, re-plan → idea skipped.
  - `nothing is queued for the server`: with a `sharedStore` whose Home is shared, import → `pendingPushes(100)` is `[]`.
  - `a failed write changes nothing`: plan containing a row that violates a constraint (block kind `'bogus'`) → returns false, state unchanged, no undo entry.
  - `500 ideas import in one step` (Review Focus 1): 500 ideas × 3 notes → true; one undo entry.
- [ ] **Step 2: Run `npm test`** — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm test`** — Expected: all pass.
- [ ] **Step 5: Commit** — `git commit -m "Store: import a Budge 1 plan in one undoable step"`

### Task 5: Settings row

**Files:**
- Modify: `src/data/StoreProvider.tsx` — expose `sharedSpaceIds(): ReadonlySet<string>` beside `anyShared`, and a hook `useSharedSpaceIds()`.
- Modify: `app/settings.tsx` — `importBudge1Now()` and an `ActionRow` after "Import a Budge 2 export".
- Modify: `src/strings.ts` — `S.budge1` additions.

**Interfaces:**
- Consumes: `readBudge1` (Task 1), `planBudge1` (Task 2), `store.importBudge1` / `store.budge1Imported` (Task 4), `writeBeforeImport`, `undoToast`, `localDateKey`.

- [ ] **Step 1: Add strings:** `action: 'Import from Budge 1'`, `title: 'Import from Budge 1?'`, `summary(s: Summary): string` (one line per non-zero count, e.g. `42 folders (5 done)`, `2 spaces matched, 1 new`, `30 schedules`, `12 days of daily log`, `3 already here, skipped`; then, if any, `Check these — monthly isn't in Budge 2 yet, so each is set for its next date:` followed by `• <title> — <Oct 31>`; then, if any, `Couldn't read a schedule for: <titles>`), `import: 'Import'`, `nothingNew: 'Everything in this file is already here.'`, `done: (n: number) => \`Imported ${n} folders from Budge 1.\``.
- [ ] **Step 2: Implement `importBudge1Now()`** in this order: pick (`application/json`, copy to cache) → read text → `readBudge1` (refusal → `toast(message)`, stop) → `planBudge1` with the store's spaces, `sharedSpaceIds()`, `store.budge1Imported()`, existing folder ids → no rows → `toast(S.budge1.nothingNew)` → `Alert.alert(S.budge1.title, S.budge1.summary(plan.summary), [Cancel, Import])` → on Import: `writeBeforeImport(store.exportAll())`, then `store.importBudge1(plan)` → true: `haptic('success')`, `undoToast(store, S.budge1.done(n))`; false: `toast(S.toasts.importFailed)`. Re-plan inside the Import handler (state may have changed while the alert was open).
- [ ] **Step 3: Add the row:** `<ActionRow label={S.budge1.action} onPress={() => importBudge1Now().catch(() => toast(S.toasts.importFailed))} />`, and add `budge 1` to the search keywords string `dataExportImportDelete`.
- [ ] **Step 4: Run `npx tsc --noEmit` and `npm test`** — Expected: no errors, all pass.
- [ ] **Step 5: Commit** — `git commit -m "Settings: Import from Budge 1"`

### Task 6: Records, checks, review

**Files:**
- Modify: `CLAUDE.md` — after the "Never read … budge-app" line: `Exception (founder, 2026-10-20): budge-app's export format was read once, read-only, at 3a6520b, for Import from Budge 1 — see src/logic/PORTED.md. Nothing else.`
- Modify: `src/logic/PORTED.md` — a section "Read, not copied (2026-10-20)": `src/idealog/transfer.ts` and `src/idealog/map.ts` at `3a6520b`, the format only; `src/logic/budge1/` is Budge 2's own code.
- Modify: `docs/HANDOFF.md` — Settings line gets "Import from Budge 1 (adds alongside, never into shared Spaces, one Undo)"; test count.

- [ ] **Step 1: Make the three edits.**
- [ ] **Step 2: Run all checks:** `npm test` (all pass), `npx tsc --noEmit` (no output), `npx expo-doctor` (no failures), `npx expo export --platform ios` (bundle written).
- [ ] **Step 3: Commit** — `git commit -m "Record the Budge 1 import"`
- [ ] **Step 4: Independent review** of the whole branch against the spec (fresh reviewer; data change).
- [ ] **Step 5: Founder test on the phone** — export from Budge 1, import into Budge 2 (dev server running), check folders, spaces, a monthly schedule, the daily log; Undo; import again → "Everything in this file is already here."
