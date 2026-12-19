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
 * Space, and ideas in no Space go to one hidden unsorted Space (`UNSORTED`). Turning it on backs the phone up first,
 * then each sync makes on the server whatever's missing (`ensureWhole`) and queues its ideas, and deletes the server
 * copy of a Space deleted here. Turning it off is one server call that deletes the server copy; nothing on the phone is
 * deleted, ever. With it off, nothing here differs from before.
 */
import type { Row, Table } from '../data/rows';
import type { Pending, Store } from '../data/store';
import {
  homeSpace, homesAfter, outgoing, placementsFor, rehome, serverRow, UNSORTED,
  type Homes, type Push, type PushTable, type SharedMap, type SyncTable, type View,
} from '../logic/sync/outgoing';
import { EMPTY_SYNC, incoming, waitingFrom, type Member, type Pulled, type SyncState } from '../logic/sync/incoming';

export const SYNC_KEY = 'sync.v1';
export const MEMBERS_KEY = 'sync.members';
/** Who's signed in on this phone (their day leaves out times assigned to someone else). */
export const ME_KEY = 'sync.me';
/** Where each shared folder lives on the server (folder id → phone Space id): its home stays put (outgoing.ts). */
export const HOMES_KEY = 'sync.homes';
/** Whole-Budge sync: 'on', or anything else (off). */
export const WHOLE_KEY = 'sync.whole';
/**
 * Spaces (phone ids, `UNSORTED` too) being made on the server for whole-Budge sync whose ideas aren't queued to go up
 * yet. Written before each is made, cleared in the write that queues them: an app killed in between finishes next time.
 */
export const WHOLE_TODO_KEY = 'sync.whole.todo';
/**
 * '1': whole-Budge sync was turned off elsewhere and this phone still owes the server one sweep (disable_whole), for
 * anything it made in a race with that. Retried while no unsorted Space of yours is back; cleared on success or turn-on.
 */
export const WHOLE_SWEEP_KEY = 'sync.whole.sweep';

export function wholeOn(kv: Record<string, string>): boolean {
  return kv[WHOLE_KEY] === 'on';
}

function readTodo(kv: Record<string, string>): string[] {
  try {
    const t = JSON.parse(kv[WHOLE_TODO_KEY] ?? '[]') as unknown;
    return Array.isArray(t) ? t.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function readHomes(kv: Record<string, string>): Map<string, string> {
  try {
    const h = JSON.parse(kv[HOMES_KEY] ?? '{}') as Record<string, string>;
    return new Map(h && typeof h === 'object' ? Object.entries(h).filter(([, v]) => typeof v === 'string') : []);
  } catch {
    return new Map();
  }
}
const homesKv = (h: Homes) => ({ [HOMES_KEY]: JSON.stringify(Object.fromEntries(h)) });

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
    return { pushes, kv: homesKv(homesAfter(homes, pushes)) };
  };
}

type ContentTable = Exclude<SyncTable, 'spaces'>;
const CONTENT: readonly PushTable[] = ['folders', 'blocks', 'schedules', 'occurrences'];

