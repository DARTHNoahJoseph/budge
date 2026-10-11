/**
 * Updates grouped by the folder they're about (Linear's notifications by issue): a folder's updates sit together,
 * where its first — most urgent — one was, and say "2 for Gym". Updates about no folder stay where they were. Pure.
 */
export type Grouped<T> = T & { group?: { title: string; count: number; index: number } };

export function groupByFolder<T extends { id: string; about?: { id: string; title: string } }>(updates: T[]): Grouped<T>[] {
  const by = new Map<string, T[]>();
  for (const x of updates) if (x.about) by.set(x.about.id, [...(by.get(x.about.id) ?? []), x]);
  const out: Grouped<T>[] = [];
  const placed = new Set<string>();
  for (const x of updates) {
    if (!x.about) {
      out.push(x);
      continue;
    }
    if (placed.has(x.about.id)) continue;
    placed.add(x.about.id);
    const all = by.get(x.about.id)!;
    all.forEach((y, index) => out.push(all.length > 1 ? { ...y, group: { title: x.about!.title, count: all.length, index } } : y));
  }
  return out;
}
