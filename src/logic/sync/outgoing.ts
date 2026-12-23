/**
 * Budge 2 — what a change on this phone sends to the server (shared Spaces, Phase 8).
 *
 * Only Spaces the person shared or joined sync; private ones never leave the phone. A folder can be in several Spaces
 * on the phone but lives in one on the server — its *home* — and stays there while it's still in that Space: adding it
 * to another shared Space shows it there on this phone only, it never moves it (someone else's folder can't be taken
 * out of their Space that way; third review, 2026-10-20). A folder with no home yet gets the one of its shared Spaces
 * with the lowest *server* id (so every phone, whatever its own ids, agrees). Lines, schedules and occurrences go with
 * their folder: when its home moves they're sent whole to the new one and tombstoned in the old (no copy left behind).
 *
 * Only what changed is sent (independent review, 2026-10-20): editing a line sends that line's changed fields, not a
 * whole row that could carry someone else's older values back over their newer ones. Pins and a Space's place in the
 * bar are personal: changing them sends nothing at all.
 *
 * Whole-Budge sync (opt-in): the person's own Spaces sync too, as owner-only "personal" server Spaces, and ideas in no
 * Space go to one hidden "unsorted" server Space (`UNSORTED`, a virtual id with no Space row on the phone). It's on
 * when `shared` has `UNSORTED`; with it absent, nothing here differs from before. A folder's home prefers a Space
 * that's really shared over a personal one (so others see it), then a personal one, then `UNSORTED`. Every Space an
 * idea is in is also written as a *placement* (phone Space id, folder id), so the whole phone can be rebuilt. A home that
 * moves away from a Space the idea stays in re-stamps that placement with the move (`stillIn`).
 *
 * Pure: it's given the rows before and after one action, and returns the writes for the server.
 */
import type { Row, Table } from '../../data/rows';

/** The phone's id for the hidden server Space that holds ideas in no Space. */
export const UNSORTED = '~unsorted';

export type SyncTable = 'spaces' | 'folders' | 'blocks' | 'schedules' | 'occurrences';
export const SYNC_TABLES: readonly SyncTable[] = ['spaces', 'folders', 'blocks', 'schedules', 'occurrences'];

/** Columns that never leave the phone. */
export const LOCAL_ONLY: Record<SyncTable, readonly string[]> = {
  spaces: ['id', 'position'],
  folders: ['pinned', 'pin_order', 'deleted_at'],
  blocks: [],
  schedules: [],
  occurrences: [],
};

/** What a write can be for: a synced table, or a placement (an idea's link to a Space). */
export type PushTable = SyncTable | 'placements';

/**
 * One write for the server, in a Space (this phone's id for it):
 * - `whole`: the row as it is (new here, back after an undo, or arriving in a Space) — inserted or overwritten;
 * - `patch`: only these fields changed;
 * - `tombstone`: it's gone.
 * A placement's `id` is the folder, `spaceId` the phone Space it's in, and `row` is `{ folder_id }` (or null), or
 * `{ folder_id, restamp: 1 }` for a re-stamp (`restamp`).
 */
export type Push =
  | { kind: 'whole' | 'patch'; table: PushTable; id: string; spaceId: string; row: Row }
  | { kind: 'tombstone'; table: PushTable; id: string; spaceId: string; row: null };

/** The phone's rows at one moment. */
export interface View {
  get(table: Table, id: string): Row | null;
  /** The Spaces a folder is in. */
  spacesOf(folderId: string): readonly string[];
  /** A folder's lines, schedules and occurrences. */
  childrenOf(folderId: string): { table: SyncTable; row: Row }[];
}

/** Phone Space id → server Space id, for the Spaces that sync. */
export type SharedMap = ReadonlyMap<string, string>;
/** Folder id → the phone id of the Space it lives in on the server. */
export type Homes = ReadonlyMap<string, string>;

/**
 * The Space an idea lives in on the server: a shared one (lowest server id), else a personal one, else unsorted (with
 * whole-Budge sync on). `sticky` is where it lives now: a shared home holds while it's still one of its Spaces.
 *
 * `joined`, when given, is the shared Spaces the person just put the idea in (or just shared): an own home — personal,
 * or unsorted while the idea is in none of the person's own Spaces — then holds against any other shared Space, and,
 * once out of it, goes to another own Space, else unsorted. (An idea gets into a shared Space only by the person's own
 * doing.) Without `joined`, an own home gives way to any shared Space.
 */
