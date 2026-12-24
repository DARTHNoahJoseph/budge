/**
 * Budge 2 — shared-Space sync (Phase 8): pulls what changed, then sends what's queued.
 *
 * The phone answers first, always (Q1): every edit is saved and queued on the phone in one transaction; this only
 * moves the queue to the server and the server's changes back. Nothing here blocks the screen, and a failure leaves
 * everything queued for next time (Q4: nothing is lost). Only Spaces this person shared or joined ever sync.
 *
 * Pull comes first, so a Space this person was removed from while offline is seen before their queued edits are
 * refused — and the folders those edits were for stay on the phone (incoming.ts). Edits still queued during a pull
 * keep the phone's version; they're sent right after and win on the server.
 *
 * The network is behind `Remote` so this can be tested without one (src/sync/remote.ts is Supabase's).
 *
 * Whole-Budge sync (opt-in, `WHOLE_KEY`): every Space of this person's goes up as an owner-only "personal" server
 * Space, and ideas in no Space go to one hidden unsorted Space (`UNSORTED`); its parts are in whole.ts. With it off,
 * nothing here differs from before.
 */
import type { Row, Table } from '../data/rows';
import type { Pending, Store } from '../data/store';
import { newId } from '../data/ids';
import {
  homeSpace, homesAfter, isRestamp, ORDER, outgoing, rehome, serverRow, UNSORTED,
  type Homes, type Push, type PushTable, type SharedMap, type SyncTable, type View,
} from '../logic/sync/outgoing';
import { dead } from '../logic/sync/copies';
import { changed, halfway, setAside } from '../logic/sync/keep';
import { incoming, waitingFrom, type Member, type Pulled, type SyncState } from '../logic/sync/incoming';
import { nextHomes } from '../logic/sync/homes';
import {
  fitName, HAD_KEY, homesKv, ME_KEY, MEMBERS_KEY, personalOf, readHad, readHomes, readMembers, readState, sharedMap, SYNC_KEY,
} from './state';
import { APART_KEY, createWhole, wholeOn, WHOLE_KEY, WHOLE_SWEEP_KEY, WHOLE_TODO_KEY } from './whole';

export {
  HOMES_KEY, isPermanent, ME_KEY, MEMBERS_KEY, personalOf, readHomes, readMembers, readState, sharedMap, SPACE_NAME_MAX, SYNC_KEY,
} from './state';
export { deleteEverything, replaceEverything, wholeOn, WHOLE_KEY, WHOLE_SWEEP_KEY, WHOLE_TODO_KEY } from './whole';

/**
 * The store's outgoing hook: what each action sends, and where its folders now live — saved with the action.
 * `personal`: which of the synced Spaces are this person's own (whole-Budge sync), not shared with anyone.
 */
export function syncHook(shared: () => SharedMap, personal: () => ReadonlySet<string> = () => new Set()) {
  return (changed: { table: Table; key: string }[], before: View, after: View, kv: Record<string, string>) => {
    const map = shared();
    if (!map.size) return { pushes: [] };
    const homes = readHomes(kv);
    const pushes = outgoing(changed, before, after, map, homes, personal());
    if (!pushes.some((p) => p.table === 'folders' && p.kind !== 'patch')) return { pushes };
    const next = homesAfter(homes, pushes);
    // Where one deleted here lived is remembered till the next pull: an Undo puts it back there, not over another copy.
    for (const p of pushes) if (p.table === 'folders' && p.kind === 'tombstone' && !after.get('folders', p.id)) next.set(p.id, p.spaceId);
    return { pushes, kv: homesKv(next) };
  };
}

export type ContentTable = Exclude<SyncTable, 'spaces'>;
const CONTENT: readonly PushTable[] = ['folders', 'blocks', 'schedules', 'occurrences'];

/** A placement as the server keys it: this person's link from an idea to a Space (server id). */
export type PlacementKey = { space_id: string; folder_id: string };

/**
 * One write in a batch (push_batch on the server, supabase/migrations/20261221000001_whole_followups.sql):
 * - `upsert`: insert rows, or overwrite the keys each one has (each carries its server space_id);
 * - `patch`: change only these fields of one row, while it's live (its result counts 0 if the server doesn't have it);
 * - `tombstone`: mark rows deleted;
 * - `space`: a Space's name, color and symbol;
 * - `place`: this person's placements, made or back after a tombstone;
 * - `restamp`: this person's placements stamped again, only those still live (never made, never brought back);
 * - `unplace`: these ideas' placements in these Spaces (each idea's in each Space) marked deleted.
 */
