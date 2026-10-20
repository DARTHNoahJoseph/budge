# Import from Budge 1

Founder, 2026-10-20: "attach my Budge 1 account to this one so I can use this one going forward."

## Goal

Move everything in the founder's Budge 1 board into Budge 2 once, so Budge 2 is the app going forward.
Budge 2 keeps its own backend and stays separate from Budge at runtime: nothing talks to Budge 1's
Supabase. The data comes in through a file Budge 1 already makes (Settings → Export my board).

Success: after one import, every Budge 1 idea is a Budge 2 folder with its notes, schedules, day log,
spaces and done state; nothing already in Budge 2 changed; importing the same file again adds nothing;
one Undo takes it all back.

## The exception to "never read budge-app"

To learn the file format, `~/Documents/budge-app` was read once, read-only, at commit `3a6520b`:
`src/idealog/transfer.ts` (the export wrapper) and `src/idealog/map.ts` (the board types and how Budge 1
reads schedules). Nothing is imported from it at runtime or in code; the checks below are rewritten here.
`CLAUDE.md` and `src/logic/PORTED.md` record this exception. No other part of budge-app may be read.

## The file

```ts
{ kind: 'budge-board', version: 1, exportedAt: string, board: {
    ideas:    Record<id, Partial<{ title, notes, color, kind: 'habit'|'task'|null,
                schedules: { id?, recur?: 'once'|'daily'|'weekly'|'monthly', days?: number[], date?: 'YYYY-MM-DD',
                             time?: 'HH:MM', endTime?: 'HH:MM' }[],
                dayLog: { id?, date: 'YYYY-MM-DD', text, createdAt? }[],
                completed: boolean, completedAt: string|null, createdAt: string, updatedAt: string,
                spaces?: string[] }>>,
    daylogs:  Record<'YYYY-MM-DD', { text, updatedAt }>,
    spaces?:  Record<id, Partial<{ name, color, order, createdAt, updatedAt }>> } }
```

Every field of an idea is optional: Budge 1 stored several shapes over its versions.

## Reading it (`src/logic/budge1/read.ts`, pure)

Refuses before anything is touched, each with "Nothing was changed.":

- not JSON → "This file can't be read."
- `kind` isn't `budge-board` → "This isn't a Budge 1 export. Use Export my board in Budge 1." A Budge 2
  export (`app: 'budge-2'`) gets "This is a Budge 2 export — use Import instead."
- `version` > 1 → "This export is from a newer Budge."; any other non-1 → treated as not a Budge 1 export.
- `board.ideas` or `board.daylogs` not an object, `board.spaces` present but not an object, or any idea not
  an object → "This Budge 1 export is damaged."

## Turning it into Budge 2 rows (`src/logic/budge1/plan.ts`, pure)

Input: the board, today's date, Budge 2's current spaces, which of them are shared, and the set of Budge 1
ids already imported. Output: the rows to insert, the new imported-id set, and a summary.

**Ids.** Every row's id is derived from its Budge 1 id, prefixed `b1:` (folder `b1:<ideaId>`, schedule
`b1:<ideaId>:<scheduleId or index>`, space `b1s:<spaceId>`), with block ids `b1:<ideaId>:n<k>` / `:l<k>`.
The imported-id set (kv `import.budge1.ids`, JSON array of Budge 1 idea ids plus `daylogs`) is how a
re-import skips what's already come across — including folders deleted since, which must not come back.

**Folders.** One per idea not yet imported. Title (blank → "Untitled"), color as below (a non-string is
dropped), `created_at` from `createdAt`, `touched_at` from `updatedAt` (else `createdAt`, else now), so the
list keeps Budge 1's recency. `completed` → `completed_at` from `completedAt` (else `updatedAt`, else now).
Budge 1's color is a character name (`nudge` … `judge`): it becomes that character's hex color *and* the
folder's gravity (Nudge 1 … Judge 5; founder, 2026-10-20); a hex color is kept with no gravity; anything else gives
neither. Not pinned, no symbol. `kind` (habit/task) is dropped: Budge 2 has nothing like it.

