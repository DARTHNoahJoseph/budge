/**
 * Budge 2 — database schema (spec §4.3). Migration n is MIGRATIONS[n - 1];
 * PRAGMA user_version records how far a database has come. Never edit a
 * shipped migration — add the next one.
 */
import type { Sql } from './sql';

export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE spaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL, position REAL NOT NULL);
  CREATE TABLE folders (
    id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', color TEXT, symbol TEXT, gravity INTEGER,
    pinned INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, touched_at INTEGER NOT NULL,
    completed_at INTEGER, deleted_at INTEGER
  );
  CREATE TABLE folder_spaces (folder_id TEXT NOT NULL, space_id TEXT NOT NULL, PRIMARY KEY (folder_id, space_id));
  CREATE TABLE blocks (
    id TEXT PRIMARY KEY, folder_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('text', 'heading', 'check', 'schedule')),
    body TEXT NOT NULL DEFAULT '', checked INTEGER NOT NULL DEFAULT 0, position REAL NOT NULL
  );
  CREATE TABLE schedules (
    id TEXT PRIMARY KEY, folder_id TEXT NOT NULL,
    recur TEXT NOT NULL CHECK (recur IN ('once', 'daily', 'weekly')),
    days TEXT, date TEXT, start TEXT, "end" TEXT, travel_minutes INTEGER, travel_source TEXT
  );
  CREATE TABLE checkins (
    id TEXT PRIMARY KEY, schedule_id TEXT NOT NULL, date TEXT NOT NULL,
    choice TEXT NOT NULL CHECK (choice IN ('done', 'not_today', 'tomorrow', 'later_week')), at INTEGER NOT NULL
  );
  CREATE TABLE drafts (key TEXT PRIMARY KEY, body TEXT NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE undo (seq INTEGER PRIMARY KEY AUTOINCREMENT, op TEXT NOT NULL);
  CREATE INDEX folders_live ON folders (deleted_at, touched_at);
  CREATE INDEX blocks_folder ON blocks (folder_id, position);
  CREATE INDEX schedules_folder ON schedules (folder_id);
  CREATE INDEX checkins_schedule ON checkins (schedule_id, date);
  `,
  // 2 — Phase 2: pins are ordered; schedules hold minutes like the brief engine; Phase 1's undo
  // format is retired (so its soft-deleted folders can never come back and are removed).
  `
  ALTER TABLE folders ADD COLUMN pin_order REAL;
  UPDATE folders SET pin_order = touched_at WHERE pinned = 1;
  DELETE FROM folders WHERE deleted_at IS NOT NULL;
  DELETE FROM undo;
  ALTER TABLE schedules DROP COLUMN start;
  ALTER TABLE schedules DROP COLUMN "end";
  ALTER TABLE schedules ADD COLUMN start_minute INTEGER;
  ALTER TABLE schedules ADD COLUMN duration_minutes INTEGER;
  `,
  // 3 — Phase 3: check-ins are stored occurrences (Budge's model: history is never rewritten; recovery adds a
  // block). The never-written checkins table goes.
  `
  CREATE TABLE occurrences (
    id TEXT PRIMARY KEY, folder_id TEXT NOT NULL, schedule_id TEXT, date TEXT NOT NULL,
    start_minute INTEGER NOT NULL, duration_minutes INTEGER NOT NULL, origin TEXT NOT NULL,
    status TEXT NOT NULL, completed_at TEXT, recovery_choice TEXT
  );
  CREATE INDEX occurrences_date ON occurrences (date);
  CREATE INDEX occurrences_folder ON occurrences (folder_id);
  DROP TABLE checkins;
  `,
  // 4 — A Space can have a symbol (Airbnb's category bar). Only adds a nullable column, so a version-3 export
  // still imports as it is (transfer.ts OLDEST_IMPORT).
  `
  ALTER TABLE spaces ADD COLUMN symbol TEXT;
  `,
  // 5 — Phase 8, shared Spaces: what's waiting to be sent (written in the same transaction as the change, so an edit
  // is never saved without being queued), and a point can be assigned to someone. Only adds a table and nullable
  // columns, so older exports still import as they are.
  `
  CREATE TABLE outbox (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL CHECK (kind IN ('whole', 'patch', 'tombstone')),
    tbl TEXT NOT NULL, id TEXT NOT NULL, space TEXT NOT NULL, row TEXT
  );
  ALTER TABLE schedules ADD COLUMN assigned_to TEXT;
  ALTER TABLE occurrences ADD COLUMN assigned_to TEXT;
  `,
  // 6 — Budge 1's character color was its urgency. Folders imported from Budge 1 before the import set it (id `b1:…`,
  // no urgency yet, one of the five character colors — CHARACTER in src/design/palette.ts) get it: Nudge 1 … Judge 5.
  // Urgency someone set, and folders made in Budge 2, are left as they are. Only fills a column, so exports still import.
  `
  UPDATE folders SET gravity = CASE upper(color)
    WHEN '#C9962E' THEN 1 WHEN '#3FAE58' THEN 2 WHEN '#1E8F76' THEN 3 WHEN '#1FA6C9' THEN 4 WHEN '#C9453A' THEN 5 END
  WHERE id LIKE 'b1:%' AND gravity IS NULL AND upper(color) IN ('#C9962E', '#3FAE58', '#1E8F76', '#1FA6C9', '#C9453A');
  `,
  // 7 — The folder card. Notes are dated (existing ones stay undated) and can be pinned; a folder is a habit or a task
  // and can keep its notes in the person's own order. Then one urgency: urgency is a folder's only color. Only adds
  // columns, so older exports still import (they get ONE_URGENCY too).
  `
  ALTER TABLE blocks ADD COLUMN created_at INTEGER;
  ALTER TABLE blocks ADD COLUMN edited_at INTEGER;
  ALTER TABLE blocks ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE folders ADD COLUMN kind TEXT;
  ALTER TABLE folders ADD COLUMN notes_custom INTEGER NOT NULL DEFAULT 0;
  ${oneUrgency()}
  `,
  // 8 — Notes as messages: a subtask can have a time, a one-time schedule of its folder that points at it. Only adds a
  // nullable column, so older exports still import (their schedules are the folder's own).
  `
  ALTER TABLE schedules ADD COLUMN block_id TEXT;
  `,
];

/**
 * Urgency is a folder's only color (CHARACTER in src/design/palette.ts, Nudge 1 … Judge 5): a folder with no urgency
 * and a character color gets that urgency; every folder with an urgency gets its color; any other color goes.
 */
function oneUrgency(): string {
  return `
  UPDATE folders SET gravity = CASE upper(color)
    WHEN '#C9962E' THEN 1 WHEN '#3FAE58' THEN 2 WHEN '#1E8F76' THEN 3 WHEN '#1FA6C9' THEN 4 WHEN '#C9453A' THEN 5 END
  WHERE gravity IS NULL AND upper(color) IN ('#C9962E', '#3FAE58', '#1E8F76', '#1FA6C9', '#C9453A');
  UPDATE folders SET color = CASE gravity
    WHEN 1 THEN '#C9962E' WHEN 2 THEN '#3FAE58' WHEN 3 THEN '#1E8F76' WHEN 4 THEN '#1FA6C9' WHEN 5 THEN '#C9453A' END
  WHERE gravity IS NOT NULL;
  UPDATE folders SET color = NULL WHERE gravity IS NULL AND color IS NOT NULL;
  `;
}
/** Storage 7's one-urgency update on its own (an import of an older export runs it on what it read in). */
export const ONE_URGENCY = oneUrgency();

export const LATEST = MIGRATIONS.length;

export function userVersion(db: Sql): number {
  return db.get<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0;
}

/** Runs every pending migration, each in its own transaction. */
export function migrate(db: Sql): { from: number; to: number } {
  const from = userVersion(db);
  for (let v = from + 1; v <= LATEST; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v - 1]);
      db.exec(`PRAGMA user_version = ${v}`);
    });
  }
  return { from, to: Math.max(from, LATEST) };
}

/** An older, non-empty database is copied aside before it's migrated. */
export function needsBackup(current: number): boolean {
  return current > 0 && current < LATEST;
}
