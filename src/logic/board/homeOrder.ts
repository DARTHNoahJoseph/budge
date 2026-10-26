/**
 * Budge 2 — your own order on Home (founder, 2026-10-26): in Select / tuck mode, drag an idea by its ≡ to any place
 * within its urgency — first, last, or between two others. Urgency still decides the groups: an idea dropped among
 * another urgency's ideas goes back where it belongs. Applies to Home's Urgency order (the default); Recent,
 * Created and A–Z are sorts of their own.
 *
 * The order is this phone's view (kv `home.order`, a JSON list of idea ids, earlier = higher), like Tucked away: it
 * never reorders anyone else's Home. Within an urgency, ideas you haven't placed (new ones) come first, newest on
 * top; placed ones follow in your order. Pure.
 */

export const ORDER_KEY = 'home.order';

/** The saved order as id → place (0 is first); junk is dropped. */
export function parseOrder(raw: string | undefined | null): Map<string, number> {
  const out = new Map<string, number>();
  try {
    const v = raw ? JSON.parse(raw) : [];
    if (Array.isArray(v)) for (const x of v) if (typeof x === 'string' && x && !out.has(x)) out.set(x, out.size);
  } catch {
    // junk: no order
  }
  return out;
}

/** Within one urgency: unplaced ideas first (by `fallback`), then placed ones in your order. */
export function byPlace(rank: ReadonlyMap<string, number>, a: { id: string }, b: { id: string }): number {
  const ra = rank.get(a.id);
  const rb = rank.get(b.id);
  if (ra === undefined && rb === undefined) return 0;
  if (ra === undefined) return -1;
  if (rb === undefined) return 1;
  return ra - rb;
}

export type Row = { id: string; y: number; h: number; gravity: number | null };
export type OrderDrop = { kind: 'order'; before: string | null } | { kind: 'none' };

/**
 * Where an idea dragged among Home's ideas (not the pins) lands: before another idea of the same urgency, or at the
 * end of that urgency (`before: null`) — or nowhere, if the finger is outside its urgency's stretch of the list.
 * `rows` are the ideas as shown, top to bottom (window coordinates); `gap` the space between cards.
 */
export function orderDrop(i: { finger: { y: number }; id: string; rows: Row[]; gap: number }): OrderDrop {
  const me = i.rows.find((r) => r.id === i.id);
  if (!me) return { kind: 'none' };
  const group = i.rows.filter((r) => r.gravity === me.gravity);
  const top = Math.min(...group.map((r) => r.y)) - i.gap / 2;
  const bottom = Math.max(...group.map((r) => r.y + r.h)) + i.gap / 2;
  const y = i.finger.y;
  if (y < top || y > bottom) return { kind: 'none' };
  const next = group.filter((r) => r.id !== i.id).find((r) => r.y + r.h / 2 > y);
  return { kind: 'order', before: next?.id ?? null };
}

/** The urgency's ideas after moving `id` before `before` (null: to its end). */
export function moved(group: readonly string[], id: string, before: string | null): string[] {
  const rest = group.filter((x) => x !== id);
  const at = before === null ? rest.length : rest.indexOf(before);
  return at < 0 ? [...group] : [...rest.slice(0, at), id, ...rest.slice(at)];
}

/** Whether the move changes anything. */
export function moves(group: readonly string[], id: string, before: string | null): boolean {
  return moved(group, id, before).some((x, k) => x !== group[k]);
}

/**
 * The saved order after placing one urgency's ideas (as shown, after a move) in this order. They're taken out of
 * the list and put back together where the first of them was (or at the end); ideas that no longer exist drop out.
 * Ideas hidden by a Space keep their places. Null when nothing changes.
 */
export function withGroupOrder(raw: string | undefined | null, group: readonly string[], exists: (id: string) => boolean): string | null {
  const before = [...parseOrder(raw).keys()];
  const inGroup = new Set(group);
  const kept = before.filter((id) => exists(id));
  const first = kept.findIndex((id) => inGroup.has(id));
  const others = kept.filter((id) => !inGroup.has(id));
  const at = first < 0 ? others.length : kept.slice(0, first).filter((id) => !inGroup.has(id)).length;
  const next = [...others.slice(0, at), ...group.filter(exists), ...others.slice(at)];
  return next.length === before.length && next.every((x, k) => x === before[k]) ? null : JSON.stringify(next);
}
