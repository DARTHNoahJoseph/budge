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