export function homeSpace(
  spaceIds: readonly string[],
  shared: SharedMap,
  sticky?: string | null,
  personal: ReadonlySet<string> = new Set(),
  joined?: ReadonlySet<string>,
): string | null {
  const lowest = (wantPersonal: boolean, only?: ReadonlySet<string>): string | null => {
    let home: string | null = null;
    for (const s of spaceIds) {
      const server = shared.get(s);
      if (server === undefined || s === UNSORTED || personal.has(s) !== wantPersonal || (only && !only.has(s))) continue;
      if (home === null || server < shared.get(home)!) home = s;
    }
    return home;
  };
  const real = lowest(false);
  const own = !!sticky && shared.has(sticky) && (sticky === UNSORTED || personal.has(sticky));
  if (own && joined) {
    const to = lowest(false, joined);
    if (to !== null) return to;
    const mine = lowest(true);
    if (sticky === UNSORTED ? mine === null : spaceIds.includes(sticky!)) return sticky!;
    return mine ?? (shared.has(UNSORTED) ? UNSORTED : real);
  }
  // A sticky home holds while it's still one of the folder's Spaces — unless it's personal and a shared one now exists.
  if (sticky && shared.has(sticky) && spaceIds.includes(sticky) && (!personal.has(sticky) || real === null)) return sticky;
  return real ?? lowest(true) ?? (shared.has(UNSORTED) ? UNSORTED : null);
}

/** The row as the server keeps it (no personal columns). An occurrence whose schedule isn't here loses the link. */
export function serverRow(table: SyncTable, row: Row, view?: View): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) if (!LOCAL_ONLY[table].includes(k)) out[k] = v;
  if (table === 'occurrences' && out.schedule_id != null && view && !view.get('schedules', String(out.schedule_id))) out.schedule_id = null;
  return out;
}

/** The fields that differ (by value) between two server rows. */
export function changedFields(was: Row, now: Row): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(now)) if (was[k] !== v) out[k] = v;
  return out;
}

function folderOf(table: SyncTable, row: Row): string {
  return String(table === 'folders' ? row.id : row.folder_id);
}

/**
 * A placement only stamped again: the server touches it only if it's still live there, so your other phones pull it
 * again. It never makes one, and never brings back one that's been taken away, so sent late (after you took the idea
 * out of that Space on another phone) it can't put the idea back. A queued placement or tombstone for the same link
 * always wins over it (engine.ts `fold`).
 */
export function restamp(folderId: string, spaceId: string): Push {
  return { kind: 'whole', table: 'placements', id: folderId, spaceId, row: { folder_id: folderId, restamp: 1 } };
}
export function isRestamp(p: { kind: string; table: string; row: Row | null }): boolean {
  return p.table === 'placements' && p.kind === 'whole' && p.row?.restamp === 1;
}

/**
 * An idea whose home moved away from a Space it's still in (whole-Budge sync on): your placement there is re-stamped.
 * Your other phones (and this one, when its own writes come back) read the tombstone of its row in that Space as the
 * idea leaving it, and your placement there, written long before, isn't pulled again with it. Re-stamped with the
 * move, it is (with the tombstone, or in the next pull), and the idea stays in that Space everywhere.
 */
function stillIn(f: string, from: string | null, spaces: readonly string[], shared: SharedMap): Push[] {
  if (!shared.has(UNSORTED) || from === null || from === UNSORTED || !spaces.includes(from)) return [];
  return [restamp(f, from)];
}

/**
 * What one action sends. `changed` is every row the action touched (the store's snapshots); `before` and `after` are
 * the phone before and after it.
 */
