/** Budge 2 — ordering on the board. */
import { gravityForColor } from '../folder/urgency';
import { byPlace } from './homeOrder';

/** A position between a and b (fractional indexing); null means "the end on that side". */
export function between(a: number | null, b: number | null): number {
  if (a === null && b === null) return 1024;
  if (a === null) return (b as number) - 1024;
  if (b === null) return a + 1024;
  return (a + b) / 2;
}

type Placed = { id: string; pinOrder: number | null; touchedAt: number; completedAt: number | null; title?: string; createdAt?: number; color?: string | null; gravity?: number | null };

/**
 * How Home is ordered (pins always keep their own order) and an optional color filter, composed with the Space.
 * Most urgent first unless another order is chosen.
 */
export type HomeView = { sort: 'urgent' | 'recent' | 'created' | 'title'; color: string | null };
export const DEFAULT_HOME_VIEW: HomeView = { sort: 'urgent', color: null };
const SORTS: readonly HomeView['sort'][] = ['urgent', 'recent', 'created', 'title'];

export function parseHomeView(raw: string | undefined): HomeView {
  try {
    const v = raw ? JSON.parse(raw) : null;
    return {
      sort: SORTS.includes(v?.sort) ? v.sort : DEFAULT_HOME_VIEW.sort,
      color: typeof v?.color === 'string' ? v.color : null,
    };
  } catch {
    return DEFAULT_HOME_VIEW;
  }
}

/** The urgency filter is stored as its character hex, and matched by gravity (a hex that isn't an urgency matches nothing). */
const inScope = (s: { folderSpaces: Record<string, string[]> }, scope: string | null, color: string | null) => {
  const gravity = color === null ? null : gravityForColor(color);
  return (f: Placed) =>
    (scope === null || (s.folderSpaces[f.id] ?? []).includes(scope)) && (color === null || (gravity !== null && f.gravity === gravity));
};

const NO_RANK: ReadonlyMap<string, number> = new Map();
const order = (sort: HomeView['sort'], rank: ReadonlyMap<string, number>) =>
  sort === 'urgent'
    // Judge (5) to Nudge (1); not set yet goes last. Same urgency: your own order (src/logic/board/homeOrder.ts) —
    // ideas you haven't placed first, last touched on top — then the ones you placed.
    ? (a: Placed, b: Placed) => (b.gravity ?? 0) - (a.gravity ?? 0) || byPlace(rank, a, b) || b.touchedAt - a.touchedAt
    : ORDER[sort];
const ORDER: Record<HomeView['sort'], (a: Placed, b: Placed) => number> = {
  urgent: (a, b) => (b.gravity ?? 0) - (a.gravity ?? 0) || b.touchedAt - a.touchedAt,
  recent: (a, b) => b.touchedAt - a.touchedAt,
  created: (a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0),
  title: (a, b) => (a.title ?? '').localeCompare(b.title ?? '', undefined, { sensitivity: 'base' }) || b.touchedAt - a.touchedAt,
};

/**
 * Home: pinned folders in their pin order, then the rest — most urgent first unless another order is chosen;
 * completed and tucked-away folders aren't on the board. Scoped to a Space when one is chosen (and to a color, when
 * one is) — and if that Space is gone, Home shows everything again (never an empty page).
 */
export function homeSections<F extends Placed>(
  s: { folders: Record<string, F>; folderSpaces: Record<string, string[]>; spaces: Record<string, unknown> },
  spaceId: string | null,
  view: HomeView = DEFAULT_HOME_VIEW,
  tucked: ReadonlySet<string> = new Set(),
  rank: ReadonlyMap<string, number> = NO_RANK,
): { pinned: F[]; rest: F[]; spaceId: string | null } {
  const scope = spaceId && s.spaces[spaceId] ? spaceId : null;
  const ok = inScope(s, scope, view.color);
  const live = Object.values(s.folders).filter((f) => f.completedAt === null && !tucked.has(f.id) && ok(f));
  return {
    pinned: live.filter((f) => f.pinOrder !== null).sort((a, b) => a.pinOrder! - b.pinOrder!),
    rest: live.filter((f) => f.pinOrder === null).sort(order(view.sort, rank)),
    spaceId: scope,
  };
}

/** Completed: off the board, kept out of the way, newest first; scoped like the board. */
export function completedFolders<F extends Placed>(
  s: { folders: Record<string, F>; folderSpaces: Record<string, string[]>; spaces: Record<string, unknown> },
  spaceId: string | null,
  color: string | null = null,
): F[] {
  const scope = spaceId && s.spaces[spaceId] ? spaceId : null;
  const ok = inScope(s, scope, color);
  return Object.values(s.folders)
    .filter((f) => f.completedAt !== null && ok(f))
    .sort((a, b) => b.completedAt! - a.completedAt!);
}

/** Tucked away (src/logic/board/tucked.ts): unfinished, off the board, in Home's order; scoped like the board. */
export function tuckedFolders<F extends Placed>(
  s: { folders: Record<string, F>; folderSpaces: Record<string, string[]>; spaces: Record<string, unknown> },
  spaceId: string | null,
  tucked: ReadonlySet<string>,
  view: HomeView = DEFAULT_HOME_VIEW,
  rank: ReadonlyMap<string, number> = NO_RANK,
): F[] {
  const scope = spaceId && s.spaces[spaceId] ? spaceId : null;
  const ok = inScope(s, scope, view.color);
  return Object.values(s.folders)
    .filter((f) => f.completedAt === null && tucked.has(f.id) && ok(f))
    .sort(order(view.sort, rank));
}