**Notes → blocks.** `notes` split on blank lines; each non-empty paragraph is one `text` block, in order.

**Day log → blocks.** If an idea has a day log: a `heading` block "Log", then one `text` block per entry,
oldest first (by `date`, then `createdAt`), each `"Oct 3 — <text>"` (`"Oct 3, 2025 — …"` when not this year).
Entries with no text are skipped.

**Schedules.** Same rules Budge 1 used to read them, kept as Budge 2 schedules:

| Budge 1 | Budge 2 |
|---|---|
| `daily` | `weekly` on every day (Budge 2 stores daily that way) |
| `weekly` with `days` | `weekly`, days de-duplicated, 0–6 only, sorted |
| `weekly`, no days, a date | `weekly` on that date's weekday |
| `once` or no recur, a date | `once` on that date |
| `monthly` with a date | `once` on its next date on or after today (same day of month, clamped to the month's last day); listed in the summary as "check these" |
| anything else (no usable date/days) | dropped, listed in the summary |

Times: `time` → `start_minute` (`HH:MM`, h < 24, m < 60), else null (untimed). `endTime` → duration
(wrapping past midnight as Budge 1 did); none, zero or unreadable with a start → 60 minutes; no start →
null. No travel, not assigned.

**Board daily logs.** If `daylogs` has entries and `daylogs` isn't in the imported-id set: one folder,
"Budge 1 daily log", whose blocks are one `text` block per day, oldest first, `"Oct 3 — <text>"`. Home only.

**Spaces.** Each Budge 1 space (with a name) used by an imported idea matches an existing Budge 2 space by
name, trimmed and case-insensitive, **only if that space isn't shared**. If the only match is shared, or
there's no match, a new space is made: the same name (or "<name> (Budge 1)" when the name is taken by a
shared space), its color, placed after Budge 2's spaces in Budge 1's order. A Budge 1 space no imported idea
uses isn't made. An idea's unknown space ids are ignored; an idea with no spaces stays in Home only.
**Nothing imported ever goes into a shared space**, so none of it is sent to anyone else's phone.

**Summary.** Counts (folders, done folders, spaces matched / made, schedules, daily-log days), monthly
schedules turned into one-offs (folder title + new date), dropped schedules (folder title), and how many
ideas were skipped as already imported.

## Writing it (`store.importBudge1(plan)`)

One transaction: insert every row, write the new imported-id set, add one undo entry labelled
"Import from Budge 1". Any failure rolls back and changes nothing. Undo removes exactly the rows it added
and restores the previous imported-id set. Nothing is queued for the server (no shared space is touched).
Before the transaction, the current data is saved with `writeBeforeImport`, as Import does.

## In the app

Settings → Export / Import gets **Import from Budge 1**. It opens the document picker (JSON); the file is
read and planned; a sheet shows the summary and an **Import** button (or, when nothing is new, "Everything
in this file is already here." and no button). After importing, a toast with Undo, as other actions have.
Refusals show their message in the same sheet. Strings go in `src/strings.ts`.

As built: refusals (and "Everything in this file is already here.") show as a toast, and the confirmation is an
alert with the summary and Import / Cancel.

## Testing

- `read.test.ts`: each refusal; a minimal board; a board without `spaces`.
- `plan.test.ts`: each schedule row of the table (including weekly-with-a-date, a monthly on the 31st,
  midnight-wrapping end times, missing times); notes paragraphs; day log ordering and date format;
  board daily logs; space matching (case, trimming), the shared-space rule and the "(Budge 1)" name;
  unused spaces not made; completed ideas; missing fields everywhere; re-import skips imported and
  deleted ideas; summary counts.
- Store test: rows written in one transaction; undo removes exactly them and restores the id set; a
  failure part-way leaves everything as it was; nothing goes in the outbox.
- `npm test`, `npx tsc --noEmit`, `npx expo-doctor`, `npx expo export --platform ios`.
- An independent review before it's called done (CLAUDE.md: data changes).
- The founder imports their real Budge 1 export on their phone.

## Not in scope

Reading Budge 1's server; keeping the two apps in sync; Budge 1's history and check-ins (not in the
export); importing into shared spaces.
