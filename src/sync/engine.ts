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
 */
import type { Row } from '../data/rows';
import type { Pending, Store } from '../data/store';
import { homeSpace, serverRow, type Push, type SharedMap, type SyncTable } from '../logic/sync/outgoing';
import { EMPTY_SYNC, incoming, waitingFrom, type Member, type Pulled, type SyncState } from '../logic/sync/incoming';

export const SYNC_KEY = 'sync.v1';
export const MEMBERS_KEY = 'sync.members';

type ContentTable = Exclude<SyncTable, 'spaces'>;

export interface Remote {
  /** The signed-in person's id, or null. */
  me(): string | null;
  pull(cursor: string): Promise<Pulled>;
  /** Insert rows, or overwrite them whole (each carries its server space_id). */
  upsert(table: ContentTable, rows: Row[]): Promise<void>;
  /** Change only these fields of one row. */
  patch(table: ContentTable, spaceId: string, id: string, fields: Row): Promise<void>;
  /** Mark rows deleted. */
  tombstone(table: ContentTable, spaceId: string, ids: string[]): Promise<void>;
  createSpace(fields: { name: string; color: string; symbol: string | null }): Promise<string>;
  updateSpace(id: string, fields: Row): Promise<void>;
  /** Owner only: stop sharing (everyone else's copy goes). */
  deleteSpace(id: string): Promise<void>;
  invite(spaceId: string): Promise<string>;
  join(code: string, name: string): Promise<string>;
  leave(spaceId: string): Promise<void>;
}

/** Errors the server will give again however often it's asked (a rule or a constraint): don't retry those writes. */
export function isPermanent(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code ?? '';
  return /^(23|22|42)/.test(code); // integrity, data, permission / RLS
}

// Parents before children: a line needs its folder there first; an occurrence, its schedule.
const ORDER: SyncTable[] = ['spaces', 'folders', 'schedules', 'blocks', 'occurrences'];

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

/** Phone Space id → server id, for the Spaces that sync (the store's outgoing hook reads this). */
export function sharedMap(state: SyncState): Map<string, string> {
  return new Map(Object.entries(state.spaces).map(([id, s]) => [id, s.server]));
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
}

export function createSync(store: Store, remote: Remote, onShared: (shared: SharedMap) => void): Sync {
  let running: Promise<boolean> | null = null;
  let queued: Promise<boolean> | null = null;
  const sharing = new Map<string, Promise<string>>();
  const state = () => readState(store.getState().kv);
  onShared(sharedMap(state()));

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

  async function push(): Promise<void> {
    for (;;) {
      const batch = store.pendingPushes(200);
      if (!batch.length) return;
      const spaces = state().spaces;
      const byTable = new Map<SyncTable, Push[]>();
      for (const p of fold(batch).values()) {
        if (!spaces[p.spaceId]) continue; // no longer shared: nothing to send
        byTable.set(p.table, [...(byTable.get(p.table) ?? []), p]);
      }
      for (const table of ORDER) {
        const items = byTable.get(table) ?? [];
        if (table === 'spaces') {
          for (const p of items) if (p.row) await attempt(() => remote.updateSpace(spaces[p.spaceId].server, p.row!));
          continue;
        }
        const t = table as ContentTable;
        const server = (p: Push) => spaces[p.spaceId].server;
        // A whole row is also back from the dead if it was deleted there (an Undo, or a folder back in the Space).
        await sendRows(t, items.filter((p) => p.kind === 'whole').map((p) => ({ ...p.row!, space_id: server(p), deleted_at: null })));
        for (const p of items) if (p.kind === 'patch') await attempt(() => remote.patch(t, server(p), p.id, p.row!));
        const gone = new Map<string, string[]>();
        for (const p of items) if (p.kind === 'tombstone') gone.set(server(p), [...(gone.get(server(p)) ?? []), p.id]);
        for (const [space, ids] of gone) await attempt(() => remote.tombstone(t, space, ids));
      }
      store.donePushes(batch[batch.length - 1].seq);
    }
  }

  async function pull(): Promise<void> {
    const me = remote.me();
    if (!me) return;
    const gen = store.generation();
    const before = state();
    const pulled = await remote.pull(before.cursor);
    const waiting = waitingFrom(store.pendingPushes(100000));
    const positions = Object.values(store.getState().spaces).map((s) => s.position);
    const r = incoming(pulled, store.syncView(), state(), me, waiting, (positions.length ? Math.max(...positions) : 0) + 1);
    if (store.applyRemote(r.changes, { [SYNC_KEY]: JSON.stringify(r.state), [MEMBERS_KEY]: JSON.stringify(r.members) }, gen)) onShared(sharedMap(r.state));
  }

  async function once(): Promise<boolean> {
    if (!remote.me() || store.isReadOnly()) return false;
    let ok = true;
    try {
      await pull();
    } catch {
      ok = false;
    }
    try {
      await push();
    } catch {
      ok = false;
    }
    return ok;
  }

  async function share(spaceId: string): Promise<string> {
    if (!store.getState().spaces[spaceId]) throw new Error('No such Space');
    if (!state().spaces[spaceId]) {
      // If an earlier try made the Space on the server but its answer was lost, the next pull finds it (incoming.ts
      // matches an owned Space it doesn't know to this one) — so look before making another.
      if (state().sharing === spaceId) await sync.now();
      if (!state().spaces[spaceId]) {
        store.applyRemote([], { [SYNC_KEY]: JSON.stringify({ ...state(), sharing: spaceId }) });
        const sp = store.getState().spaces[spaceId];
        const server = await remote.createSpace({ name: sp.name, color: sp.color, symbol: sp.symbol });
        const now = state();
        const next: SyncState = { ...now, sharing: undefined, spaces: { ...now.spaces, [spaceId]: { server, owner: true } } };
        // Everything whose home is now this Space goes up — queued in the same write as the link itself.
        const view = store.syncView();
        const shared = sharedMap(next);
        const pushes: Push[] = [];
        for (const f of view.foldersIn(spaceId)) {
          if (homeSpace(view.spacesOf(f), shared) !== spaceId) continue;
          const folder = view.get('folders', f);
          if (!folder) continue;
          pushes.push({ kind: 'whole', table: 'folders', id: f, spaceId, row: serverRow('folders', folder) });
          for (const ch of view.childrenOf(f)) pushes.push({ kind: 'whole', table: ch.table, id: String(ch.row.id), spaceId, row: serverRow(ch.table, ch.row, view) });
        }
        if (!store.queuePushes(pushes, { [SYNC_KEY]: JSON.stringify(next) })) throw new Error('Couldn’t save');
        onShared(shared);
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
      if (s.owner) await remote.deleteSpace(s.server);
      else await remote.leave(s.server);
      await sync.now();
    },
  };
  return sync;
}
