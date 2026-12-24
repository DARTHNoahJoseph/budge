/**
 * Budge 2 — whole-Budge sync (opt-in, `WHOLE_KEY`): the parts of the sync engine (engine.ts) that keep every Space of
 * this person's on the server as an owner-only "personal" server Space, and ideas in no Space in one hidden unsorted
 * Space (`UNSORTED`).
 *
 * Turning it on backs the phone up first, then each sync makes on the server whatever's missing (`ensureWhole`) and
 * queues its ideas, and deletes the server copy of a Space deleted here (`deleteGone`). An idea found both in a Space of
 * this person's and in one they share becomes two (`part`). Turning it off does that first, then deletes the server
 * copy in one server call; nothing on the phone is deleted, ever. With it off, none of this does anything except turning
 * it on (`turnOn`), `part` before a Space stops being shared and, once it was turned off on another phone of yours, the
 * one sweep this phone still owes the server (`sweep`); `deleteEverything` / `replaceEverything` are then just the
 * store's delete and the replace, with no server call.
 *
 * `createSync` builds these once, with what they read from it (`WholeContext`), and calls through them.
 */
import type { Row } from '../data/rows';
import type { Store } from '../data/store';
import { homeSpace, homesAfter, placementsFor, rehome, serverRow, UNSORTED, type Push, type SharedMap, type View } from '../logic/sync/outgoing';
import type { incoming, Pulled, SyncState } from '../logic/sync/incoming';
import { dead } from '../logic/sync/copies';
import { apart } from '../logic/sync/keep';
import { fitName, homesKv, isPermanent, personalOf, readHomes, sharedMap, SYNC_KEY } from './state';
import type { BatchOp, BatchResult, Remote, Sync } from './engine';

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

/**
 * '1': an idea was found live both in a Space of this person's own and in another, and is still to become two (`part`).
 * Saved with the pull that finds it: an app killed in between does it next time. Never set (an app from before this, or
 * a new phone): there may be some no pull will ever bring again, so that's looked for once. '': done.
 */
export const APART_KEY = 'sync.whole.apart';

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

type Entry = SyncState['spaces'][string];

/** What the whole-Budge parts read from `createSync`. */
export interface WholeContext {
  store: Store;
  remote: Remote;
  /** The sync state as saved now. */
  state: () => SyncState;
  /** Whole-Budge sync is on here now. */
  on: () => boolean;
  /** Tells the app which Spaces sync now. */
  tell: (s: SyncState) => void;
  /** The engine's pull (`full`: from the very start): what the server sent, or null if it wasn't applied here. */
  pull: (full?: boolean) => Promise<Pulled | null>;
  /** Sends one batch in one call (one transaction). */
  send: (ops: BatchOp[]) => Promise<BatchResult[]>;
  /** Turning off: nothing new is made on the server meanwhile. */
  stopping: () => boolean;
}

