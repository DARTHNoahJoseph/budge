/**
 * Where a dragged line lands: by its centre against the middles of the other lines. Returns its new index
 * and the id it now goes before (null = last) — the shape store.moveBlock takes. Pure.
 */
export function dropTarget(
  ids: string[],
  tops: number[],
  heights: number[],
  from: number,
  dy: number,
): { index: number; before: string | null } {
  const centre = tops[from] + heights[from] / 2 + dy;
  const others = ids.map((id, i) => ({ id, mid: tops[i] + heights[i] / 2 })).filter((_, i) => i !== from);
  const index = others.filter((o) => o.mid < centre).length;
  return { index, before: others[index]?.id ?? null };
}

/** Where to draw the drop line: the top of the card it goes before, else under the last of the others. Pure. */
export function dropLineY(ids: string[], tops: number[], heights: number[], from: number, before: string | null): number {
  if (before !== null) return tops[ids.indexOf(before)] ?? 0;
  const last = ids.map((_, i) => i).filter((i) => i !== from).pop();
  return last === undefined ? 0 : tops[last] + heights[last];
}