export function outgoing(
  changed: readonly { table: Table; key: string }[],
  before: View,
  after: View,
  shared: SharedMap,
  homes: Homes = new Map(),
  personal: ReadonlySet<string> = new Set(),
): Push[] {
  const out = new Map<string, Push>();
  const put = (p: Push) => out.set(`${p.table}\u0001${p.spaceId}\u0001${p.id}`, p);
  const none = new Set<string>();
  const homeBefore = (f: string) => homeSpace(before.spacesOf(f), shared, homes.get(f), personal, none);
  // Spaces this action put the idea in: a shared one takes it from an own home (personal or unsorted). One that wasn't
  // here is had back (Undo), and put nowhere: it goes where it lived.
  const homeAfter = (f: string) => {
    const was = (before.get('folders', f) ? before : after).spacesOf(f);
    return homeSpace(after.spacesOf(f), shared, homes.get(f), personal, new Set(after.spacesOf(f).filter((s) => !was.includes(s))));
  };

  // A folder that joined, left or changed its shared Space: gone from where it was, whole where it is now.
  const moved = new Set<string>();
  for (const c of changed) if (c.table === 'folder_spaces') moved.add(c.key.split('\u0000')[0]);
  for (const f of [...moved]) {
    const was = homeBefore(f);
    const now = homeAfter(f);
    if (was === now) {
      moved.delete(f);
      continue;
    }
    if (was !== null) put({ kind: 'tombstone', table: 'folders', id: f, spaceId: was, row: null });
    // Moving (not leaving): its lines go from the old home too, so no old copy is left there to come back.
    if (was !== null && now !== null) for (const ch of before.childrenOf(f)) put({ kind: 'tombstone', table: ch.table, id: String(ch.row.id), spaceId: was, row: null });
    for (const p of stillIn(f, was, after.spacesOf(f), shared)) put(p);
    const folder = after.get('folders', f);
    if (now !== null && folder) {
      put({ kind: 'whole', table: 'folders', id: f, spaceId: now, row: serverRow('folders', folder) });
      for (const ch of after.childrenOf(f)) put({ kind: 'whole', table: ch.table, id: String(ch.row.id), spaceId: now, row: serverRow(ch.table, ch.row, after) });
    }
  }

  // An idea's links to Spaces, when it's all on: whole where one appeared, a tombstone where one went.
  if (shared.has(UNSORTED)) {
    for (const c of changed) {
      if (c.table !== 'folder_spaces') continue;
      const [f, s] = c.key.split('\u0000');
      if (s === UNSORTED || !shared.has(s)) continue;
      const was = before.spacesOf(f).includes(s);
      const now = after.spacesOf(f).includes(s);
      if (now && !was) put({ kind: 'whole', table: 'placements', id: f, spaceId: s, row: { folder_id: f } });
      else if (was && !now) put({ kind: 'tombstone', table: 'placements', id: f, spaceId: s, row: null });
    }
  }

  for (const c of changed) {
    if (!SYNC_TABLES.includes(c.table as SyncTable)) continue;
    const table = c.table as SyncTable;
    const now = after.get(table, c.key);
    const was = before.get(table, c.key);
    let space: string | null;
    if (table === 'spaces') {
      space = shared.has(c.key) ? c.key : null;
      if (!now) continue; // a shared Space ends only by leaving or stopping sharing, never as a side effect
    } else {
      const row = now ?? was;
      if (!row) continue;
      const f = folderOf(table, row);
      if (moved.has(f) && now) continue; // sent above, whole (a deleted line still gets its own tombstone)
      space = now ? homeAfter(f) : homeBefore(f);
    }
    if (space === null) continue;
    if (!now) {
      put({ kind: 'tombstone', table, id: c.key, spaceId: space, row: null });
    } else if (!was) {
      put({ kind: 'whole', table, id: c.key, spaceId: space, row: serverRow(table, now, after) });
    } else {
      const fields = changedFields(serverRow(table, was, before), serverRow(table, now, after));
      if (Object.keys(fields).length) put({ kind: 'patch', table, id: c.key, spaceId: space, row: fields });
    }
  }

  return [...out.values()];
}

/**
 * When the set of shared Spaces changes (a Space shared, no longer shared, left, or a lost share found), a folder's
 * home can change without the folder itself changing: it's then gone from its old home (if that's still shared) and
 * sent whole to its new one. `folders` are the folders to look at (those in any Space of either map). `personalWas` is
 * which Spaces were personal before (default: as now) — a Space that starts or stops being personal keeps its server id,
 * so only the flag shows its ideas' homes moved.
 */
