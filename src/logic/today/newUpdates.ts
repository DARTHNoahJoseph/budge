/** How many Updates appeared since the last look (the first look counts none as new). */
export function newSince(seen: string[] | null, ids: string[]): number {
  if (!seen) return 0;
  const had = new Set(seen);
  return ids.filter((id) => !had.has(id)).length;
}

export const SEEN_CAP = 200;

/** What was seen, after seeing `ids` (added, the oldest dropped past the cap); null when there's nothing new to note. */
export function withSeen(seen: string[] | null, ids: string[]): string[] | null {
  const had = new Set(seen ?? []);
  const add = ids.filter((id) => !had.has(id));
  if (seen && !add.length) return null;
  return [...(seen ?? []), ...add].slice(-SEEN_CAP);
}

/** The Updates to mark with a quiet dot: not seen when the page was last opened, and not looked at since. */
export function unseenIds(seenAtOpen: string[] | null, ids: string[], looked: Set<string>): string[] {
  if (!seenAtOpen) return [];
  const had = new Set(seenAtOpen);
  return ids.filter((id) => !had.has(id) && !looked.has(id));
}
