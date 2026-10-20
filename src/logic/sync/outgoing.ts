/**
 * Budge 2 — what a change on this phone sends to the server (shared Spaces, Phase 8).
 *
 * Only Spaces the person shared sync; private ones never leave the phone. A folder can be in several Spaces on the
 * phone but lives in one on the server: its *home* is the first of its Spaces that's shared (ids sorted, so every
 * phone agrees). Lines, schedules and occurrences go with their folder. Pins and a Space's place in the bar are
 * personal and stay here.
 *
 * Pure: it's given the rows before and after one action, and returns what to upsert (or tombstone) on the server.
 */
import type { Row, Table } from '../../data/rows';

export type SyncTable = 'spaces' | 'folders' | 'blocks' | 'schedules' | 'occurrences';
export const SYNC_TABLES: readonly SyncTable[] = ['spaces', 'folders', 'blocks', 'schedules', 'occurrences'];

/** Columns that never leave the phone. */
export const LOCAL_ONLY: Record<SyncTable, readonly string[]> = {
  spaces: ['position'],
  folders: ['pinned', 'pin_order'],
  blocks: [],
  schedules: [],
  occurrences: [],
};

/** One write for the server: the row's new shape, or null for "it's gone" (a tombstone). */
export interface Push {
  table: SyncTable;
  id: string;
  spaceId: string;
  row: Row | null;
}

/** The phone's rows at one moment. */
export interface View {
  get(table: Table, id: string): Row | null;
  /** The Spaces a folder is in. */
  spacesOf(folderId: string): readonly string[];
  /** A folder's lines, schedules and occurrences. */
  childrenOf(folderId: string): { table: SyncTable; row: Row }[];
}

export function homeSpace(spaceIds: readonly string[], shared: ReadonlySet<string>): string | null {
  let home: string | null = null;
  for (const s of spaceIds) if (shared.has(s) && (home === null || s < home)) home = s;
  return home;
}

export function serverRow(table: SyncTable, row: Row, spaceId: string): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) if (!LOCAL_ONLY[table].includes(k)) out[k] = v;
  if (table !== 'spaces') out.space_id = spaceId;
  return out;
}

function folderOf(table: SyncTable, row: Row): string {
  return String(table === 'folders' ? row.id : row.folder_id);
}

/**
 * What one action sends. `changed` is every row the action touched (the store's snapshots); `before` and `after` are
 * the phone before and after it.
 */
export function outgoing(
  changed: readonly { table: Table; key: string }[],
  before: View,
  after: View,
  shared: ReadonlySet<string>,
): Push[] {
  const out = new Map<string, Push>();
  const put = (p: Push) => out.set(`${p.table}\u0001${p.id}`, p);
  const homeBefore = (f: string) => homeSpace(before.spacesOf(f), shared);
  const homeAfter = (f: string) => homeSpace(after.spacesOf(f), shared);

  // A folder that joined, left or changed its shared Space: send it whole, or tombstone it where it was.
  const moved = new Set<string>();
  for (const c of changed) if (c.table === 'folder_spaces') moved.add(c.key.split('\u0000')[0]);
  for (const f of moved) {
    const was = homeBefore(f);
    const now = homeAfter(f);
    if (was === now) continue;
    const folder = after.get('folders', f);
    if (now !== null && folder) {
      put({ table: 'folders', id: f, spaceId: now, row: serverRow('folders', folder, now) });
      for (const ch of after.childrenOf(f)) put({ table: ch.table, id: String(ch.row.id), spaceId: now, row: serverRow(ch.table, ch.row, now) });
    } else if (was !== null) {
      // Taken out of the shared Space: gone for everyone else (their lines go with the folder on their phones).
      put({ table: 'folders', id: f, spaceId: was, row: null });
    }
  }

  for (const c of changed) {
    if (!SYNC_TABLES.includes(c.table as SyncTable)) continue;
    const table = c.table as SyncTable;
    const now = after.get(table, c.key);
    const was = before.get(table, c.key);
    if (table === 'spaces') {
      if (!shared.has(c.key)) continue;
      put({ table, id: c.key, spaceId: c.key, row: now ? serverRow(table, now, c.key) : null });
      continue;
    }
    const row = now ?? was;
    if (!row) continue;
    const f = folderOf(table, row);
    if (now && moved.has(f) && homeBefore(f) !== homeAfter(f)) continue; // already sent whole above
    const home = now ? homeAfter(f) : homeBefore(f);
    if (home === null) continue;
    put({ table, id: c.key, spaceId: home, row: now ? serverRow(table, now, home) : null });
  }

  return [...out.values()];
}
