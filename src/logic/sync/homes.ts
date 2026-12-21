/**
 * Budge 2 — where each synced idea lives on the server after a pull (its *home*: folder id → phone Space id).
 *
 * Pure: given the homes before the pull and what incoming.ts made of it, it returns the homes after (a new map).
 */
import type { Row } from '../../data/rows';
import type { SyncState } from './incoming';

/** Folders the pull brings live where the server has them; ones it takes away live nowhere. */
export function nextHomes(input: {
  /** Folder → phone Space id, before this pull. */
  homes: ReadonlyMap<string, string>;
  /** The pulled folder rows. */
  folders: readonly Row[];
  /** The row changes incoming made of the pull. */
  changes: readonly { table: string; key: string; row: Row | null }[];
  /** Ideas whose row this pull took out of a Space here, and the phone Space each left (incoming). */
  departed: readonly { folder: string; space: string }[];
  /** The synced Spaces after this pull (incoming). */
  spaces: SyncState['spaces'];
  /** Whole-Budge sync is on here, and this pull didn't turn it off. */
  byRows: boolean;
}): Map<string, string> {
  const { homes, folders, changes, departed, spaces, byRows } = input;
  const nextHomes = new Map(homes);
  // With whole-Budge sync on, the folder rows say where ideas live (unsorted ones have no link, and a placement's link
  // isn't a home); a link taken away still means it lives there no more.
  if (byRows) {
    const toPhone = new Map(Object.entries(spaces).map(([id, e]) => [e.server, id]));
    for (const row of folders) {
      const sp = toPhone.get(String(row.space_id));
      if (sp === undefined) continue;
      const f = String(row.id);
      if (row.deleted_at === null || row.deleted_at === undefined) nextHomes.set(f, sp);
    }
    // A home goes only with a tombstone incoming applied (not one skipped for work waiting here, nor revived).
    for (const c of changes) if (c.table === 'folders' && !c.row) nextHomes.delete(c.key);
  }
  // Ideas whose row this pull took out of the Space it lived in, and which stay here (the pull sends them to a new home).
  const leftHome = new Set(departed.map((d) => `${d.folder}\u0000${d.space}`));
  for (const c of changes) {
    if (c.table !== 'folder_spaces') continue;
    const [f, sp] = c.key.split('\u0000');
    if (c.row && !byRows) nextHomes.set(f, sp);
    // With it on, a link taken away is a home gone only if the row left too, or the Space did: your own placement
    // taken away (on another phone, the first of its writes for a delete) leaves the idea where its row is.
    else if (!c.row && nextHomes.get(f) === sp && (!byRows || leftHome.has(c.key) || !spaces[sp])) nextHomes.delete(f);
  }
  return nextHomes;
}
