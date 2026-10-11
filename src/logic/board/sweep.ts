/**
 * Drag to select several (Things): in Select, hold on a card and drag up or down — every card between where the
 * finger started and where it is now takes the started card's new state (selected, or not). Pure; window coordinates.
 */
export function sweep(rows: { id: string; y: number; h: number }[], picked: string[], fromY: number, toY: number): string[] {
  const at = (y: number) => rows.find((r) => y >= r.y && y < r.y + r.h);
  const start = at(fromY);
  if (!start) return picked;
  const selecting = !picked.includes(start.id);
  const lo = Math.min(fromY, toY);
  const hi = Math.max(fromY, toY);
  const swept = new Set(rows.filter((r) => r.y + r.h > lo && r.y < hi).map((r) => r.id));
  swept.add(start.id);
  if (selecting) return [...picked, ...rows.map((r) => r.id).filter((id) => swept.has(id) && !picked.includes(id))];
  return picked.filter((id) => !swept.has(id));
}
