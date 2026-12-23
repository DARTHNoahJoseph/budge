/**
 * Budge 2 — what the sync keeps in the phone's kv (its state, members, who's signed in, and each idea's home), and the
 * small helpers both the engine (engine.ts) and whole-Budge sync (whole.ts) use. It imports neither, so the two never
 * import each other.
 */
import { EMPTY_SYNC, type Member, type SyncState } from '../logic/sync/incoming';
import type { Homes } from '../logic/sync/outgoing';

export const SYNC_KEY = 'sync.v1';
export const MEMBERS_KEY = 'sync.members';
/** Who's signed in on this phone (their day leaves out times assigned to someone else). */
export const ME_KEY = 'sync.me';
/** Where each shared folder lives on the server (folder id → phone Space id): its home stays put (outgoing.ts). */
export const HOMES_KEY = 'sync.homes';

export function readHomes(kv: Record<string, string>): Map<string, string> {
  try {
    const h = JSON.parse(kv[HOMES_KEY] ?? '{}') as Record<string, string>;
    return new Map(h && typeof h === 'object' ? Object.entries(h).filter(([, v]) => typeof v === 'string') : []);
  } catch {
    return new Map();
  }
}
export const homesKv = (h: Homes) => ({ [HOMES_KEY]: JSON.stringify(Object.fromEntries(h)) });

/**
 * The ideas made of another when that became two (keep.ts) that this phone has had, deleted ones too: one of those is
 * never news again. They stay for good, 31 characters for each idea that ever was in two places, as any phone can still
 * have one back; an import or Delete everything clears it, with the rest of `sync.*`.
 */
export const HAD_KEY = 'sync.had';
export function readHad(kv: Record<string, string>): Set<string> {
  try {
    const ids = JSON.parse(kv[HAD_KEY] ?? '[]') as unknown;
    return new Set(Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

/** Errors the server will give again however often it's asked (a rule or a constraint): don't retry those writes. */
export function isPermanent(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code ?? '';
  return /^(23|22|42)/.test(code); // integrity, data, permission / RLS
}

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

/** The longest Space name the server keeps (characters): a longer one goes up cut to fit (and comes back so). */
export const SPACE_NAME_MAX = 200;
export const fitName = (name: string) => [...name].slice(0, SPACE_NAME_MAX).join('');