export function createWhole(ctx: WholeContext) {
  const { store, remote, state, on, tell, pull, send, stopping } = ctx;

  /**
   * Your own Spaces deleted on this phone whose server copy is still to go (deleteGone): left out of the pull, or it
   * would bring them back; they stay linked until their server copy is deleted.
   * (Not one shared meanwhile from another phone of yours: its row says so, and then it stays, for the others.)
   */
  function going(pulled: Pulled, was: SyncState): [string, Entry][] {
    const stillPersonal = (server: string) => !pulled.spaces.some((sp) => String(sp.id) === server && !sp.personal);
    return Object.entries(was.spaces).filter(([id, e]) => e.personal && id !== UNSORTED && !store.getState().spaces[id] && stillPersonal(e.server));
  }

  /** The pull without the Spaces `going`, and everything in them. */
  function leaveOut(pulled: Pulled, going: readonly [string, Entry][]): Pulled {
    if (!going.length) return pulled;
    const gone = new Set(going.map(([, e]) => e.server));
    const keep = (row: Row) => !gone.has(String(row.space_id));
    return {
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

  /**
   * Turned off on another phone of yours, and this phone still owes the server a sweep (`WHOLE_SWEEP_KEY`), for
   * anything it made in a race with that turn-off.
   */
  async function sweep(mineUnsorted: boolean): Promise<void> {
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
  function leftBehind(r: ReturnType<typeof incoming>, view: View, after: SharedMap): Push[] {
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
  function link(id: string, entry: Entry): void {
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
   * every phone of yours links that Space to its own copy of it, or takes it with that id (incoming.ts). The server
   * keeps one per tag, so a duplicate means it's there.
   */
  async function makePersonal(id: string): Promise<void> {
    if (!store.queuePushes([], addTodo(id))) throw new Error('Couldn’t save');
    const sp = store.getState().spaces[id];
    let server: string;
    try {
      server = await remote.createSpace({ name: fitName(sp.name), color: sp.color, symbol: sp.symbol, client_ref: id, personal: true });
    } catch (e) {
      if ((e as { code?: string } | null)?.code !== '23505') throw e;
      // Already made (another phone of yours turning it on at the same time): fetch everything, which links it by its tag.
      await pull(true);
      if (!state().spaces[id]) throw e;
      return;
    }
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
        if (!on() || stopping()) return;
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
      if (!e.personal || id === UNSORTED || store.getState().spaces[id] || !ready.has(e.server)) continue;
      if (!on() || stopping()) return;
      await remote.deleteSpace(e.server);
      const was = state();
      const next: SyncState = { ...was, spaces: Object.fromEntries(Object.entries(was.spaces).filter(([k]) => k !== id)) };
      if (!store.queuePushes([], { [SYNC_KEY]: JSON.stringify(next) })) throw new Error('Couldn’t save');
      tell(next);
    }
  }

  /** On, and the next pull starts over: personal Spaces and their rows skipped while it was off arrive. */
  function turnOn(): void {
    const s = state();
    // An idea that lived in a Space of this person's own when it was on before lives nowhere on the server now.
    const homes = new Map([...readHomes(store.getState().kv)].filter(([, sp]) => s.spaces[sp] && !s.spaces[sp].personal));
    if (!store.queuePushes([], { ...homesKv(homes), [WHOLE_KEY]: 'on', [WHOLE_TODO_KEY]: '[]', [WHOLE_SWEEP_KEY]: '', [SYNC_KEY]: JSON.stringify({ ...s, cursor: '0' }) })) throw new Error('Couldn’t save');
    tell(s);
  }

  /** Spaces of this person's own (server ids) deleted on this phone, whose server copy is still to go. */
  const deleted = () => Object.entries(state().spaces).filter(([id, e]) => e.personal && id !== UNSORTED && !store.getState().spaces[id]).map(([, e]) => e.server);
  /** Whether `part` is due: an idea to make two of was found (or never looked for), or a Space goes, and there may be one in it. */
  const toPart = () => store.getState().kv[APART_KEY] !== '' || deleted().length > 0;

  /** Spaces deleted here (server ids) with nothing in them any more that would be lost. */
  let ready: ReadonlySet<string> = new Set();

  /**
   * Every idea live both in a Space of this person's own (or one about to go: `going`, server ids) and in another
   * becomes two (keep.ts `apart`), on the server first and then here, by the pull after it. Nothing of it is queued, so
   * nothing can be sent late. The old copies go only once the server has every row of the new idea: if it refused one,
   * that idea is left as it is, to try again with the next sync (false: one was). `read`: everything, if it's just been
   * pulled. If it can't be read or sent it throws; what's been done holds, and the rest is done next time.
   */
  async function part(read?: Pulled, going: readonly string[] = []): Promise<boolean> {
    const pulled = read ?? (await pull(true));
    const me = remote.me();
    if (!pulled || !me) throw new Error('Couldn’t read everything first');
    const lost = new Set(deleted());
    ready = new Set();
    const queue = store.pendingPushes(100000);
    const all = apart({ pulled, state: state(), whole: on(), me, going: new Set([...going, ...lost]), lost, queue, view: store.syncView() });
    let done = true;
    for (let i = 0; i < all.length; i += 10) {
      const some = all.slice(i, i + 10); // (a few at a time: each can have a few hundred rows)
      const results = await send(some.flatMap((x) => x.make));
      let at = 0;
      const landed = some.filter(({ make }) => results.slice(at, (at += make.length)).every((r) => r.ok && !r.refused?.length));
      if (landed.length < some.length) done = false;
      await send(landed.flatMap((x) => x.then));
    }
    if (done) {
      ready = lost;
      // (One that a move here is still to make so stays noted: it can be two only once that's sent.)
      const later = queue.some((p) => p.table === 'folders' && p.kind === 'whole' && pulled.folders.some((r) => r.id === p.id && !dead(r)));
      if (!later && store.getState().kv[APART_KEY] !== '') store.queuePushes([], { [APART_KEY]: '' });
    }
    if (all.length) await pull(going.length > 0); // (everything, for a shared Space that goes: who made the new ones is in it)
    return done;
  }

  /** What only the server copy says is an idea here first; then it's deleted (one call; throws if it fails, still on). */
  async function turnOff(): Promise<void> {
    if (!(await part(undefined, Object.values(state().spaces).filter((e) => e.personal).map((e) => e.server)))) throw new Error('Couldn’t keep everything first');
    await remote.disableWhole();
    // One write: no longer linked, and off. Everything on the phone stays. The next pull starts over: an idea on its way
    // here to a Space of their own, which another phone has shared meanwhile, is theirs alone now, and becomes two by it.
    const was = state();
    const next: SyncState = { ...was, cursor: '0', spaces: Object.fromEntries(Object.entries(was.spaces).filter(([, e]) => !e.personal)) };
    if (!store.queuePushes([], { [SYNC_KEY]: JSON.stringify(next), [WHOLE_KEY]: 'off', [WHOLE_TODO_KEY]: '[]' })) throw new Error('Couldn’t save');
    tell(next);
  }

  return { ensureWhole, deleteGone, leftBehind, makeUnsorted, makePersonal, queueMade, link, addTodo, turnOn, turnOff, toPart, part, going, leaveOut, sweep };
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
