/**
 * Budge 2 — what the server's changes do to this phone (shared Spaces, Phase 8).
 *
 * The server makes a shared Space's id; the phone keeps its own, and SyncState remembers which is which (a Space
 * someone else shared arrives with the server's id as its phone id too, unless another Space here already has that id;
 * one of your own kept on the server, with the phone id it was made from). Fields this phone still has waiting to send
 * keep the phone's values (the rest of the row takes the server's): the phone's edit reaches the server right after,
 * and wins there. A row waiting whole (new, or deleted, here) is left as it is. Deletes arrive as tombstones. A Space
 * that's no longer in the pull was left, or stopped being shared: it goes from this phone — unless this phone shared
 * it, then it simply becomes private again — and so do folders this phone still had edits waiting to send for (removed
 * while offline: their work isn't lost). Pins and a Space's place in the bar stay this phone's own.
 *
 * Whole-Budge sync: a pulled Space with `personal` is one of this person's own Spaces kept on the server (SyncState
 * remembers it, and it follows the server's flag on every pull); the one with `unsorted` is the hidden Space for ideas
 * in no Space, `UNSORTED` here, which has no Space row and no folder_spaces links on the phone. `placements` say which
 * other Spaces an idea is in (one link each; a tombstone unlinks, but never an idea's home in the same pull). A personal
 * Space gone from the pull is removed from the phone (its ideas stay, just in no Space) while unsorted is still there;
 * with unsorted gone too, it was turned off elsewhere (`wholeOff`): everything stays and the entries go. So it was if
 * unsorted comes back with another id (turned off and on again elsewhere).
 *
 * An idea taken out of a Space (its tombstone, or the Space gone) goes from the phone unless it's still in another of
 * its Spaces here: with whole-Budge sync on, as its links stand after this pull — a delete on another phone of yours
 * tombstones its placements in the same push, so it goes; someone else's delete leaves the Spaces you added it to.
 *
 * A line, schedule or point is taken only from its idea's home on the server (the idea's live row in the same pull,
 * else `knownHomes`): a move leaves the old home's copies behind, and they must never win. Its tombstone, never from a
 * Space the idea itself leaves in the same pull (then the idea decides), nor, with the home unknown, from a Space the
 * idea isn't in on this phone — except when the idea moved, in the same pull, to another Space this phone syncs: then
 * the old Space's tombstones count (a line deleted before the move), but not for a line that arrived live with it.
 *
 * The same idea can be live in two Spaces, each copy with words of its own, and the phone shows one. When that one goes,
 * the server sends the other whole in the same pull, and the phone takes it, with unsent work or without. Of the copy
 * that goes, only what's unsent goes along: a line, time or check-in made here, or deleted here and had back
 * (`revive`), and the fields changed here (kept as above; the queue finds the row its Space no longer has, and sends it
 * where the idea lives now). Never the whole idea, which would put the words of the copy that goes over those of the one
 * that stays. A line deleted here in the copy that goes comes back if the one that stays has it: the delete was of the
 * other one's words.
 *
 * Pure: given the pull and the phone's rows, it returns the row changes to apply and the new sync state.
 */
import type { Row, Table } from '../../data/rows';
import { UNSORTED, type SyncTable, type View } from './outgoing';
import { colorForGravity, gravityForColor } from '../folder/urgency';

export interface SyncState {
  /** The pull cursor ('0' before the first pull). */
  cursor: string;
  /** Phone Space id → its server id, and whether this person owns it. */
  spaces: Record<string, { server: string; owner: boolean; personal?: true }>;
  /**
   * A Space this phone was sharing when it last heard nothing back, and the tag it gave it: if the server made it
   * anyway, the Space with that tag is this one (not a new one).
   */
  sharing?: { space: string; ref: string };
}
export const EMPTY_SYNC: SyncState = { cursor: '0', spaces: {} };