export interface Remote {
  /** The signed-in person's id, or null. */
  me(): string | null;
  /** Everything that changed in every Space you're in since the cursor, your own included (pull_whole). */
  pull(cursor: string): Promise<Pulled>;
  /** Insert rows, or overwrite them whole (each carries its server space_id). */
  upsert(table: ContentTable, rows: Row[]): Promise<void>;
  /** Change only these fields of one row; resolves how many rows that was (0: the server doesn't have it). */
  patch(table: ContentTable, spaceId: string, id: string, fields: Row): Promise<number>;
  /** Mark rows deleted. */
  tombstone(table: ContentTable, spaceId: string, ids: string[]): Promise<void>;
  /** `client_ref`: the phone's tag for finding it after a lost answer. `unsorted` is refused (23505) if there's one. */
  createSpace(fields: { name: string; color: string; symbol: string | null; client_ref?: string; personal?: boolean; unsorted?: boolean }): Promise<string>;
  /** Name, color, symbol; or `personal: true` (whole-Budge sync; only the owner, and never with anyone else in it). */
  updateSpace(id: string, fields: Row | { personal: true }): Promise<void>;
  /**
   * Owner only: one of your own Spaces kept on the server stops being personal, to be shared — what was deleted in it
   * is blanked first, so whoever joins gets none of it (share_personal).
   */
  sharePersonal(id: string): Promise<void>;
  /** Owner only: stop sharing (everyone else's copy goes). */
  deleteSpace(id: string): Promise<void>;
  /** Owner only: everyone else leaves this Space (their placements in it go too). */
  removeOthers(spaceId: string): Promise<void>;
  /** This person's placements: an idea shown in a Space (made, or back after a tombstone). */
  place(rows: { space_id: string; folder_id: string }[]): Promise<void>;
  /** Mark these ideas' placements in these Spaces deleted (each idea's in each Space), in one write. */
  unplace(spaceIds: string[], folderIds: string[]): Promise<void>;
  /** Deletes this person's server copy in one step: every placement and every personal Space (unsorted too). */
  disableWhole(): Promise<void>;
  invite(spaceId: string): Promise<string>;
  join(code: string, name: string): Promise<string>;
  leave(spaceId: string): Promise<void>;
}

/** Errors the server will give again however often it's asked (a rule or a constraint): don't retry those writes. */
export function isPermanent(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code ?? '';
  return /^(23|22|42)/.test(code); // integrity, data, permission / RLS
}

/**
 * Parents before children: a line needs its folder there first; an occurrence, its schedule. An idea's placements
 * taken away go before its row (`unplace`; all of one idea's in one write), new ones after it: another phone of yours
 * that pulls between two of these writes never sees an idea deleted from its home while it still seems to be in
 * another of your Spaces (it would keep it, and send it back).
 */
const ORDER: (PushTable | 'unplace')[] = ['spaces', 'unplace', 'folders', 'placements', 'schedules', 'blocks', 'occurrences'];

export function readState(kv: Record<string, string>): SyncState {
  try {
    const s = JSON.parse(kv[SYNC_KEY] ?? '') as SyncState;
    return s && typeof s.cursor === 'string' && s.spaces && typeof s.spaces === 'object' ? s : EMPTY_SYNC;
  } catch {
    return EMPTY_SYNC;
  }
}

export function readMembers(kv: Record<string, string>): Member[] {
  try {
    const m = JSON.parse(kv[MEMBERS_KEY] ?? '[]') as Member[];
    return Array.isArray(m) ? m : [];
  } catch {
    return [];
  }
}

/**
 * Phone Space id → server id, for the Spaces that sync (the store's outgoing hook reads this). `whole` false: whole-Budge
 * sync is off here, so personal Spaces (left over, if any) don't.
 */
export function sharedMap(state: SyncState, whole = true): Map<string, string> {
  return new Map(Object.entries(state.spaces).filter(([, s]) => whole || !s.personal).map(([id, s]) => [id, s.server]));
}

/** The synced Spaces that are this person's own (whole-Budge sync), `UNSORTED` included. */
export function personalOf(state: SyncState): Set<string> {
  return new Set(Object.entries(state.spaces).filter(([, s]) => s.personal).map(([id]) => id));
}

/**
 * Folds one row's queued writes into the one that has the same effect: a whole row with later patches merged in, the
 * latest tombstone, or the patches merged.
 */
