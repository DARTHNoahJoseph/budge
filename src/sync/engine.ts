/**
 * Budge 2 — shared-Space sync (Phase 8): sends what's queued, then pulls what changed.
 *
 * The phone answers first, always (Q1): every edit is saved and queued on the phone in one transaction; this only
 * moves the queue to the server and the server's changes back. Nothing here blocks the screen, and a failure leaves
 * everything queued for next time (Q4: nothing is lost). Only Spaces this person shared or joined ever sync.
 *
 * The network is behind `Remote` so this can be tested without one (src/sync/remote.ts is Supabase's).
 */
import type { Row } from '../data/rows';
import type { Pending, Store } from '../data/store';
import { homeSpace, serverRow, type Push, type SyncTable } from '../logic/sync/outgoing';
import { EMPTY_SYNC, incoming, type Member, type Pulled, type SyncState } from '../logic/sync/incoming';

export const SYNC_KEY = 'sync.v1';
export const MEMBERS_KEY = 'sync.members';

export interface Remote {
  /** The signed-in person's id, or null. */
  me(): string | null;
  pull(cursor: string): Promise<Pulled>;
  /** Insert or update rows (each carries its server space_id). */
  upsert(table: Exclude<SyncTable, 'spaces'>, rows: Row[]): Promise<void>;
  /** Mark rows deleted. */
  tombstone(table: Exclude<SyncTable, 'spaces'>, spaceId: string, ids: string[]): Promise<void>;
  createSpace(fields: { name: string; color: string; symbol: string | null }): Promise<string>;
  updateSpace(id: string, fields: { name: string; color: string; symbol: string | null }): Promise<void>;
  /** Owner only: stop sharing (everyone else's copy goes). */
  deleteSpace(id: string): Promise<void>;
  invite(spaceId: string): Promise<string>;
  join(code: string, name: string): Promise<string>;
  leave(spaceId: string): Promise<void>;
}

/** Errors the server will give again however often it's asked (a rule or a constraint): don't retry those rows. */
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

/** The phone ids of the Spaces that sync (the store's outgoing hook reads this). */
export function sharedIds(state: SyncState): Set<string> {
  return new Set(Object.keys(state.spaces));
}

export interface Sync {
  /** Send, then pull. Resolves false if it couldn't reach the server (everything stays queued). */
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

export function createSync(store: Store, remote: Remote, onShared: (ids: Set<string>) => void): Sync {
  let running: Promise<boolean> | null = null;
  const state = () => readState(store.getState().kv);
  const save = (s: SyncState) => {
    onShared(sharedIds(s));
    return store.applyRemote([], { [SYNC_KEY]: JSON.stringify(s) });
  };
  onShared(sharedIds(state()));

  async function push(): Promise<void> {
    for (;;) {
      const batch = store.pendingPushes(200);
      if (!batch.length) return;
      const spaces = state().spaces;
      // The newest write of each row wins within a batch.
      const latest = new Map<string, Pending>();
      for (const p of batch) latest.set(`${p.table}\u0001${p.id}`, p);
      const byTable = new Map<SyncTable, Pending[]>();
      for (const p of latest.values()) {
        if (!spaces[p.spaceId]) continue; // no longer shared: nothing to send
        byTable.set(p.table, [...(byTable.get(p.table) ?? []), p]);
      }
      for (const table of ORDER) {
        const items = byTable.get(table) ?? [];
        if (!items.length) continue;
        if (table === 'spaces') {
          for (const p of items) {
            if (!p.row) continue; // a Space stops being shared only through leave()
            await remote.updateSpace(spaces[p.spaceId].server, { name: String(p.row.name), color: String(p.row.color), symbol: (p.row.symbol as string | null) ?? null });
          }
          continue;
        }
        const t = table as Exclude<SyncTable, 'spaces'>;
        const ups = items.filter((p) => p.row).map((p) => ({ ...p.row!, space_id: spaces[p.spaceId].server }));
        await sendRows(t, ups);
        const gone = new Map<string, string[]>();
        for (const p of items) if (!p.row) gone.set(spaces[p.spaceId].server, [...(gone.get(spaces[p.spaceId].server) ?? []), p.id]);
        for (const [space, ids] of gone) await remote.tombstone(t, space, ids);
      }
      store.donePushes(batch[batch.length - 1].seq);
    }
  }

  // A batch the server refuses for good is sent row by row, so one bad row can't hold up the rest forever.
  async function sendRows(table: Exclude<SyncTable, 'spaces'>, rows: Row[]): Promise<void> {
    if (!rows.length) return;
    try {
      await remote.upsert(table, rows);
    } catch (e) {
      if (!isPermanent(e) || rows.length === 1) {
        if (isPermanent(e)) return; // this row can't be stored there; the phone keeps it
        throw e;
      }
      for (const r of rows) await sendRows(table, [r]);
    }
  }

  async function pull(): Promise<void> {
    const me = remote.me();
    if (!me) return;
    const before = state();
    const pulled = await remote.pull(before.cursor);
    const waiting = new Set(store.pendingPushes(100000).map((p) => `${p.table}\u0001${p.id}`));
    const positions = Object.values(store.getState().spaces).map((s) => s.position);
    const r = incoming(pulled, store.syncView(), before, me, waiting, (positions.length ? Math.max(...positions) : 0) + 1);
    if (store.applyRemote(r.changes, { [SYNC_KEY]: JSON.stringify(r.state), [MEMBERS_KEY]: JSON.stringify(r.members) })) onShared(sharedIds(r.state));
  }

  async function once(): Promise<boolean> {
    if (!remote.me()) return false;
    try {
      await push();
      await pull();
      return true;
    } catch {
      return false;
    }
  }

  const sync: Sync = {
    now() {
      running ??= once().finally(() => (running = null));
      return running;
    },

    async share(spaceId) {
      const sp = store.getState().spaces[spaceId];
      if (!sp) throw new Error('No such Space');
      const s = state();
      if (!s.spaces[spaceId]) {
        const server = await remote.createSpace({ name: sp.name, color: sp.color, symbol: sp.symbol });
        const next: SyncState = { ...s, spaces: { ...s.spaces, [spaceId]: { server, owner: true } } };
        save(next);
        // Everything whose home is now this Space goes up.
        const view = store.syncView();
        const shared = sharedIds(next);
        const pushes: Push[] = [];
        for (const f of view.foldersIn(spaceId)) {
          if (homeSpace(view.spacesOf(f), shared) !== spaceId) continue;
          const folder = view.get('folders', f);
          if (!folder) continue;
          pushes.push({ table: 'folders', id: f, spaceId, row: serverRow('folders', folder, spaceId) });
          for (const ch of view.childrenOf(f)) pushes.push({ table: ch.table, id: String(ch.row.id), spaceId, row: serverRow(ch.table, ch.row, spaceId) });
        }
        store.queuePushes(pushes);
        await sync.now();
      }
      return remote.invite(state().spaces[spaceId].server);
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