/** A synced Space someone else is (or can be) in: one that syncs and isn't this person's own kept on the server. */
export function sharedWithOthers(entry: SyncState['spaces'][string] | undefined): boolean {
  return !!entry && !entry.personal;
}

export interface Member { spaceId: string; userId: string; role: 'owner' | 'editor'; name: string }

export interface Pulled {
  cursor: string;
  spaces: Row[];
  members: Row[];
  folders: Row[];
  blocks: Row[];
  schedules: Row[];
  occurrences: Row[];
  /** This person's own placements (missing from an older server). */
  placements?: Row[];
}

export interface Change { table: Table; key: string; row: Row | null }

/** Rows with writes still queued here: the fields waiting, or 'all' (new or deleted here). */
export type Waiting = ReadonlyMap<string, ReadonlySet<string> | 'all'>;

/** What's waiting, from the queue. */
export function waitingFrom(queue: readonly { kind: string; table: string; id: string; row: Row | null }[]): Waiting {
  const out = new Map<string, Set<string> | 'all'>();
  for (const p of queue) {
    const k = `${p.table}\u0001${p.id}`;
    const had = out.get(k);
    if (had === 'all') continue;
    if (p.kind !== 'patch' || !p.row) out.set(k, 'all');
    else out.set(k, new Set([...(had ?? []), ...Object.keys(p.row)]));
  }
  return out;
}

/** The phone's columns for each synced table (the server adds space_id and who/when; it's dropped here). */
export const PHONE_COLUMNS: Record<Exclude<SyncTable, 'spaces'>, readonly string[]> = {
  folders: ['id', 'title', 'color', 'symbol', 'gravity', 'created_at', 'touched_at', 'completed_at', 'kind', 'notes_custom'],
  blocks: ['id', 'folder_id', 'kind', 'body', 'checked', 'position', 'created_at', 'edited_at', 'pinned'],
  schedules: ['id', 'folder_id', 'recur', 'days', 'date', 'start_minute', 'duration_minutes', 'travel_minutes', 'travel_source', 'assigned_to', 'block_id'],
  occurrences: ['id', 'folder_id', 'schedule_id', 'date', 'start_minute', 'duration_minutes', 'origin', 'status', 'completed_at', 'recovery_choice', 'assigned_to'],
};
export const CHILDREN = ['blocks', 'schedules', 'occurrences'] as const;

/** Integer columns that are never null here: a row from an older phone, without them, gets 0. */
const ZERO_DEFAULT: ReadonlySet<string> = new Set(['pinned', 'notes_custom']);
const pick = (row: Row, cols: readonly string[]): Row => Object.fromEntries(cols.map((c) => [c, row[c] ?? (ZERO_DEFAULT.has(c) ? 0 : null)]));
/**
 * One urgency on a pulled folder: its gravity when that's one of the five, else the urgency its color stands for; the
 * color is always that urgency's (or null). The server, and older phones, can still hold an old color or a violet.
 */
function oneUrgency(row: Row): Row {
  const n = row.gravity === null || row.gravity === undefined ? NaN : Number(row.gravity);
  const g = colorForGravity(n) !== null ? n : gravityForColor(typeof row.color === 'string' ? row.color : null);
  return { ...row, gravity: g, color: colorForGravity(g) };
}
/** A server row as the phone keeps it, but for an idea's pin. */
export const phoneRow = (table: keyof typeof PHONE_COLUMNS, row: Row): Row =>
  table === 'folders' ? { ...oneUrgency(pick(row, PHONE_COLUMNS.folders)), deleted_at: null } : pick(row, PHONE_COLUMNS[table]);
const link = (folderId: string, spaceId: string) => `${folderId}\u0000${spaceId}`;

