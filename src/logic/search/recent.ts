/** Recent searches (kv `search.recent`): newest first, no repeats (ignoring case), at most 8. */
export const MAX_RECENT = 8;
export function pushRecent(list: string[], query: string): string[] {
  const q = query.trim();
  if (!q) return list;
  return [q, ...list.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, MAX_RECENT);
}
