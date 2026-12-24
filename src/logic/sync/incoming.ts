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
 * The same idea can be live in two Spaces, each copy with words of its own. This phone shows one of them (copies.ts),
 * and takes its rows alone. When that one goes and the other was there all along, the other is taken exactly as the
 * server has it: what's unsent here has become an idea of its own by then (keep.ts), so nothing here is mixed into it.
 *
 * Pure: given the pull and the phone's rows, it returns the row changes to apply and the new sync state.
 */
import type { Row, Table } from '../../data/rows';
import { UNSORTED, type SyncTable, type View } from './outgoing';
import { copies, dead, type Shown } from './copies';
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
  /**
   * When the last of the copies this phone has heard of went live (the server's `live_since`; '' if none says). Missing
   * before the first pull that notes it.
   */
  heard?: string;
  /**
   * The other places of this person's own that an idea is live in, beside the one this phone shows (`idea\u0001space`, the
   * Space's server id). With the Space of that one gone, one deleted there is really deleted: it hadn't just moved away.
   */
  beside?: string[];
  /**
   * The copies (`idea\u0001space`, as above) this phone has sent whole and not heard of since: written just before they're
   * sent, as the answer can be lost; each goes with the pull that has it, or that hasn't its Space. That one went live is
   * no news, so it says nothing of what's become of the idea.
   */
  sent?: string[];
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