export function incoming(
  pull: Pulled,
  phone: View & { foldersIn(spaceId: string): readonly string[] },
  state: SyncState,
  me: string,
  /** `${table}\u0001${id}` → the fields still waiting to be sent, or 'all'. */
  waiting: Waiting,
  nextSpacePosition: number,
  /** Spaces this phone just left itself: they go, even with edits still waiting. */
  leaving: ReadonlySet<string> = new Set(),
  /** Whole-Budge sync is on here. Off: personal and unsorted Spaces and placements are ignored, as if not pulled. */
  whole = false,
  /** Folder id → the server id of the Space it lives in, as this phone knows it (lines are taken only from there). */
  knownHomes: ReadonlyMap<string, string> = new Map(),
): {
  changes: Change[];
  state: SyncState;
  members: Member[];
  revive: { table: SyncTable; id: string }[];
  wholeOff: boolean;
  /**
   * Ideas whose row this pull really took out of a Space here (a tombstone applied, not one skipped for work still
   * waiting, nor revived; or the Space it lived in gone from the pull, kept there for unsent work too) that stay on
   * this phone (in other Spaces, or that one, private now), and didn't arrive in another Space this phone syncs: left
   * behind (moved somewhere this phone can't see, taken out, or its Space deleted or left). The phone Space each left.
   */
  departed: { folder: string; space: string }[];
} {
  const revive: { table: SyncTable; id: string }[] = [];
  const changes = new Map<string, Change>();
  const set = (table: Table, key: string, row: Row | null) => changes.set(`${table}\u0001${key}`, { table, key, row });
  const held = (table: string, id: string) => waiting.get(`${table}\u0001${id}`);
  const isWaiting = (table: string, id: string) => held(table, id) === 'all';
  /** The server's row with this phone's waiting fields kept. */
  const keep = (table: string, id: string, row: Row): Row => {
    const fields = held(table, id);
    const mine = phone.get(table as Table, id);
    if (!fields || fields === 'all' || !mine) return row;
    const out = { ...row };
    for (const f of fields) if (f in out) out[f] = mine[f];
    return out;
  };
  const removed = new Set<string>(); // folders this pull takes off the phone
  const dead = (r: Row) => r.deleted_at !== null && r.deleted_at !== undefined;

  const toPhone = new Map<string, string>();
  for (const [phoneId, s] of Object.entries(state.spaces)) toPhone.set(s.server, phoneId);

  // Your unsorted Space with another id: it was turned off and on again elsewhere — off here, as if it were missing (a
  // personal Space of yours not in the pull must never read as deleted, and the new ones aren't adopted).
  const had = state.spaces[UNSORTED];
  const replaced = whole && !!had && pull.spaces.some((s) => !!s.unsorted && String(s.id) !== had.server);
  const on = whole && !replaced;

  // Spaces: the pull lists every Space you're in, whole.
  const next: SyncState = { cursor: pull.cursor, spaces: {}, ...(state.sharing ? { sharing: state.sharing } : {}) };
  /** A phone id no other server Space has here (a Space of this phone's that isn't linked yet is free to take). */
  const free = (id: string) => id !== UNSORTED && !next.spaces[id] && !state.spaces[id];
  /**
   * The phone id for a server Space this phone hasn't linked yet. One of your own made by whole-Budge sync carries the
   * phone id it was made from (client_ref): with it on, that's this phone's own Space if it's here and not linked
   * (turned off and on again, or its answer was lost), else the id it takes here — the same on every phone of yours,
   * so turning off and on again never makes a second copy. Otherwise the server's id, as before. Never an id another
   * Space here already has (it would take that Space's place): then a new one.
   */
  const phoneId = (s: Row, server: string): string => {
    const ref = typeof s.client_ref === 'string' ? s.client_ref : '';
    if (on && ref && s.owner_id === me && free(ref) && (!!s.personal || !!phone.get('spaces', ref))) return ref;
    if (free(server)) return server;
    let n = 2;
    while (!free(`${server}.${n}`) || phone.get('spaces', `${server}.${n}`)) n++;
    return `${server}.${n}`;
  };
  let position = nextSpacePosition;
  if (!on) for (const [id, e] of Object.entries(state.spaces)) if (e.personal) next.spaces[id] = e; // leftovers: untouched
  for (const s of pull.spaces) {
    if (!on && (!!s.personal || !!s.unsorted)) continue;
    const server = String(s.id);
    let id = toPhone.get(server);
    const lost = next.sharing;
    if (id === undefined && lost && s.client_ref === lost.ref && s.owner_id === me && phone.get('spaces', lost.space) && !state.spaces[lost.space]) {
      id = lost.space; // the share whose answer was lost
      delete next.sharing;
    }
    if (!!s.unsorted) {
      toPhone.set(server, UNSORTED);
      next.spaces[UNSORTED] = { server, owner: true, personal: true };
      continue; // no Space row on the phone
    }
    id ??= phoneId(s, server);
    toPhone.set(server, id);
    next.spaces[id] = { server, owner: s.owner_id === me, ...(!!s.personal ? { personal: true as const } : {}) };
    if (isWaiting('spaces', id)) continue;
    const have = phone.get('spaces', id);
    set('spaces', id, keep('spaces', id, { id, name: s.name, color: s.color, symbol: s.symbol ?? null, position: have ? have.position : position++ }));
  }

  // Folders this pull has live in a Space here: a tombstone for one of them elsewhere (it moved) only unlinks it there,
  // whatever order the server listed them in (fourth review, 2026-10-20).
  const arriving = new Set(
    pull.folders.filter((r) => (r.deleted_at === null || r.deleted_at === undefined) && toPhone.has(String(r.space_id))).map((r) => String(r.id)),
  );

  // An idea taken out of a Space here: its link goes now; whether the idea goes too is decided once every link this
  // pull makes or takes is known (below). `home`: its row lived there (its tombstone, or its home Space gone).
  const dropped: { folder: string; space: string; home: boolean }[] = [];
  // Ideas kept with unsent work in a Space gone from the pull that was their home: they leave it too (they stay on
  // this phone, and with it on go to your own copy, never to a Space someone else is in).
  const stranded: { folder: string; space: string }[] = [];
  const swapped = new Set<string>(); // ideas whose copy here goes while another arrives
  const dropFolder = (folderId: string, spaceId: string, home = true) => {
    if (spaceId !== UNSORTED) set('folder_spaces', link(folderId, spaceId), null);
    if (!arriving.has(folderId)) {
      dropped.push({ folder: folderId, space: spaceId, home });
      return;
    }
    // It lives on, moved, or in the copy that stays: that one is taken, and what's new here in this one goes along.
    swapped.add(folderId);
    const into = pull.folders.find((r) => r.id === folderId && !dead(r) && toPhone.has(String(r.space_id)))!.space_id;
    for (const { table, row } of phone.childrenOf(folderId)) {
      if (!isWaiting(table, String(row.id))) continue;
      revive.push({ table, id: String(row.id) });
      // A check-in for a time that isn't there goes without it (the server would refuse the check-in).
      const time = row.schedule_id;
      if (typeof time !== 'string' || isWaiting('schedules', time)) continue;
      if (!pull.schedules.some((t) => t.id === time && t.space_id === into)) set(table, String(row.id), { ...row, schedule_id: null });
    }
  };

  // Spaces gone from the pull: left, removed, or no longer shared.
  const hasWaiting = (f: string) => !!held('folders', f) || phone.childrenOf(f).some((ch) => !!held(ch.table, String(ch.row.id)));
  for (const [id, s] of Object.entries(state.spaces)) {
    if (next.spaces[id]) continue;
    if (s.owner && s.personal && next.spaces[UNSORTED]) {
      // a personal Space removed elsewhere: it goes, its ideas stay (in no Space, or their others)
      for (const f of phone.foldersIn(id)) set('folder_spaces', link(f, id), null);
      set('spaces', id, null);
      continue;
    }
    if (s.owner) continue; // you shared it: it stays on your phone, private again
    let kept = false;
    for (const f of phone.foldersIn(id)) {
      // Its home, as far as this phone knows (unknown: as if here, as before).
      const home = (knownHomes.get(f) ?? s.server) === s.server;
      if (!leaving.has(id) && hasWaiting(f) && !arriving.has(f)) {
        kept = true; // unsent work stays, in the Space (private now)
        if (home) stranded.push({ folder: f, space: id });
      } else dropFolder(f, id, home);
    }
    if (!kept) set('spaces', id, null);
  }

  const live = new Set<string>(); // folders that exist after this pull
  const homes = new Set<string>(); // links this pull's folder rows made
  // Live rows first, so a moved folder's new link is in place before its old Space's tombstone is read.
  for (const r of [...pull.folders.filter((x) => !dead(x)), ...pull.folders.filter(dead)]) {
    const id = String(r.id);
    const space = toPhone.get(String(r.space_id));
    if (space === undefined || isWaiting('folders', id)) continue;
    if (r.deleted_at !== null && r.deleted_at !== undefined) {
      if (!phone.get('folders', id)) continue;
      // Deleted there while this phone has edits for it still to send: it stays, and comes back for everyone (unless
      // another copy of it is live: sent whole, this one would replace what that one says).
      if (hasWaiting(id) && !arriving.has(id)) revive.push({ table: 'folders', id });
      else dropFolder(id, space);
      continue;
    }
    const have = phone.get('folders', id);
    set('folders', id, keep('folders', id, { ...phoneRow('folders', r), pinned: have?.pinned ?? 0, pin_order: have?.pin_order ?? null }));
    if (space !== UNSORTED) {
      set('folder_spaces', link(id, space), { folder_id: id, space_id: space });
      homes.add(link(id, space));
    }
    live.add(id);
  }

  // Placements: the other Spaces an idea is in. Tombstones first, so a live one for the same link wins.
  const placed = on ? (pull.placements ?? []) : [];
  for (const pl of placed.filter(dead)) {
    const space = toPhone.get(String(pl.space_id));
    const f = String(pl.folder_id);
    if (space === undefined || space === UNSORTED || homes.has(link(f, space))) continue;
    set('folder_spaces', link(f, space), null);
  }
  // Your own placement in a Space the idea's row just left: stale (the engine takes it back), not a way back in.
  const gone = new Set(dropped.map((d) => link(d.folder, d.space)));
  for (const pl of placed.filter((x) => !dead(x))) {
    const space = toPhone.get(String(pl.space_id));
    const f = String(pl.folder_id);
    if (space === undefined || space === UNSORTED || !(live.has(f) || !!phone.get('folders', f)) || gone.has(link(f, space))) continue;
    set('folder_spaces', link(f, space), { folder_id: f, space_id: space });
  }

  // Each idea taken out of a Space goes from the phone, lines and all, unless it's still in one of its Spaces here — with
  // it on, only from its home (one held elsewhere, in unsorted say, stays: removing it here would leave its server copy
  // to come back on a fresh phone), and by its links after this pull (your own delete takes its placements with it, in
  // the same push, so an idea in two of your Spaces goes; someone else's delete leaves the Spaces you added it to); off,
  // by its links before.
  const linked = new Map<string, Set<string>>(); // folder → its Spaces after this pull (those of a dropped idea)
  for (const d of dropped) linked.set(d.folder, new Set(phone.spacesOf(d.folder)));
  for (const c of changes.values()) {
    if (c.table !== 'folder_spaces') continue;
    const [f, sp] = c.key.split('\u0000');
    if (c.row) linked.get(f)?.add(sp);
    else linked.get(f)?.delete(sp);
  }
  for (const d of dropped) {
    if (removed.has(d.folder) || (on && !d.home)) continue;
    if (on ? linked.get(d.folder)!.size > 0 : phone.spacesOf(d.folder).some((s) => s !== d.space)) continue;
    removed.add(d.folder);
    set('folders', d.folder, null);
    for (const ch of phone.childrenOf(d.folder)) set(ch.table, String(ch.row.id), null);
  }

  // Where each idea lives on the server: its live row in this pull, else where this phone knows it lives. A line (or
  // its tombstone) in any other Space is an old copy left behind when the idea moved: never taken.
  // A line's tombstone is taken only where this phone knows the idea lives, and never from a Space the idea itself
  // leaves in this pull: then the idea decides (it goes with its lines, or stays here with them — dropFolder).
  const liveAt = new Map<string, string>();
  const leavesFrom = new Set<string>();
  for (const r of pull.folders) {
    if (!toPhone.has(String(r.space_id))) continue;
    if (r.deleted_at === null || r.deleted_at === undefined) liveAt.set(String(r.id), String(r.space_id));
    else leavesFrom.add(`${r.id}\u0001${r.space_id}`);
  }
  // An idea that moved between two Spaces this phone syncs, in this pull (it follows the move): its lines' tombstones
  // in the Space it left still count (a line deleted there before the move) — but not one for a line that arrives live
  // in the new home in this same pull (moved along with it).
  const cameAlong = new Set<string>();
  for (const table of CHILDREN) {
    for (const r of pull[table]) if (!dead(r) && liveAt.get(String(r.folder_id)) === String(r.space_id)) cameAlong.add(`${table}\u0001${r.id}`);
  }
  for (const table of CHILDREN) {
    for (const r of pull[table]) {
      const id = String(r.id);
      const folder = String(r.folder_id);
      if (toPhone.get(String(r.space_id)) === undefined) continue;
      // One deleted here, unsent, in a copy that goes isn't deleted in the one that stays: that has its own words.
      if (isWaiting(table, id) && !(swapped.has(folder) && !phone.get(table, id))) continue;
      const at = liveAt.get(folder) ?? knownHomes.get(folder);
      const followed = dead(r) && liveAt.has(folder) && leavesFrom.has(`${folder}\u0001${r.space_id}`) && !cameAlong.has(`${table}\u0001${id}`);
      if (at !== undefined && at !== String(r.space_id) && !followed) continue;
      if (dead(r) && !followed) {
        if (leavesFrom.has(`${folder}\u0001${r.space_id}`)) continue;
        // Home unknown: only if the idea is in that Space on this phone (it may have left it in an earlier pull).
        const sp = toPhone.get(String(r.space_id));
        if (at === undefined && sp !== UNSORTED && !phone.spacesOf(folder).includes(sp!)) continue;
      }
      if (r.deleted_at !== null && r.deleted_at !== undefined) {
        if (!phone.get(table, id)) continue;
        if (revive.some((x) => x.table === 'folders' && x.id === folder)) continue; // comes back with its folder
        if (held(table, id)) revive.push({ table, id });
        else set(table, id, null);
        continue;
      }
      if (removed.has(folder) || (!live.has(folder) && !phone.get('folders', folder))) continue; // its folder is gone
      set(table, id, keep(table, id, phoneRow(table, r)));
    }
  }

  // Left behind: the idea's row left a Space here (its tombstone applied, or its home Space gone), and it stays.
  const departed = [...dropped.filter((d) => d.home && !removed.has(d.folder)).map(({ folder, space }) => ({ folder, space })), ...stranded];

  const wholeOff = replaced || (!!had && !next.spaces[UNSORTED]);
  if (wholeOff) for (const [id, e] of Object.entries(next.spaces)) if (e.personal) delete next.spaces[id];

  const members: Member[] = pull.members.map((m) => ({
    spaceId: toPhone.get(String(m.space_id)) ?? String(m.space_id),
    userId: String(m.user_id),
    role: m.role === 'owner' ? 'owner' : 'editor',
    name: String(m.display_name ?? ''),
  }));

  return { changes: [...changes.values()], state: next, members, revive, wholeOff, departed };
}
