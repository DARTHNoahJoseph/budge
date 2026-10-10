/** Budge 2 — ordering on the board. */

/** A position between a and b (fractional indexing); null means "the end on that side". */
export function between(a: number | null, b: number | null): number {
  if (a === null && b === null) return 1024;
  if (a === null) return (b as number) - 1024;
  if (b === null) return a + 1024;
  return (a + b) / 2;
}

type Placed = { id: string; pinOrder: number | null; touchedAt: number; completedAt: number | null };

/**
 * Home: pinned folders in their pin order, then the rest by last touched;
 * completed folders aren't on the board. Scoped to a Space when one is chosen —
 * and if that Space is gone, Home shows everything again (never an empty page).
 */
export function homeSections<F extends Placed>(
  s: { folders: Record<string, F>; folderSpaces: Record<string, string[]>; spaces: Record<string, unknown> },
  spaceId: string | null,
): { pinned: F[]; rest: F[]; spaceId: string | null } {
  const scope = spaceId && s.spaces[spaceId] ? spaceId : null;
  const live = Object.values(s.folders).filter(
    (f) => f.completedAt === null && (scope === null || (s.folderSpaces[f.id] ?? []).includes(scope)),
  );
  return {
    pinned: live.filter((f) => f.pinOrder !== null).sort((a, b) => a.pinOrder! - b.pinOrder!),
    rest: live.filter((f) => f.pinOrder === null).sort((a, b) => b.touchedAt - a.touchedAt),
    spaceId: scope,
  };
}

/** Completed: off the board, kept out of the way, newest first; scoped like the board. */
export function completedFolders<F extends Placed>(
  s: { folders: Record<string, F>; folderSpaces: Record<string, string[]>; spaces: Record<string, unknown> },
  spaceId: string | null,
): F[] {
  const scope = spaceId && s.spaces[spaceId] ? spaceId : null;
  return Object.values(s.folders)
    .filter((f) => f.completedAt !== null && (scope === null || (s.folderSpaces[f.id] ?? []).includes(scope)))
    .sort((a, b) => b.completedAt! - a.completedAt!);
}