/** What's waiting, from the queue. (An idea's placements each count by themselves: which Space it's put in, or taken out of.) */
export function waitingFrom(queue: readonly { kind: string; table: string; id: string; spaceId?: string; row: Row | null }[]): Waiting {
  const out = new Map<string, Set<string> | 'all'>();
  for (const p of queue) {
    const k = `${p.table}\u0001${p.table === 'placements' ? link(p.id, p.spaceId ?? '') : p.id}`;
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
export const pick = (row: Row, cols: readonly string[]): Row => Object.fromEntries(cols.map((c) => [c, row[c] ?? (ZERO_DEFAULT.has(c) ? 0 : null)]));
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

/** Whether a copy of an idea went live (or back) after all this phone had heard of, and not by its own hand. */
export function isNews(state: SyncState): (r: Row) => boolean {
  const sent = new Set(state.sent);
  return (r) => state.heard !== undefined && String(r.live_since ?? '') > state.heard && !sent.has(`${r.id}\u0001${r.space_id}`);
}

/**
 * Whole-Budge sync, as this pull finds it. `replaced`: your unsorted Space has another id, so it was turned off and on
 * again elsewhere: off here, as if it were missing (a personal Space of yours not in the pull must never read as
 * deleted, and the new ones aren't adopted). `spaces`: the Spaces in the pull that sync here (server ids), and whether
 * each is your own.
 */
export function syncedIn(pull: Pulled, state: SyncState, whole: boolean): { replaced: boolean; on: boolean; spaces: Map<string, boolean> } {
  const had = state.spaces[UNSORTED];
  const replaced = whole && !!had && pull.spaces.some((s) => !!s.unsorted && String(s.id) !== had.server);
  const on = whole && !replaced;
  const spaces = new Map(pull.spaces.map((s) => [String(s.id), !!s.personal || !!s.unsorted] as const).filter(([, own]) => on || !own));
  return { replaced, on, spaces };
}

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
  /** Which copy of each idea in the pull this phone shows from now on. */
  shown: ReadonlyMap<string, Shown> = copies({
    folders: pull.folders, spaces: syncedIn(pull, state, whole).spaces, homes: knownHomes, full: false,
    wasOwn: (s) => Object.values(state.spaces).some((e) => e.server === s && !!e.personal),
  }).shown,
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

  const toPhone = new Map<string, string>();
  for (const [phoneId, s] of Object.entries(state.spaces)) toPhone.set(s.server, phoneId);

  const had = state.spaces[UNSORTED];
  const { replaced, on, spaces: synced } = syncedIn(pull, state, whole);

  // Spaces: the pull lists every Space you're in, whole.
  const next: SyncState = {
    cursor: pull.cursor, spaces: {}, ...(state.sharing ? { sharing: state.sharing } : {}),
    heard: pull.folders.reduce((last, r) => (String(r.live_since ?? '') > last ? String(r.live_since) : last), state.heard ?? ''),
  };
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

  /** The ideas whose row a Space here doesn't have any more, by this pull. */
  const leavesFrom = new Map(pull.folders.filter((r) => dead(r) && toPhone.has(String(r.space_id))).map((r) => [`${r.id}\u0001${r.space_id}`, String(r.deleted_at)]));

  // An idea taken out of a Space here: its link goes now; whether the idea goes too is decided once every link this
  // pull makes or takes is known (below). `home`: its row lived there (its tombstone, or its home Space gone).
  const dropped: { folder: string; space: string; home: boolean }[] = [];
  // Ideas kept with unsent work in a Space gone from the pull that was their home: they leave it too (they stay on
  // this phone, and with it on go to your own copy, never to a Space someone else is in).
  const stranded: { folder: string; space: string }[] = [];
  const dropFolder = (folderId: string, spaceId: string, home = true) => {
    if (spaceId !== UNSORTED) set('folder_spaces', link(folderId, spaceId), null);
    if (!arriving.has(folderId)) dropped.push({ folder: folderId, space: spaceId, home }); // else it lives on, moved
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
      if (!leaving.has(id) && hasWaiting(f)) {
        kept = true; // unsent work stays, in the Space (private now)
        if (home && !arriving.has(f)) stranded.push({ folder: f, space: id });
      } else dropFolder(f, id, home);
    }
    if (!kept) set('spaces', id, null);
  }

  const news = isNews(state);
  const live = new Set<string>(); // folders that exist after this pull
  const homes = new Set<string>(); // links this pull's folder rows made
  // Live rows first, so a moved folder's new link is in place before its old Space's tombstone is read.
  for (const r of [...pull.folders.filter((x) => !dead(x)), ...pull.folders.filter(dead)]) {
    const id = String(r.id);
    const space = toPhone.get(String(r.space_id));
    if (space === undefined) continue;
    const now = shown.get(id);
    const have = phone.get('folders', id);
    // The copy this phone shows is elsewhere (or only here, in none of the Spaces that sync), and isn't deleted: this one
    // went, or was left behind long ago, and that's all it says. With the Space of the copy it shows gone, no row says
    // what became of that one; but if this one went live after all that this phone had heard of, the idea came from there
    // to here, and is deleted. So is it if both were there, and now neither is.
    const at = knownHomes.get(id);
    const later = at !== undefined && !synced.has(at) && (news(r) || !!state.beside?.includes(`${id}\u0001${r.space_id}`));
    const elsewhere = at === undefined ? space !== UNSORTED && !phone.spacesOf(id).includes(space) : at !== r.space_id && !leavesFrom.has(`${id}\u0001${at}`) && !later;
    if (dead(r) && have && elsewhere) {
      set('folder_spaces', link(id, space), null);
      continue;
    }
    // (One waiting whole here is left as it is; if it moved, that goes to where it is now, so it's there here too.)
    if (isWaiting('folders', id) && !(now?.how === 'moved' && have)) continue;
    if (dead(r)) {
      if (!have) continue;
      // Deleted there while this phone has edits for it still to send: it stays, and comes back for everyone.
      if (hasWaiting(id) && !arriving.has(id)) revive.push({ table: 'folders', id });
      else dropFolder(id, space);
      continue;
    }
    // Another copy: the idea is in that Space too, but its words aren't these. (One of your own beside a shared one is
    // about to be an idea of its own, and isn't shown where others are. None is chosen (`now`) in a Space that has just
    // stopped syncing here, theirs alone on another phone and sync off on this one: its last news is taken.)
    if (now && r.space_id !== now.at && synced.get(now.at) && !synced.get(String(r.space_id))) continue;
    if ((!now || r.space_id === now.at) && !isWaiting('folders', id)) {
      set('folders', id, keep('folders', id, { ...phoneRow('folders', r), pinned: have?.pinned ?? 0, pin_order: have?.pin_order ?? null }));
    }
    if (space !== UNSORTED) {
      set('folder_spaces', link(id, space), { folder_id: id, space_id: space });
      homes.add(link(id, space));
    }
    live.add(id);
  }

  // Placements: the other Spaces an idea is in. Tombstones first, so a live one for the same link wins; and what this
  // phone still has to say about one stands.
  const placed = (on ? (pull.placements ?? []) : []).filter((pl) => !isWaiting('placements', link(String(pl.folder_id), toPhone.get(String(pl.space_id)) ?? '')));
  for (const pl of placed.filter(dead)) {
    const space = toPhone.get(String(pl.space_id));
    const f = String(pl.folder_id);
    if (space === undefined || space === UNSORTED || homes.has(link(f, space))) continue;
    if (knownHomes.get(f) === pl.space_id) continue; // it lives there: its row says when it leaves
    set('folder_spaces', link(f, space), null);
  }
  // Your own placement in a Space the idea's row just left: stale (the engine takes it back), not a way back in. Nor is
  // one in a shared Space that has another copy of it, when this phone shows your own: that one is never shown where the
  // other is. Nor one from before the idea was deleted there: someone else moved it, and couldn't take yours back (a pull
  // can bring it again, later). One made since is you, putting it there too.
  const gone = new Set(dropped.map((d) => link(d.folder, d.space)));
  const stale = (pl: Row, f: string) => {
    const server = String(pl.space_id);
    const own = synced.get(shown.get(f)?.at ?? knownHomes.get(f) ?? '');
    return synced.get(server) === false && ((own && pull.folders.some((r) => r.id === f && r.space_id === server && !dead(r)))
      || String(pl.updated_at) < (leavesFrom.get(`${f}\u0001${server}`) ?? ''));
  };
  for (const pl of placed.filter((x) => !dead(x))) {
    const space = toPhone.get(String(pl.space_id));
    const f = String(pl.folder_id);
    if (space === undefined || space === UNSORTED || !(live.has(f) || !!phone.get('folders', f)) || gone.has(link(f, space)) || stale(pl, f)) continue;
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

  // Where each idea lives on the server: the copy this phone shows (copies.ts), else where this phone knows it lives. A
  // line (or its tombstone) in any other Space is another copy's, or an old one left behind when the idea moved: never
  // taken.
  // A line's tombstone is taken only where this phone knows the idea lives, and never from a Space the idea itself
  // leaves in this pull: then the idea decides (it goes with its lines, or stays here with them — dropFolder).
  const liveAt = new Map([...shown].map(([f, { at }]) => [f, at]));
  const since = new Map(pull.folders.filter((r) => !dead(r) && liveAt.get(String(r.id)) === r.space_id).map((r) => [String(r.id), String(r.live_since ?? '')]));
  // An idea that moved between two Spaces this phone syncs, in this pull (it follows the move): its lines' tombstones
  // in the Space it left still count (a line deleted there before the move) — but not one for a line that arrives live
  // in the new home in this same pull (moved along with it).
  // Nor one from another Space than this phone has it in, if where it is now isn't in this pull, or was before that; nor
  // any, of an idea taken out of every Space that syncs here ('' in `shown`): it's only on this phone.
  // (A copy that doesn't say since when it's been live is from before the server did: it was there before. Only of two
  // that are both this person's own can lines of the other be here, so there they go.)
  const cameAlong = new Set<string>();
  for (const table of CHILDREN) {
    for (const r of pull[table]) if (!dead(r) && liveAt.get(String(r.folder_id)) === String(r.space_id)) cameAlong.add(`${table}\u0001${r.id}`);
  }
  // Another copy, there all along: the server sent it whole, so what else is here belonged to the one that's gone.
  for (const [f, { how }] of shown) {
    if (how !== 'other') continue;
    for (const { table, row } of phone.childrenOf(f)) if (!cameAlong.has(`${table}\u0001${row.id}`) && !held(table, String(row.id))) set(table, String(row.id), null);
  }
  for (const table of CHILDREN) {
    for (const r of pull[table]) {
      const id = String(r.id);
      if (toPhone.get(String(r.space_id)) === undefined || isWaiting(table, id)) continue;
      const folder = String(r.folder_id);
      const at = liveAt.get(folder) ?? knownHomes.get(folder);
      const from = since.get(folder);
      const lived = knownHomes.get(folder) ?? String(r.space_id);
      const after = lived !== r.space_id && (from === undefined || (from < String(r.deleted_at) && !(from === '' && synced.get(lived) && synced.get(String(r.space_id)))));
      const followed = dead(r) && !!liveAt.get(folder) && leavesFrom.has(`${folder}\u0001${r.space_id}`) && !cameAlong.has(`${table}\u0001${id}`) && !after;
      if (at !== undefined && at !== String(r.space_id) && !followed) continue;
      if (dead(r) && !followed && leavesFrom.has(`${folder}\u0001${r.space_id}`)) continue;
      // Home unknown: only if the idea is in that Space on this phone (it may have left it in an earlier pull).
      const sp = toPhone.get(String(r.space_id))!;
      if (at === undefined && sp !== UNSORTED && phone.get('folders', folder) && !phone.spacesOf(folder).includes(sp)) continue;
      if (dead(r)) {
        if (!phone.get(table, id)) continue;
        if (revive.some((x) => x.table === 'folders' && x.id === folder)) continue; // comes back with its folder
        if (!held(table, id)) set(table, id, null);
        else if (!followed) revive.push({ table, id }); // (what follows a move finds it gone there, and sends it whole)
        continue;
      }
      if (removed.has(folder) || (!live.has(folder) && !phone.get('folders', folder))) continue; // its folder is gone
      set(table, id, keep(table, id, phoneRow(table, r)));
    }
  }

  // Left behind: the idea's row left a Space here (its tombstone applied, or its home Space gone), and it stays.
  const departed = [...dropped.filter((d) => d.home && !removed.has(d.folder)).map(({ folder, space }) => ({ folder, space })), ...stranded];

  const beside = new Set(on ? state.beside : []);
  for (const [f, { at, how }] of shown) {
    const was = knownHomes.get(f);
    if (how === 'same' && was !== undefined && was !== at && synced.get(was) && synced.get(at)) beside.add(`${f}\u0001${was}`); // (that one stays, too)
  }
  for (const r of pull.folders) {
    const at = shown.get(String(r.id))?.at;
    if (!dead(r) && at !== r.space_id && synced.get(String(r.space_id)) && synced.get(at ?? '')) beside.add(`${r.id}\u0001${r.space_id}`);
    else beside.delete(`${r.id}\u0001${r.space_id}`);
  }
  if (beside.size) next.beside = [...beside];
  const [came, there] = [new Set(pull.folders.map((r) => `${r.id}\u0001${r.space_id}`)), new Set(pull.spaces.map((s) => String(s.id)))];
  const sent = (state.sent ?? []).filter((x) => !came.has(x) && there.has(x.split('\u0001')[1]));
  if (sent.length) next.sent = sent;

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