export type BatchOp =
  | { op: 'upsert'; table: ContentTable; rows: Row[] }
  | { op: 'patch'; table: ContentTable; space_id: string; id: string; fields: Row }
  | { op: 'tombstone'; table: ContentTable; space_id: string; ids: string[] }
  | { op: 'space'; id: string; fields: Row }
  | { op: 'place' | 'restamp'; rows: PlacementKey[] }
  | { op: 'unplace'; space_ids: string[]; folder_ids: string[] };

/**
 * What the server did with one op. Done: `count` is how many rows a single update changed; `refused`, the indexes of
 * the rows of an upsert or place it tried one by one and refused. Not done: refused for good, with the error's code.
 */
export type BatchResult = { ok: true; count?: number; refused?: number[] } | { ok: false; code: string };

export interface Remote {
  /** The signed-in person's id, or null. */
  me(): string | null;
  /** Everything that changed in every Space you're in since the cursor, your own included (pull_whole). */
  pull(cursor: string): Promise<Pulled>;
  /**
   * One batch of writes, applied in order in one transaction: another phone's pull sees all of it or none of it.
   * Resolves one result per op; a write the server refuses for good comes back refused, alone. If it rejects, none of
   * the batch landed.
   */
  pushBatch(ops: BatchOp[]): Promise<BatchResult[]>;
  /** `client_ref`: the phone's tag for finding it after a lost answer. `unsorted` is refused (23505) if there's one. */
  createSpace(fields: { name: string; color: string; symbol: string | null; client_ref?: string; personal?: boolean; unsorted?: boolean }): Promise<string>;
  /**
   * Whole-Budge sync: a shared Space of yours becomes yours alone again (only the owner, and never with anyone else in
   * it). A Space's name, color and symbol go up in a batch.
   */
  updateSpace(id: string, fields: { personal: true }): Promise<void>;
  /**
   * Owner only: one of your own Spaces kept on the server stops being personal, to be shared — what was deleted in it
   * is blanked first, so whoever joins gets none of it (share_personal).
   */
  sharePersonal(id: string): Promise<void>;
  /** Owner only: stop sharing (everyone else's copy goes). */
  deleteSpace(id: string): Promise<void>;
  /** Owner only: everyone else leaves this Space (their placements in it go too). */
  removeOthers(spaceId: string): Promise<void>;
  /** Deletes this person's server copy in one step: every placement and every personal Space (unsorted too). */
  disableWhole(): Promise<void>;
  invite(spaceId: string): Promise<string>;
  join(code: string, name: string): Promise<string>;
  leave(spaceId: string): Promise<void>;
}

/**
 * Folds one row's queued writes into the one that has the same effect: a whole row with later patches merged in, the
 * latest tombstone, or the patches merged. A re-stamp only keeps a live placement live, so it never takes the place of
 * a placement or a tombstone queued for the same link (that would undo a removal, or drop an add); a later one takes
 * its place.
 */
export function fold(items: readonly Pending[]): Map<string, Push> {
  const out = new Map<string, Push>();
  for (const p of items) {
    const key = `${p.table}\u0001${p.spaceId}\u0001${p.id}`;
    const had = out.get(key);
    if (had && isRestamp(p)) continue;
    if (p.kind !== 'patch' || !had || had.kind === 'tombstone') out.set(key, p.kind === 'patch' && had?.kind === 'tombstone' ? had : p);
    else out.set(key, { ...had, row: { ...had.row, ...p.row } });
  }
  return out;
}

/** The folders in any Space of either state (the ones whose home could change between them). */
function allFolders(view: View & { foldersIn(spaceId: string): readonly string[] }, a: SyncState, b: SyncState): string[] {
  const out = new Set<string>();
  for (const sp of new Set([...Object.keys(a.spaces), ...Object.keys(b.spaces)])) for (const f of view.foldersIn(sp)) out.add(f);
  return [...out];
}

/**
 * Rows deleted there that this phone still had edits for: sent whole again (a folder with everything in it). `own`: the
 * edit was made to a copy in a Space of this person's own, so it never goes to one that others are in.
 */
