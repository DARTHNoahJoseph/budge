/**
 * Budge 2 — the orb's page fan. Tap the orb and the pages fan out around it like a clock face:
 * Home at 9, Today at 11, Calendar at 1, Settings at 3. In the top half of the screen it opens downward
 * (9, 7, 5, 3); near a side it shifts in so every page stays fully on screen. Pure.
 */
import type { Point, Screen } from './geometry';

/** Diameter of one page button. */
export const FAN_ITEM = 56;
const EDGE = 8;

export function fanMenuRadius(orbSize: number): number {
  return orbSize / 2 + FAN_ITEM / 2 + 18;
}

/** Centres of the four pages, in MENU order. */
export function placeOrbFan(c: Point, orbSize: number, s: Screen): Point[] {
  const r = fanMenuRadius(orbSize);
  const up = c.y > s.h / 2;
  const hours = up ? [9, 11, 1, 3] : [9, 7, 5, 3];
  const pts = hours.map((h) => {
    const a = (h * 30 * Math.PI) / 180; // clockwise from 12
    return { x: c.x + r * Math.sin(a), y: c.y - r * Math.cos(a) };
  });
  // Keep the whole fan on screen: shift it as one piece, so its shape stays.
  const minX = Math.min(...pts.map((p) => p.x)) - FAN_ITEM / 2;
  const maxX = Math.max(...pts.map((p) => p.x)) + FAN_ITEM / 2;
  const dx = minX < EDGE ? EDGE - minX : maxX > s.w - EDGE ? s.w - EDGE - maxX : 0;
  const minY = Math.min(...pts.map((p) => p.y)) - FAN_ITEM / 2;
  const maxY = Math.max(...pts.map((p) => p.y)) + FAN_ITEM / 2 + 14; // room for the label
  const top = s.insets.top + EDGE;
  const bottom = s.h - s.insets.bottom - EDGE;
  const dy = minY < top ? top - minY : maxY > bottom ? bottom - maxY : 0;
  return pts.map((p) => ({ x: p.x + dx, y: p.y + dy }));
}