export function rehome(
  view: View,
  folders: Iterable<string>,
  was: SharedMap,
  now: SharedMap,
  homes: Homes = new Map(),
  personal: ReadonlySet<string> = new Set(),
  personalWas: ReadonlySet<string> = personal,
): Push[] {
  const out: Push[] = [];
  // Spaces that just started syncing as shared (shared, or no longer personal): they take ideas from own homes.
  const joined = new Set([...now.keys()].filter((s) => s !== UNSORTED && !personal.has(s) && (!was.has(s) || personalWas.has(s))));
  for (const f of folders) {
    const spaces = view.spacesOf(f);
    const from = homeSpace(spaces, was, homes.get(f), personalWas, new Set());
    const to = homeSpace(spaces, now, homes.get(f), personal, joined);
    if (from === to && (from === null || was.get(from) === now.get(from))) continue;
    if (from !== null && now.has(from) && from !== to) {
      out.push({ kind: 'tombstone', table: 'folders', id: f, spaceId: from, row: null });
      if (to !== null) for (const ch of view.childrenOf(f)) out.push({ kind: 'tombstone', table: ch.table, id: String(ch.row.id), spaceId: from, row: null });
      out.push(...stillIn(f, from, spaces, now));
    }
    const folder = view.get('folders', f);
    if (to === null || !folder) continue;
    out.push({ kind: 'whole', table: 'folders', id: f, spaceId: to, row: serverRow('folders', folder) });
    for (const ch of view.childrenOf(f)) out.push({ kind: 'whole', table: ch.table, id: String(ch.row.id), spaceId: to, row: serverRow(ch.table, ch.row, view) });
  }
  return out;
}

/** Whole placements for every link in these Spaces — what turning whole-Budge sync on sends. */
export function placementsFor(view: View & { foldersIn(id: string): readonly string[] }, spaces: Iterable<string>): Push[] {
  const out: Push[] = [];
  for (const s of spaces) for (const f of view.foldersIn(s)) out.push({ kind: 'whole', table: 'placements', id: f, spaceId: s, row: { folder_id: f } });
  return out;
}

/**
 * The order the server takes writes in. Parents before children: a line needs its folder there first; an occurrence,
 * its schedule. An idea's placements taken away go before its row (`unplace`; all of one idea's in one write), new ones
 * after it.
 *
 * Each batch is sent in this order (engine.ts `push`), and each write's pushes are queued in it (`inOrder`). A batch is
 * one transaction, so no pull lands inside one; but a queue longer than one batch can split an action's writes across
 * two, and queued in this order, another phone of yours that pulls between them never sees an idea deleted from its
 * home while it still seems to be in another of your Spaces (it would keep it, and send it back).
 */
export const ORDER: readonly (PushTable | 'unplace')[] = ['spaces', 'unplace', 'folders', 'placements', 'schedules', 'blocks', 'occurrences'];

/**
 * One write's pushes in `ORDER`, otherwise as they came (a stable sort, whatever the JavaScript engine's own sort does).
 * Safe for the queue's merge (engine.ts `fold`, where the later of two writes to one row wins): only a placement's rank
 * depends on its kind, and no one write queues both a new placement and a tombstone for the same link.
 */
export function inOrder(pushes: readonly Push[]): Push[] {
  const rank = (p: Push) => ORDER.indexOf(p.table === 'placements' && p.kind === 'tombstone' ? 'unplace' : p.table);
  return pushes.map((p, i) => ({ p, i, r: rank(p) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.p);
}

/** Where folders live after these writes: a folder sent whole lives there; one removed from its home lives nowhere. */
export function homesAfter(homes: Homes, pushes: readonly Push[]): Map<string, string> {
  const out = new Map(homes);
  for (const p of pushes) {
    if (p.table !== 'folders') continue;
    if (p.kind === 'whole') out.set(p.id, p.spaceId);
    else if (p.kind === 'tombstone' && out.get(p.id) === p.spaceId) out.delete(p.id);
  }
  return out;
}