function revived(view: View, rows: { table: SyncTable; id: string; own?: boolean }[], shared: SharedMap, homes: Homes, personal: ReadonlySet<string>): Push[] {
  const out: Push[] = [];
  for (const { table, id, own } of rows) {
    const row = view.get(table, id);
    if (!row) continue;
    const f = String(table === 'folders' ? row.id : row.folder_id);
    // (It goes where the idea is there, in none, say, though it's put in a Space by now: a line is refused anywhere else.)
    const at = homes.get(f);
    const home = at !== undefined && shared.has(at) ? at : homeSpace(view.spacesOf(f), shared, at, personal, new Set());
    if (home === null || (own && !personal.has(home))) continue;
    out.push({ kind: 'whole', table, id, spaceId: home, row: serverRow(table, row, view) });
    if (table === 'folders') for (const ch of view.childrenOf(f)) out.push({ kind: 'whole', table: ch.table, id: String(ch.row.id), spaceId: home, row: serverRow(ch.table, ch.row, view) });
  }
  return out;
}

/** A Space's fields as the server takes them. */
function spaceFields(row: Row): Row {
  return typeof row.name === 'string' ? { ...row, name: fitName(row.name) } : row;
}

/** A random tag for a Space being shared. */
function newRef(): string {
  let r = '';
  for (let i = 0; i < 24; i++) r += Math.floor(Math.random() * 36).toString(36);
  return r;
}

export interface Sync {
  /** Pull, then send. Resolves false if it couldn't reach the server (everything stays queued). */
  now(): Promise<boolean>;
  /** Shares one of this phone's Spaces; returns an invite code. */
  share(spaceId: string): Promise<string>;
  /** Another invite for a Space this person owns. */
  invite(spaceId: string): Promise<string>;
  /** Joins with an invite code; returns the phone id of the Space. */
  join(code: string, name: string): Promise<string>;
  /** Leaves a Space someone else shared (it goes from this phone), or, for the owner, stops sharing it (it stays). */
  leave(spaceId: string): Promise<void>;
  /**
   * Whole-Budge sync on: a backup on the phone first, then everything here goes up with the following syncs (it
   * doesn't wait for them to finish). Throws 'not signed in' without an account.
   */
  enableWhole(): Promise<void>;
  /** Whole-Budge sync off: deletes the server copy (one call; throws if it fails, still on). Nothing here is deleted. */
  disableWhole(): Promise<void>;
}

