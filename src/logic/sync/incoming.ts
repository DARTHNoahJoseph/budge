/**
 * Budge 2 — what the server's changes do to this phone (shared Spaces, Phase 8).
 *
 * The server makes a shared Space's id; the phone keeps its own, and SyncState remembers which is which (a Space
 * someone else shared arrives with the server's id as its phone id too). A row this phone still has waiting to send
 * is left as it is: the phone's edit reaches the server after, and wins there. Deletes arrive as tombstones. A Space
 * that's no longer in the pull was left, or stopped being shared: it goes from this phone — unless this phone shared
 * it, then it simply becomes private again. Pins and a Space's place in the bar stay this phone's own.
 *
 * Pure: given the pull and the phone's rows, it returns the row changes to apply and the new sync state.
 */
import type { Row, Table } from '../../data/rows';
import type { SyncTable, View } from './outgoing';

export interface SyncState {
  /** The pull cursor ('0' before the first pull). */
  cursor: string;
  /** Phone Space id → its server id, and whether this person owns it. */
  spaces: Record<string, { server: string; owner: boolean }>;
}
export const EMPTY_SYNC: SyncState = { cursor: '0', spaces: {} };

export interface Member { spaceId: string; userId: string; role: 'owner' | 'editor'; name: string }

export interface Pulled {
  cursor: string;
  spaces: Row[];
  members: Row[];
  folders: Row[];
  blocks: Row[];
  schedules: Row[];
  occurrences: Row[];
}

export interface Change { table: Table; key: string; row: Row | null }

/** The phone's columns for each synced table (the server adds space_id and who/when; it's dropped here). */
const PHONE_COLUMNS: Record<Exclude<SyncTable, 'spaces'>, readonly string[]> = {
  folders: ['id', 'title', 'color', 'symbol', 'gravity', 'created_at', 'touched_at', 'completed_at'],
  blocks: ['id', 'folder_id', 'kind', 'body', 'checked', 'position'],
  schedules: ['id', 'folder_id', 'recur', 'days', 'date', 'start_minute', 'duration_minutes', 'travel_minutes', 'travel_source', 'assigned_to'],
  occurrences: ['id', 'folder_id', 'schedule_id', 'date', 'start_minute', 'duration_minutes', 'origin', 'status', 'completed_at', 'recovery_choice', 'assigned_to'],
};
const CHILDREN = ['blocks', 'schedules', 'occurrences'] as const;

const pick = (row: Row, cols: readonly string[]): Row => Object.fromEntries(cols.map((c) => [c, row[c] ?? null]));
const link = (folderId: string, spaceId: string) => `${folderId}\u0000${spaceId}`;

export function incoming(
  pull: Pulled,
  phone: View & { foldersIn(spaceId: string): readonly string[] },
  state: SyncState,
  me: string,
  /** `${table}\u0001${id}` of rows still waiting to be sent. */
  waiting: ReadonlySet<string>,
  nextSpacePosition: number,
): { changes: Change[]; state: SyncState; members: Member[] } {
  const changes = new Map<string, Change>();
  const set = (table: Table, key: string, row: Row | null) => changes.set(`${table}\u0001${key}`, { table, key, row });
  const isWaiting = (table: string, id: string) => waiting.has(`${table}\u0001${id}`);
  const removed = new Set<string>(); // folders this pull takes off the phone

  const toPhone = new Map<string, string>();
  for (const [phoneId, s] of Object.entries(state.spaces)) toPhone.set(s.server, phoneId);

  // Spaces: the pull lists every Space you're in, whole.
  const next: SyncState = { cursor: pull.cursor, spaces: {} };
  let position = nextSpacePosition;
  for (const s of pull.spaces) {
    const server = String(s.id);
    const id = toPhone.get(server) ?? server;
    toPhone.set(server, id);
    next.spaces[id] = { server, owner: s.owner_id === me };
    if (isWaiting('spaces', id)) continue;
    const have = phone.get('spaces', id);
    set('spaces', id, { id, name: s.name, color: s.color, symbol: s.symbol ?? null, position: have ? have.position : position++ });
  }

  // Folders and their lines leave together.
  const dropFolder = (folderId: string, spaceId: string) => {
    set('folder_spaces', link(folderId, spaceId), null);
    if (phone.spacesOf(folderId).some((s) => s !== spaceId)) return; // still in one of this phone's other Spaces
    removed.add(folderId);
    set('folders', folderId, null);
    for (const ch of phone.childrenOf(folderId)) set(ch.table, String(ch.row.id), null);
  };

  // Spaces gone from the pull: left, removed, or no longer shared.
  for (const [id, s] of Object.entries(state.spaces)) {
    if (next.spaces[id]) continue;
    if (s.owner) continue; // you shared it: it stays on your phone, private again
    for (const f of phone.foldersIn(id)) dropFolder(f, id);
    set('spaces', id, null);
  }

  const live = new Set<string>(); // folders that exist after this pull
  for (const r of pull.folders) {
    const id = String(r.id);
    const space = toPhone.get(String(r.space_id));
    if (space === undefined || isWaiting('folders', id)) continue;
    if (r.deleted_at !== null && r.deleted_at !== undefined) {
      if (phone.get('folders', id)) dropFolder(id, space);
      continue;
    }
    const have = phone.get('folders', id);
    set('folders', id, { ...pick(r, PHONE_COLUMNS.folders), deleted_at: null, pinned: have?.pinned ?? 0, pin_order: have?.pin_order ?? null });
    set('folder_spaces', link(id, space), { folder_id: id, space_id: space });
    live.add(id);
  }

  for (const table of CHILDREN) {
    for (const r of pull[table]) {
      const id = String(r.id);
      if (toPhone.get(String(r.space_id)) === undefined || isWaiting(table, id)) continue;
      const folder = String(r.folder_id);
      if (r.deleted_at !== null && r.deleted_at !== undefined) {
        if (phone.get(table, id)) set(table, id, null);
        continue;
      }
      if (removed.has(folder) || (!live.has(folder) && !phone.get('folders', folder))) continue; // its folder is gone
      set(table, id, pick(r, PHONE_COLUMNS[table]));
    }
  }

  const members: Member[] = pull.members.map((m) => ({
    spaceId: toPhone.get(String(m.space_id)) ?? String(m.space_id),
    userId: String(m.user_id),
    role: m.role === 'owner' ? 'owner' : 'editor',
    name: String(m.display_name ?? ''),
  }));

  return { changes: [...changes.values()], state: next, members };
}