export function fold(items: readonly Pending[]): Map<string, Push> {
  const out = new Map<string, Push>();
  for (const p of items) {
    const key = `${p.table}\u0001${p.spaceId}\u0001${p.id}`;
    const had = out.get(key);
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

/** Rows deleted there that this phone still had edits for: sent whole again (a folder with everything in it). */
function revived(view: View, rows: { table: SyncTable; id: string }[], shared: SharedMap, homes: Homes, personal: ReadonlySet<string>): Push[] {
  const out: Push[] = [];
  for (const { table, id } of rows) {
    const row = view.get(table, id);
    if (!row) continue;
    const f = String(table === 'folders' ? row.id : row.folder_id);
    const home = homeSpace(view.spacesOf(f), shared, homes.get(f), personal, new Set());
    if (home === null) continue;
    out.push({ kind: 'whole', table, id, spaceId: home, row: serverRow(table, row, view) });
    if (table === 'folders') for (const ch of view.childrenOf(f)) out.push({ kind: 'whole', table: ch.table, id: String(ch.row.id), spaceId: home, row: serverRow(ch.table, ch.row, view) });
  }
  return out;
}

/** The longest Space name the server keeps (characters): a longer one goes up cut to fit (and comes back so). */
export const SPACE_NAME_MAX = 200;
const fitName = (name: string) => [...name].slice(0, SPACE_NAME_MAX).join('');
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
  const state = () => readState(store.getState().kv);
  const on = () => wholeOn(store.getState().kv);
  /** The Spaces that sync now (personal ones only while whole-Budge sync is on). */
  const synced = (s: SyncState) => sharedMap(s, on());
  const tell = (s: SyncState) => onShared(synced(s), personalOf(s));
  tell(state());

  // A write the server refuses for good is dropped (the phone keeps its own copy); anything else is retried later.
  async function attempt(send: () => Promise<void>): Promise<void> {
    try {
      await send();
    } catch (e) {
      if (!isPermanent(e)) throw e;
    }
  }

  async function sendRows(table: ContentTable, rows: Row[]): Promise<void> {
    if (!rows.length) return;
    try {
      await remote.upsert(table, rows);
    } catch (e) {
      if (!isPermanent(e)) throw e;
      if (rows.length > 1) for (const r of rows) await sendRows(table, [r]); // one bad row can't hold up the rest
    }
  }

  async function sendPlacements(rows: { space_id: string; folder_id: string }[]): Promise<void> {
    if (!rows.length) return;
    try {
      await remote.place(rows);
    } catch (e) {
      if (!isPermanent(e)) throw e;
      if (rows.length > 1) for (const r of rows) await sendPlacements([r]); // one refused can't hold up the rest
    }
  }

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

  /** Rows sent whole to the Space each lives in now (skipping any whose Space no longer syncs). */
  async function sendWhole(pushes: Push[]): Promise<void> {
    const s = state();
    const members = readMembers(store.getState().kv);
    for (const w of pushes) {
      if (!s.spaces[w.spaceId]) continue;
      const t = w.table as ContentTable;
      await sendRows(t, [{ ...fit(t, w.row!, w.spaceId, s, members), space_id: s.spaces[w.spaceId].server, deleted_at: null }]);
    }
  }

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
      const strays = new Map<string, { table: SyncTable; id: string }>();
      for (const p of fold(batch).values()) {
        if (!whole && p.table === 'placements') continue; // only while whole-Budge sync is on
        if (!spaces[p.spaceId]) {
          // No longer synced: nothing to send there.
          if (whole && p.kind !== 'tombstone' && CONTENT.includes(p.table)) strays.set(`${p.table}\u0001${p.id}`, { table: p.table as SyncTable, id: p.id });
          continue;
        }
        byTable.set(p.table, [...(byTable.get(p.table) ?? []), p]);
      }
      const server = (p: Push) => spaces[p.spaceId].server;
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
          for (const g of bySpaces.values()) await attempt(() => remote.unplace(g.spaces, g.ids));
          continue;
        }
        const items = byTable.get(table) ?? [];
        if (table === 'spaces') {
          for (const p of items) if (p.row) await attempt(() => remote.updateSpace(spaces[p.spaceId].server, spaceFields(p.row!)));
          continue;
        }
        if (table === 'placements') {
          await sendPlacements(items.filter((p) => p.kind === 'whole').map((p) => ({ space_id: server(p), folder_id: p.id })));
          continue;
        }
        const t = table as ContentTable;
        // A whole row is also back from the dead if it was deleted there (an Undo, or a folder back in the Space).
        await sendRows(t, items.filter((p) => p.kind === 'whole').map((p) => ({ ...fit(t, p.row!, p.spaceId, st, members), space_id: server(p), deleted_at: null })));
        for (const p of items) {
          if (p.kind !== 'patch') continue;
          // A change for a row the server never got (its whole copy was lost or refused): send the row as it is now.
          await attempt(async () => {
            if ((await remote.patch(t, server(p), p.id, p.row!)) > 0) return;
            const view = store.syncView();
            const now = view.get(t, p.id);
            const f = now && String(t === 'folders' ? now.id : now.folder_id);
            const homes = readHomes(store.getState().kv);
            const s = state();
            if (!now || !f || homeSpace(view.spacesOf(f), synced(s), homes.get(f), personalOf(s), new Set()) === null) return;
            // Sent whole to where it lives now (which may not be where the change was queued); a folder brings its lines.
            await sendWhole(revived(view, [{ table: t, id: p.id }], synced(s), homes, personalOf(s)));
          });
        }
        const gone = new Map<string, string[]>();
        for (const p of items) if (p.kind === 'tombstone') gone.set(server(p), [...(gone.get(server(p)) ?? []), p.id]);
        for (const [space, ids] of gone) await attempt(() => remote.tombstone(t, space, ids));
      }
      if (strays.size) {
        const s = state();
        await sendWhole(revived(store.syncView(), [...strays.values()], synced(s), readHomes(store.getState().kv), personalOf(s)));
      }
      store.donePushes(batch[batch.length - 1].seq);
    }
  }

  /** `full`: from the very start (everything this person can see), not just what changed since the last pull. */
  async function pull(full = false): Promise<void> {
    const me = remote.me();
    if (!me) return;
    const gen = store.generation();
    const before = state();
    const whole = on();
    let pulled = await remote.pull(full ? '0' : before.cursor);
    // Turned on or off (or started over) while this was on its way: the next pull is the one that counts.
    if (on() !== whole || state().cursor !== before.cursor) return;
    const waiting = waitingFrom(store.pendingPushes(100000));
    const positions = Object.values(store.getState().spaces).map((s) => s.position);
    const view = store.syncView();
    const was = state();
    const homes = readHomes(store.getState().kv);
    // Your own Spaces deleted on this phone whose server copy is still to go (deleteGone): left out of the pull, or it
    // would bring them back; they stay linked until their server copy is deleted.
    // (Not one shared meanwhile from another phone of yours: its row says so, and then it stays, for the others.)
    const stillPersonal = (server: string) => !pulled.spaces.some((sp) => String(sp.id) === server && !sp.personal);
    const going = whole
      ? Object.entries(was.spaces).filter(([id, e]) => e.personal && id !== UNSORTED && !store.getState().spaces[id] && stillPersonal(e.server))
      : [];
    // Whether an unsorted Space of yours is on the server (said before anything is left out).
    const mineUnsorted = pulled.spaces.some((sp) => !!sp.unsorted && sp.owner_id === me);
    if (going.length) {
      const gone = new Set(going.map(([, e]) => e.server));
      const keep = (row: Row) => !gone.has(String(row.space_id));
      pulled = {
        ...pulled,
        spaces: pulled.spaces.filter((sp) => !gone.has(String(sp.id))),
        members: pulled.members.filter(keep),
        folders: pulled.folders.filter(keep),
        blocks: pulled.blocks.filter(keep),
        schedules: pulled.schedules.filter(keep),
        occurrences: pulled.occurrences.filter(keep),
        ...(pulled.placements ? { placements: pulled.placements.filter(keep) } : {}),
      };
    }
    // Where this phone knows each idea lives on the server (lines are taken only from there).
    const known = new Map<string, string>();
    for (const [f, sp] of homes) if (was.spaces[sp]) known.set(f, was.spaces[sp].server);
    const r = incoming(pulled, view, was, me, waiting, (positions.length ? Math.max(...positions) : 0) + 1, leaving, whole, known);
    if (!r.wholeOff) for (const [id, e] of going) r.state.spaces[id] = e;
    const after = sharedMap(r.state, whole && !r.wholeOff);
    // Folders the pull brings live where the server has them; ones it takes away live nowhere.
    const nextHomes = new Map(homes);
    // With whole-Budge sync on, the folder rows say where ideas live (unsorted ones have no link, and a placement's link
    // isn't a home); a link taken away still means it lives there no more.
    const byRows = whole && !r.wholeOff;
    if (byRows) {
      const toPhone = new Map(Object.entries(r.state.spaces).map(([id, e]) => [e.server, id]));
      for (const row of pulled.folders) {
        const sp = toPhone.get(String(row.space_id));
        if (sp === undefined) continue;
        const f = String(row.id);
        if (row.deleted_at === null || row.deleted_at === undefined) nextHomes.set(f, sp);
      }
      // A home goes only with a tombstone incoming applied (not one skipped for work waiting here, nor revived).
      for (const c of r.changes) if (c.table === 'folders' && !c.row) nextHomes.delete(c.key);
    }
    // Ideas whose row this pull took out of the Space it lived in, and which stay here (sent to a new home below).
    const leftHome = new Set(r.departed.map((d) => `${d.folder}\u0000${d.space}`));
    for (const c of r.changes) {
      if (c.table !== 'folder_spaces') continue;
      const [f, sp] = c.key.split('\u0000');
      if (c.row && !byRows) nextHomes.set(f, sp);
      // With it on, a link taken away is a home gone only if the row left too, or the Space did: your own placement
      // taken away (on another phone, the first of its writes for a delete) leaves the idea where its row is.
      else if (!c.row && nextHomes.get(f) === sp && (!byRows || leftHome.has(c.key) || !r.state.spaces[sp])) nextHomes.delete(f);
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
    const pushes = rehome(view, folders, sharedMap(was, whole), after, homes, personalOf(r.state), personalOf(was));
    pushes.push(...revived(view, r.revive, after, nextHomes, personalOf(r.state)));
    if (byRows) pushes.push(...leftBehind(r, view, after));
    const kv: Record<string, string> = { [SYNC_KEY]: JSON.stringify(r.state), [MEMBERS_KEY]: JSON.stringify(r.members), [ME_KEY]: me, ...homesKv(homesAfter(nextHomes, pushes)) };
    // Turned off on another phone of yours: off here too, keeping everything (incoming.ts). If your unsorted Space is
    // gone (not replaced by a new one), sweep once for anything this phone made in a race with that turn-off.
    if (r.wholeOff) Object.assign(kv, { [WHOLE_KEY]: 'off', [WHOLE_TODO_KEY]: '[]', ...(mineUnsorted ? {} : { [WHOLE_SWEEP_KEY]: '1' }) });
    if (store.applyRemote(r.changes, kv, gen, pushes)) {
      for (const id of leaving) if (!r.state.spaces[id]) leaving.delete(id);
      tell(r.state);
    }
    if (store.getState().kv[WHOLE_SWEEP_KEY] === '1' && !on()) {
      // Never once an unsorted Space of yours is back (another phone turned it on again).
      if (!mineUnsorted) {
        try {
          await remote.disableWhole();
        } catch {
          return; // next sync, while it's still gone
        }
      }
      if (!on()) store.queuePushes([], { [WHOLE_SWEEP_KEY]: '' });
    }
  }

  /**
   * Whole-Budge sync: ideas whose row this pull took out of a Space (moved where this phone can't see, or taken out, by
   * someone else; or the Space it lived in deleted, or left) but which stay on this phone in other Spaces — as incoming
   * applied it (`departed`), never one revived or skipped for work waiting here. Each goes whole to your own copy: one of your personal Spaces it's in, else
   * unsorted — never a Space you share with others (only your own doing puts an idea there). Your own placement in the
   * Space it left is taken back, or a fresh phone would put it there again.
   */
  function leftBehind(r: ReturnType<typeof incoming>, view: ReturnType<Store['syncView']>, after: SharedMap): Push[] {
    const from = new Map<string, Set<string>>();
    for (const d of r.departed) from.set(d.folder, new Set([...(from.get(d.folder) ?? []), d.space]));
    const links = new Map<string, { add: Set<string>; del: Set<string> }>();
    for (const c of r.changes) {
      if (c.table !== 'folder_spaces') continue;
      const [f, sp] = c.key.split('\u0000');
      const l = links.get(f) ?? { add: new Set<string>(), del: new Set<string>() };
      (c.row ? l.add : l.del).add(sp);
      links.set(f, l);
    }
    const personal = personalOf(r.state);
    const out: Push[] = [];
    for (const [f, left] of from) {
      const folder = view.get('folders', f);
      if (!folder) continue;
      const l = links.get(f);
      const spaces = [...view.spacesOf(f).filter((sp) => !l?.del.has(sp)), ...(l ? [...l.add] : [])];
      const own = spaces.filter((sp) => !left.has(sp) && personal.has(sp) && sp !== UNSORTED);
      const home = homeSpace(own, after, undefined, personal);
      if (home === null) continue;
      out.push({ kind: 'whole', table: 'folders', id: f, spaceId: home, row: serverRow('folders', folder) });
      for (const ch of view.childrenOf(f)) out.push({ kind: 'whole', table: ch.table, id: String(ch.row.id), spaceId: home, row: serverRow(ch.table, ch.row, view) });
      for (const sp of left) if (sp !== UNSORTED && r.state.spaces[sp]) out.push({ kind: 'tombstone', table: 'placements', id: f, spaceId: sp, row: null });
    }
    return out;
  }

  /** One write: this Space's link (and nothing waiting to be made any more). */
  function link(id: string, entry: SyncState['spaces'][string]): void {
    const was = state();
    const next: SyncState = { ...was, spaces: { ...was.spaces, [id]: entry } };
    if (next.sharing?.space === id) delete next.sharing;
    if (!store.queuePushes([], { [SYNC_KEY]: JSON.stringify(next) })) throw new Error('Couldn’t save');
    tell(next);
  }

  function addTodo(id: string): Record<string, string> {
    const t = readTodo(store.getState().kv);
    return { [WHOLE_TODO_KEY]: JSON.stringify(t.includes(id) ? t : [...t, id]) };
  }

  /** The hidden Space for ideas in no Space. Never by the share tag: one per person, so a duplicate means it's there. */
  async function makeUnsorted(): Promise<void> {
    if (!store.queuePushes([], addTodo(UNSORTED))) throw new Error('Couldn’t save');
    let server: string;
    try {
      server = await remote.createSpace({ name: 'Unsorted', color: '', symbol: null, personal: true, unsorted: true });
    } catch (e) {
      if ((e as { code?: string } | null)?.code !== '23505') throw e;
      // Already made (another phone of yours, or an answer that was lost): fetch everything, which adopts it.
      await pull(true);
      if (!state().spaces[UNSORTED]) throw e;
      return;
    }
    link(UNSORTED, { server, owner: true, personal: true });
  }

  /**
   * One of this phone's Spaces, as a personal server Space, tagged with its phone id: a lost answer is found by it, and
   * every phone of yours links that Space to its own copy of it, or takes it with that id (incoming.ts).
   */
  async function makePersonal(id: string): Promise<void> {
    if (!store.queuePushes([], addTodo(id))) throw new Error('Couldn’t save');
    const sp = store.getState().spaces[id];
    const server = await remote.createSpace({ name: fitName(sp.name), color: sp.color, symbol: sp.symbol, client_ref: id, personal: true });
    link(id, { server, owner: true, personal: true });
  }

  /**
   * Queues the ideas of the Spaces just made (or found) on the server — every one whose home is now there, whole, and
   * a placement for each link — in one write that also clears them from the to-do list.
   */
  function queueMade(): void {
    if (!on()) return;
    const kv = store.getState().kv;
    const todo = readTodo(kv);
    const now = state();
    const ready = todo.filter((id) => now.spaces[id]);
    // Still to make: the ones not linked yet (unless their Space is gone from the phone meanwhile).
    const rest = todo.filter((id) => !now.spaces[id] && (id === UNSORTED || store.getState().spaces[id]));
    const was: SyncState = { ...now, spaces: Object.fromEntries(Object.entries(now.spaces).filter(([id]) => !ready.includes(id))) };
    const view = store.syncView();
    const homes = readHomes(kv);
    // An idea in a Space not made yet goes up when that Space is (not to unsorted meanwhile, then moved).
    const folders = Object.keys(store.getState().folders).filter((f) => view.spacesOf(f).every((sp) => now.spaces[sp]));
    // Turning on (unsorted made): every Space already syncing gets its placements too — the shared ones included.
    const placed = ready.includes(UNSORTED) ? Object.keys(now.spaces) : ready;
    const pushes = ready.length ? rehome(view, folders, sharedMap(was), sharedMap(now), homes, personalOf(now), personalOf(was)) : [];
    // Every sync: an idea never sent (no home on record) goes up whole where it lives now, even if its home "didn't
    // move" (one in two Spaces, the first made on an earlier sync; or its Space failed to be made, then was deleted).
    const sent = homesAfter(homes, pushes);
    for (const f of folders) {
      if (sent.has(f)) continue;
      const home = homeSpace(view.spacesOf(f), sharedMap(now), undefined, personalOf(now));
      const folder = view.get('folders', f);
      if (home === null || !folder) continue;
      pushes.push({ kind: 'whole', table: 'folders', id: f, spaceId: home, row: serverRow('folders', folder) });
      for (const ch of view.childrenOf(f)) pushes.push({ kind: 'whole', table: ch.table, id: String(ch.row.id), spaceId: home, row: serverRow(ch.table, ch.row, view) });
    }
    if (ready.length) pushes.push(...placementsFor(view, placed.filter((id) => id !== UNSORTED)));
    if (!pushes.length && rest.length === todo.length) return; // nothing to write
    if (!store.queuePushes(pushes, { [WHOLE_TODO_KEY]: JSON.stringify(rest), ...homesKv(homesAfter(homes, pushes)) })) throw new Error('Couldn’t save');
  }

  /** While whole-Budge sync is on: whatever's missing on the server is made, one at a time, and its ideas queued. */
  async function ensureWhole(): Promise<void> {
    try {
      if (!state().spaces[UNSORTED]) await makeUnsorted();
      const mine = Object.values(store.getState().spaces).sort((a, b) => a.position - b.position);
      for (const sp of mine) {
        if (!on() || stopping) return;
        if (state().spaces[sp.id] || !store.getState().spaces[sp.id]) continue;
        try {
          await makePersonal(sp.id);
        } catch (e) {
          // One the server refuses for good stays on the phone, not on the server (tried again next sync); it never
          // holds up the others, or the server copy of a Space deleted here going.
          if (!isPermanent(e)) throw e;
        }
      }
    } finally {
      queueMade(); // what was made goes up, even if a later one failed
    }
  }

  /** The server copy of a Space deleted on this phone goes (its ideas were sent to their next home first). */
  async function deleteGone(): Promise<void> {
    for (const [id, e] of Object.entries(state().spaces)) {
      if (!e.personal || id === UNSORTED || store.getState().spaces[id]) continue;
      if (!on() || stopping) return;
      await remote.deleteSpace(e.server);
      const was = state();
      const next: SyncState = { ...was, spaces: Object.fromEntries(Object.entries(was.spaces).filter(([k]) => k !== id)) };
      if (!store.queuePushes([], { [SYNC_KEY]: JSON.stringify(next) })) throw new Error('Couldn’t save');
      tell(next);
    }
  }

  async function once(): Promise<boolean> {
    if (!remote.me() || store.isReadOnly()) return false;
    const whole = on();
    let ok = true;
    try {
      await pull();
    } catch {
      ok = false;
    }
    // Only after a pull (it finds what's already there), and only if it was on before that pull began.
    if (ok && whole && on() && !stopping) {
      try {
        await ensureWhole();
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
        await deleteGone();
      } catch {
        ok = false;
      }
    }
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
    if (!store.queuePushes(pushes, { [SYNC_KEY]: JSON.stringify(next), ...homesKv(homesAfter(homes, pushes)) })) throw new Error('Couldn’t save');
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
        const next: SyncState = { cursor: was.cursor, spaces: { ...was.spaces, [spaceId]: { server, owner: true } } };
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
      if (s.owner) await remote.deleteSpace(s.server);
      else await remote.leave(s.server);
      leaving.add(spaceId); // your own choice: it goes, even with edits still waiting
      await sync.now();
    },

    async enableWhole() {
      if (!remote.me()) throw new Error('not signed in');
      if (!on()) {
        opts.backup?.(); // a copy of everything here, before anything changes
        // On, and the next pull starts over: personal Spaces and their rows skipped while it was off arrive.
        const s = state();
        if (!store.queuePushes([], { [WHOLE_KEY]: 'on', [WHOLE_TODO_KEY]: '[]', [WHOLE_SWEEP_KEY]: '', [SYNC_KEY]: JSON.stringify({ ...s, cursor: '0' }) })) throw new Error('Couldn’t save');
        tell(s);
      }
      await sync.now();
    },

    async disableWhole() {
      if (!remote.me()) throw new Error('not signed in');
      stopping = true;
      try {
        // Let a sync that's making things on the server finish first, so nothing is made after the delete.
        while (running) await running.catch(() => false);
        await remote.disableWhole();
        // One write: no longer linked, and off. Everything on the phone stays.
        const was = state();
        const next: SyncState = { ...was, spaces: Object.fromEntries(Object.entries(was.spaces).filter(([, e]) => !e.personal)) };
        if (!store.queuePushes([], { [SYNC_KEY]: JSON.stringify(next), [WHOLE_KEY]: 'off', [WHOLE_TODO_KEY]: '[]' })) throw new Error('Couldn’t save');
        tell(next);
      } finally {
        stopping = false;
      }
    },
  };
  return sync;
}

/**
 * Delete everything, with whole-Budge sync on: the server copy goes first (one call). If that fails it throws and
 * nothing here is deleted. Off, it's the store's delete as before, with no server call.
 */
export async function deleteEverything(store: Store, sync: Sync): Promise<boolean> {
  if (wholeOn(store.getState().kv)) await sync.disableWhole();
  return store.deleteEverything();
}

/**
 * An import or restore that replaces everything here, with whole-Budge sync on: the server copy goes first (if that
 * fails it throws and `replace` never runs), then `replace`, then it's turned on again (a backup first, as always), so
 * the server holds the new Budge and nothing from before. Off, it's just `replace`, with no server call. If `replace`
 * throws, it's still turned back on, and the error passes on. `stillOff`: it couldn't be turned back on (signed out, or
 * it couldn't save) — the switch shows off, nothing here is affected, and the person should be told.
 */
export async function replaceEverything<T>(store: Store, sync: Sync, replace: () => T, stillOff?: () => void): Promise<T> {
  if (!wholeOn(store.getState().kv)) return replace();
  await sync.disableWhole();
  try {
    return replace();
  } finally {
    // The switch stays as the person set it.
    await sync.enableWhole().catch(() => stillOff?.());
  }
}