export function createSync(
  store: Store,
  remote: Remote,
  onShared: (shared: SharedMap, personal: ReadonlySet<string>) => void,
  opts: { backup?: () => void } = {},
): Sync {
  let running: Promise<boolean> | null = null;
  let queued: Promise<boolean> | null = null;
  const sharing = new Map<string, Promise<string>>();
  const leaving = new Set<string>();
  /** Turning off: nothing new is made on the server meanwhile. */
  let stopping = false;
  /** An idea has been sent whole, and no read has begun since. */
  let unread = false;
  const state = () => readState(store.getState().kv);
  const on = () => wholeOn(store.getState().kv);
  /** The Spaces that sync now (personal ones only while whole-Budge sync is on). */
  const synced = (s: SyncState) => sharedMap(s, on());
  const tell = (s: SyncState) => onShared(synced(s), personalOf(s));
  tell(state());
  const wholeSync = createWhole({ store, remote, state, on, tell, pull, send, stopping: () => stopping });

  /**
   * A row as it's sent whole to a Space (phone id). A time or check-in keeps who it's for only if that person is in the
   * Space (in your own Spaces, only you): the server refuses any other (assigned_to must be a member there), and a
   * refused row is dropped — it would be missing from the idea's new home while its old copies are deleted, and then
   * from your phones too. On the phone it stays as it is.
   */
  function fit(table: ContentTable, row: Row, spaceId: string, s: SyncState, members: readonly Member[]): Row {
    if ((table !== 'schedules' && table !== 'occurrences') || row.assigned_to === null || row.assigned_to === undefined) return row;
    const who = String(row.assigned_to);
    const there = who === remote.me() || (!s.spaces[spaceId]?.personal && members.some((m) => m.spaceId === spaceId && m.userId === who));
    return there ? row : { ...row, assigned_to: null };
  }

  /**
   * Sends one batch in one call. A write the server refuses for good comes back refused and is dropped (the phone keeps
   * its own copy); anything else rejects, nothing in the batch landed, and it's all sent again later. An answer that
   * doesn't account for every write counts as a failure. Where it puts an idea is noted first (incoming.ts `sent`).
   */
  async function send(ops: BatchOp[]): Promise<BatchResult[]> {
    if (!ops.length) return [];
    const s = state();
    const sent = new Set(s.sent);
    for (const op of ops) if (op.op === 'upsert' && op.table === 'folders') for (const r of op.rows) sent.add(`${r.id}\u0001${r.space_id}`), (unread = true);
    if (sent.size > (s.sent?.length ?? 0) && !store.queuePushes([], { [SYNC_KEY]: JSON.stringify({ ...s, sent: [...sent] }) })) throw new Error('Couldn’t save');
    const results = await remote.pushBatch(ops);
    if (!Array.isArray(results) || results.length !== ops.length) throw new Error('push_batch answered for the wrong number of writes');
    return results;
  }

  /**
   * Rows sent whole to the Space each lives in now (skipping any whose Space no longer syncs): one upsert per table, in
   * `ORDER` (a folder before its lines). A whole row is also back from the dead if it was deleted there.
   */
  function wholeOps(pushes: Push[]): BatchOp[] {
    const s = state();
    const members = readMembers(store.getState().kv);
    const byTable = new Map<PushTable | 'unplace', Map<string, Row>>();
    for (const w of pushes) {
      if (!s.spaces[w.spaceId] || !w.row) continue;
      const t = w.table as ContentTable;
      const server = s.spaces[w.spaceId].server;
      const rows = byTable.get(t) ?? new Map<string, Row>();
      rows.set(`${server}\u0001${w.id}`, { ...fit(t, w.row, w.spaceId, s, members), space_id: server, deleted_at: null });
      byTable.set(t, rows);
    }
    return ORDER.flatMap((t): BatchOp[] => (byTable.has(t) ? [{ op: 'upsert', table: t as ContentTable, rows: [...byTable.get(t)!.values()] }] : []));
  }

  /**
   * Sends what's queued, a batch of up to 200 at a time, each in one transaction: another phone of yours that pulls
   * meanwhile sees all of a batch or none of it (never an idea's new home row without its old home's tombstone).
   */
  async function push(): Promise<void> {
    for (;;) {
      const batch = store.pendingPushes(200);
      if (!batch.length) return;
      const st = state();
      const members = readMembers(store.getState().kv);
      const whole = on();
      const spaces = Object.fromEntries(Object.entries(st.spaces).filter(([, s]) => whole || !s.personal));
      const byTable = new Map<PushTable, Push[]>();
      // Changes to ideas whose Space was deleted on another phone of yours (whole-Budge sync): sent where they live now.
      const strays = new Map<string, { table: SyncTable; id: string; own: boolean }>();
      for (const p of fold(batch).values()) {
        if (!whole && p.table === 'placements') continue; // only while whole-Budge sync is on
        if (!spaces[p.spaceId]) {
          // No longer synced: nothing to send there.
          if (whole && p.kind !== 'tombstone' && CONTENT.includes(p.table)) strays.set(`${p.table}\u0001${p.id}`, { table: p.table as SyncTable, id: p.id, own: true });
          continue;
        }
        byTable.set(p.table, [...(byTable.get(p.table) ?? []), p]);
      }
      const server = (p: Push) => spaces[p.spaceId].server;
      // An idea this phone itself takes out of a place wasn't deleted there: that one isn't beside any other from now on.
      const leaves = new Set((byTable.get('folders') ?? []).filter((p) => p.kind === 'tombstone').map((p) => `${p.id}\u0001${server(p)}`));
      if (st.beside?.some((x) => leaves.has(x))) store.applyRemote([], { [SYNC_KEY]: JSON.stringify({ ...st, beside: st.beside.filter((x) => !leaves.has(x)) }) });
      const ops: BatchOp[] = [];
      // Where each patch is in `ops`, to read its answer.
      const patched: { at: number; table: ContentTable; id: string; own: boolean }[] = [];
      for (const table of ORDER) {
        if (table === 'unplace') {
          const off = new Map<string, Set<string>>(); // idea → the Spaces it leaves
          for (const p of byTable.get('placements') ?? []) if (p.kind === 'tombstone') off.set(p.id, (off.get(p.id) ?? new Set()).add(server(p)));
          const bySpaces = new Map<string, { spaces: string[]; ids: string[] }>(); // ideas leaving the same Spaces: one write
          for (const [f, sp] of off) {
            const spaces = [...sp].sort();
            const g = bySpaces.get(spaces.join('\u0001')) ?? { spaces, ids: [] };
            g.ids.push(f);
            bySpaces.set(spaces.join('\u0001'), g);
          }
          for (const g of bySpaces.values()) ops.push({ op: 'unplace', space_ids: g.spaces, folder_ids: g.ids });
          continue;
        }
        const items = byTable.get(table) ?? [];
        if (table === 'spaces') {
          for (const p of items) if (p.row) ops.push({ op: 'space', id: server(p), fields: spaceFields(p.row) });
          continue;
        }
        if (table === 'placements') {
          // Placements made (or back after a tombstone), then those only re-stamped (never made, never brought back).
          for (const op of ['place', 'restamp'] as const) {
            const rows = items.filter((p) => p.kind === 'whole' && isRestamp(p) === (op === 'restamp')).map((p) => ({ space_id: server(p), folder_id: p.id }));
            if (rows.length) ops.push({ op, rows });
          }
          continue;
        }
        const t = table as ContentTable;
        // A whole row is also back from the dead if it was deleted there (an Undo, or a folder back in the Space).
        const rows = items.filter((p) => p.kind === 'whole').map((p) => ({ ...fit(t, p.row!, p.spaceId, st, members), space_id: server(p), deleted_at: null }));
        if (rows.length) ops.push({ op: 'upsert', table: t, rows });
        for (const p of items) {
          if (p.kind !== 'patch') continue;
          patched.push({ at: ops.length, table: t, id: p.id, own: !!spaces[p.spaceId].personal });
          ops.push({ op: 'patch', table: t, space_id: server(p), id: p.id, fields: p.row });
        }
        const gone = new Map<string, string[]>();
        for (const p of items) if (p.kind === 'tombstone') gone.set(server(p), [...(gone.get(server(p)) ?? []), p.id]);
        for (const [space, ids] of gone) ops.push({ op: 'tombstone', table: t, space_id: space, ids });
      }
      const results = await send(ops);
      // A change for a row the server doesn't have (its whole copy was lost or refused, or it was deleted there), and
      // the strays: each sent whole to where it lives now (which may not be where it was queued), a folder with its
      // lines, in a second call.
      const missing = patched.filter(({ at }) => {
        const r = results[at];
        return r.ok && r.count === 0;
      });
      if (missing.length || strays.size) {
        const s = state();
        await send(wholeOps(revived(store.syncView(), [...missing, ...strays.values()], synced(s), readHomes(store.getState().kv), personalOf(s))));
      }
      store.donePushes(batch[batch.length - 1].seq);
    }
  }

  /**
   * `full`: from the very start (everything this person can see), not just what changed since the last pull. Returns
   * what the server sent, or null if it wasn't taken here.
   */
  async function pull(full = false): Promise<Pulled | null> {
    const me = remote.me();
    if (!me) return null;
    const gen = store.generation();
    const before = state();
    const whole = on();
    unread = false;
    const sent = await remote.pull(full ? '0' : before.cursor);
    // Turned on or off (or started over) while this was on its way: the next pull is the one that counts.
    if (on() !== whole || state().cursor !== before.cursor) return null;
    const positions = Object.values(store.getState().spaces).map((s) => s.position);
    const was = state();
    // Your own Spaces deleted on this phone whose server copy is still to go: left out of the pull (whole.ts).
    const going = whole ? wholeSync.going(sent, was) : [];
    // Whether an unsorted Space of yours is on the server (said before anything is left out).
    const mineUnsorted = sent.spaces.some((sp) => !!sp.unsorted && sp.owner_id === me);
    const read = wholeSync.leaveOut(sent, going);
    const phone = {
      full: full || before.cursor === '0', view: store.syncView(), state: was, whole, homes: readHomes(store.getState().kv), had: readHad(store.getState().kv), me,
      queue: store.pendingPushes(100000),
    };
    const pulled = halfway({ ...phone, pull: read });
    // First, what's unsent here for a copy that's gone: it follows if the idea moved, else it's an idea of its own.
    const drafts = store.getState().drafts;
    const aside = setAside({ ...phone, pull: pulled, sent, drafted: (f) => !!drafts[`note:${f}`]?.trim(), newId });
    const { view, homes, shown } = aside;
    const waiting = waitingFrom(aside.queue);
    // Where this phone knows each idea lives on the server (lines are taken only from there).
    const known = new Map<string, string>();
    for (const [f, sp] of homes) if (was.spaces[sp]) known.set(f, was.spaces[sp].server);
    const r = incoming(pulled, view, was, me, waiting, (positions.length ? Math.max(...positions) : 0) + 1, leaving, whole, known, shown);
    if (!r.wholeOff) for (const [id, e] of going) r.state.spaces[id] = e;
    const after = sharedMap(r.state, whole && !r.wholeOff);
    const now = changed(view, r.changes);
    // With whole-Budge sync on (and not turned off by this pull), the folder rows say where ideas live (homes.ts).
    const byRows = whole && !r.wholeOff;
    const homesNow = nextHomes({ homes, folders: pulled.folders, changes: r.changes, departed: r.departed, spaces: r.state.spaces, byRows });
    // Of several copies, it's where the one this phone shows is; or where this phone is taking it, by a move still to go.
    // (Not to a Space this pull says is deleted, if it's live in another of their own: then it's there.)
    const phoneIds = new Map(Object.entries(r.state.spaces).map(([id, e]) => [e.server, id]));
    for (const [f, { at, how }] of shown) {
      const home = waiting.get(`folders\u0001${f}`) === 'all' && how !== 'moved' ? homes.get(f) : phoneIds.get(at);
      if (home !== undefined && !r.state.spaces[home] && r.state.spaces[homesNow.get(f)!]?.personal) continue;
      if (home !== undefined) homesNow.set(f, home);
    }
    // Writes this pull calls for, saved with it: folders whose home moved because the shared Spaces changed (those
    // this pull itself brings or takes are its own), and rows deleted there that this phone still had edits for.
    // With whole-Budge sync on, only a link this pull adds counts: one it takes away (a Space left, or deleted
    // elsewhere) leaves an idea still in another of your Spaces needing a new home on the server, or your server copy
    // would lose it (and placements echo links the phone already has).
    const adds = (c: { key: string; row: Row | null }) => {
      const [f, sp] = c.key.split('\u0000');
      return !!c.row && !view.spacesOf(f).includes(sp);
    };
    const touched = new Set(
      r.changes.filter((c) => c.table === 'folders' || (c.table === 'folder_spaces' && (!whole || adds(c)))).map((c) => c.key.split('\u0000')[0]),
    );
    // Ideas whose row left a Space here (or whose Space went): leftBehind sends them to your own copy, not rehome (which
    // could pick a Space shared with someone else).
    if (byRows) for (const d of r.departed) touched.add(d.folder);
    // (A Space's personal flag can change with the same server id: rehome compares the flags before and after.)
    const folders = allFolders(view, was, r.state).filter((f) => !touched.has(f));
    // rehome works from the phone as it was before this pull, so it can re-stamp your placement in a Space this pull
    // takes the idea out of (taken out on another phone of yours: its placement's tombstone goes up before the idea's
    // rows, so a pull between two batches of them has only the tombstone). That one isn't sent: there's nothing left
    // there to keep (and a re-stamp never brings a placement back anyway).
    const unlinked = new Set(r.changes.filter((c) => c.table === 'folder_spaces' && !c.row).map((c) => c.key));
    const pushes = rehome(view, folders, sharedMap(was, whole), after, homes, personalOf(r.state), personalOf(was)).filter(
      (p) => !(p.table === 'placements' && p.kind === 'whole' && unlinked.has(`${p.id}\u0000${p.spaceId}`)),
    );
    // (With what this pull adds to them.)
    pushes.push(...revived(now, r.revive, after, homesNow, personalOf(r.state)));
    if (byRows) pushes.push(...wholeSync.leftBehind(r, view, after));
    // An idea waiting whole here (moved, or back by an Undo) that was somewhere else, or deleted: what's new in it goes
    // with it, or only this phone would have that.
    const gone = new Set(pulled.folders.filter(dead).map((x) => String(x.id)));
    for (const c of r.changes) {
      const f = String(c.row?.folder_id);
      const home = homesNow.get(f);
      if (!c.row || c.table === 'folder_spaces' || home === undefined || waiting.get(`folders\u0001${f}`) !== 'all') continue;
      if (shown.has(f) ? phoneIds.get(shown.get(f)!.at) === home : !gone.has(f)) continue; // it's there
      pushes.push({ kind: 'whole', table: c.table as SyncTable, id: c.key, spaceId: home, row: serverRow(c.table as SyncTable, c.row, now) });
    }
    for (const { push: p, to } of aside.follow) if (phoneIds.has(to)) pushes.push({ ...p, spaceId: phoneIds.get(to)! });
    // This person's own versions of ideas that are someone else's copy now: whole, to a Space of theirs, with its links.
    pushes.push(...rehome(now, aside.made, new Map(), after, homesNow, personalOf(r.state)));
    if (byRows) for (const [f, n] of aside.became) {
      if (!aside.made.includes(n)) continue; // (its Spaces are as the server has them)
      for (const sp of now.spacesOf(n)) if (after.has(sp)) pushes.push({ kind: 'whole', table: 'placements', id: n, spaceId: sp, row: { folder_id: n } });
      for (const sp of now.spacesOf(n)) if (after.has(sp) && !now.spacesOf(f).includes(sp)) pushes.push({ kind: 'tombstone', table: 'placements', id: f, spaceId: sp, row: null });
    }
    for (const f of homesNow.keys()) if (!now.get('folders', f) && !waiting.has(`folders\u0001${f}`)) homesNow.delete(f);
    const kv: Record<string, string> = { [SYNC_KEY]: JSON.stringify(r.state), [MEMBERS_KEY]: JSON.stringify(r.members), [ME_KEY]: me, [HAD_KEY]: JSON.stringify([...aside.had]), ...homesKv(homesAfter(homesNow, pushes)) };
    // (Nothing in a Space changes when it starts or stops being theirs alone, so no pull says what's twice by that.)
    const reflagged = Object.entries(r.state.spaces).some(([id, e]) => was.spaces[id] && !!was.spaces[id].personal !== !!e.personal);
    if (aside.twice || pulled !== read || reflagged) kv[APART_KEY] = '1';
    // Turned off on another phone of yours: off here too, keeping everything (incoming.ts). If your unsorted Space is
    // gone (not replaced by a new one), sweep once for anything this phone made in a race with that turn-off.
    if (r.wholeOff) Object.assign(kv, { [WHOLE_KEY]: 'off', [WHOLE_TODO_KEY]: '[]', ...(mineUnsorted ? {} : { [WHOLE_SWEEP_KEY]: '1' }) });
    const took = store.applyRemote([...new Map([...aside.changes, ...r.changes].map((c) => [`${c.table}\u0001${c.key}`, c])).values()], kv, gen, pushes, aside);
    if (took) {
      for (const id of leaving) if (!r.state.spaces[id]) leaving.delete(id);
      tell(r.state);
    }
    await wholeSync.sweep(mineUnsorted);
    return took ? sent : null;
  }

  async function once(): Promise<boolean> {
    if (!remote.me() || store.isReadOnly()) return false;
    const whole = on();
    let ok = true;
    try {
      // An idea of theirs that's also someone else's becomes two before anything here is sent, or a Space of theirs goes.
      const part = whole && wholeSync.toPart();
      const pulled = await pull(part);
      if (pulled && whole && on() && !stopping && wholeSync.toPart()) await wholeSync.part(part ? pulled : undefined);
    } catch {
      ok = false;
    }
    // Only after a pull (it finds what's already there), and only if it was on before that pull began.
    if (ok && whole && on() && !stopping) {
      try {
        await wholeSync.ensureWhole();
      } catch {
        ok = false;
      }
    }
    try {
      await push();
    } catch {
      ok = false;
    }
    if (ok && whole && on() && !stopping) {
      try {
        await wholeSync.deleteGone();
      } catch {
        ok = false;
      }
    }
    // What was just put somewhere is read back at once: until then this phone can't know that it's the very copy that
    // another phone moves next, and what's written here meanwhile would become an idea of its own (keep.ts `kept`). If it
    // can't be read, all that was to send has gone all the same, and the next sync reads it.
    if (ok && unread) await pull().catch(() => null);
    return ok;
  }

  /** A synced Space becomes personal or stops being: its ideas' homes are worked out again (one write). */
  function reflag(spaceId: string, personal: boolean): void {
    const was = state();
    const { personal: _drop, ...entry } = was.spaces[spaceId];
    const next: SyncState = { ...was, spaces: { ...was.spaces, [spaceId]: personal ? { ...entry, personal: true } : entry } };
    const view = store.syncView();
    const homes = readHomes(store.getState().kv);
    const pushes = rehome(view, allFolders(view, was, next), synced(was), synced(next), homes, personalOf(next), personalOf(was));
    if (!store.queuePushes(pushes, { [SYNC_KEY]: JSON.stringify(next), ...homesKv(homesAfter(homes, pushes)), [APART_KEY]: '1' })) throw new Error('Couldn’t save');
    tell(next);
  }

  async function share(spaceId: string): Promise<string> {
    if (!store.getState().spaces[spaceId]) throw new Error('No such Space');
    // Linked to a server Space this phone syncs (a personal one left over while off doesn't count).
    const linked = () => {
      const e = state().spaces[spaceId];
      return !!e && (on() || !e.personal);
    };
    if (on() && !state().spaces[spaceId]) {
      // Whole-Budge sync makes it on the server as one of your own first — then it's shared, never a second copy.
      await sync.now();
      if (!state().spaces[spaceId]) throw new Error('Couldn’t reach the server');
    }
    const own = state().spaces[spaceId];
    if (own?.personal && on()) {
      // Already on the server as yours alone: it's shared in place (what you deleted in it is blanked there first, so
      // whoever joins gets none of it), and ideas that live in another of your own Spaces move to this one (a Space
      // others see comes first).
      await remote.sharePersonal(own.server);
      reflag(spaceId, false);
      await sync.now();
    }
    if (!linked()) {
      // If an earlier try made the Space on the server but its answer was lost, the next pull finds it by its tag
      // (incoming.ts) — so look before making another.
      if (state().sharing?.space === spaceId) await sync.now();
      if (!linked()) {
        const ref = newRef();
        store.applyRemote([], { [SYNC_KEY]: JSON.stringify({ ...state(), sharing: { space: spaceId, ref } }) });
        const sp = store.getState().spaces[spaceId];
        const server = await remote.createSpace({ name: fitName(sp.name), color: sp.color, symbol: sp.symbol, client_ref: ref });
        const was = state();
        const { sharing: _made, ...rest } = was;
        const next: SyncState = { ...rest, spaces: { ...was.spaces, [spaceId]: { server, owner: true } } };
        // Everything whose home is now this Space goes up (and leaves the Space it lived in, if it moved) — queued in
        // the same write as the link itself.
        const view = store.syncView();
        const homes = readHomes(store.getState().kv);
        const pushes = rehome(view, allFolders(view, was, next), synced(was), synced(next), homes, personalOf(next));
        if (!store.queuePushes(pushes, { [SYNC_KEY]: JSON.stringify(next), ...homesKv(homesAfter(homes, pushes)) })) throw new Error('Couldn’t save');
        tell(next);
        await sync.now();
      }
    }
    return remote.invite(state().spaces[spaceId].server);
  }

  /** Runs with no sync under way, and none beginning until it's over (one asked for meanwhile follows it). */
  async function alone(work: () => Promise<void>): Promise<void> {
    while (running) await running.catch(() => false);
    const done = work();
    running = done.then(() => true, () => false).finally(() => (running = null));
    await done;
  }

  const sync: Sync = {
    now() {
      if (!running) {
        running = once().finally(() => (running = null));
        return running;
      }
      // One is already going (with what was there when it began): run once more after it, for what's here now.
      queued ??= running.then(() => {
        queued = null;
        return sync.now();
      });
      return queued;
    },

    share(spaceId) {
      // A second tap while sharing waits for the first instead of making a second Space.
      let p = sharing.get(spaceId);
      if (!p) {
        p = share(spaceId).finally(() => sharing.delete(spaceId));
        sharing.set(spaceId, p);
      }
      return p;
    },

    async invite(spaceId) {
      const s = state().spaces[spaceId];
      if (!s?.owner) throw new Error('Only the person who shared it can invite');
      return remote.invite(s.server);
    },

    async join(code, name) {
      const server = await remote.join(code.trim(), name);
      await sync.now();
      const hit = Object.entries(state().spaces).find(([, s]) => s.server === server);
      return hit ? hit[0] : server;
    },

    async leave(spaceId) {
      // An idea in a Space you stop sharing that's in one of yours too becomes two first: once both are yours alone,
      // nothing says they're not one. (That reads everything, so what's below goes by what it finds.)
      const allKept = async (going?: string[]) => {
        if (!(await wholeSync.part(undefined, going))) throw new Error('Couldn’t keep everything first');
      };
      const stops = state().spaces[spaceId];
      if (stops?.owner && !stops.personal && on()) await alone(allKept);
      const s = state().spaces[spaceId];
      if (!s) return;
      if (s.personal && on()) return; // yours alone already: nobody to leave
      if (s.owner && on()) {
        // Whole-Budge sync keeps its server copy, as yours alone: everyone else goes (their copies with them).
        await remote.removeOthers(s.server);
        await remote.updateSpace(s.server, { personal: true });
        reflag(spaceId, true);
        await sync.now();
        return;
      }
      if (s.owner) {
        // An idea that's still shared elsewhere keeps what it says here, as one of its own.
        await alone(async () => {
          await allKept([s.server]);
          await remote.deleteSpace(s.server);
        });
      } else await remote.leave(s.server);
      leaving.add(spaceId); // your own choice: it goes, even with edits still waiting
      await sync.now();
    },

    async enableWhole() {
      if (!remote.me()) throw new Error('not signed in');
      if (!on()) {
        opts.backup?.(); // a copy of everything here, before anything changes
        wholeSync.turnOn();
      }
      await sync.now();
    },

    async disableWhole() {
      if (!remote.me()) throw new Error('not signed in');
      stopping = true;
      try {
        // Let a sync that's making things on the server finish first, so nothing is made after the delete.
        await alone(wholeSync.turnOff);
      } finally {
        stopping = false;
      }
    },
  };
  return sync;
}
