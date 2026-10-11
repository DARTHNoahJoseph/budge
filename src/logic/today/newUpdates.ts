/** How many Updates appeared since the last look (the first look counts none as new). */
export function newSince(seen: string[] | null, ids: string[]): number {
  if (!seen) return 0;
  const had = new Set(seen);
  return ids.filter((id) => !had.has(id)).length;
}
