/**
 * Budge 2 — the orb's fans. Tap the orb and its buttons spread evenly around it from 9 to 3 o'clock over
 * the top (four sit at 9, 11, 1, 3; five at 9, 10:30, 12, 1:30, 3). In the top half of the screen the
 * fan opens downward; near a side or the bottom it shifts as one piece so every button stays on screen.
 * The radius grows with the count so buttons never overlap. Pure.
 */
import type { Point, Screen } from './geometry';

/** Diameter of one button. */
export const FAN_ITEM = 56;
const EDGE = 8;
const GAP = 8;

export function fanMenuRadius(orbSize: number, count: number): number {
  const base = orbSize / 2 + FAN_ITEM / 2 + 18;
  if (count < 2) return base;
  const step = Math.PI / (count - 1); // the angle between neighbours over a half-circle
  const needed = (FAN_ITEM + GAP) / (2 * Math.sin(step / 2));
  return Math.max(base, needed);
}

/** Centres of `count` buttons, in order from 9 o'clock round to 3. */
export function placeOrbFan(c: Point, orbSize: number, s: Screen, count: number): Point[] {
  const r = fanMenuRadius(orbSize, count);
  const up = c.y > s.h / 2;
  const pts = Array.from({ length: count }, (_, i) => {
    const t = count === 1 ? 0.5 : i / (count - 1);
    // Clockwise from 12: 9 o'clock is 270°, 3 o'clock is 90° (via 12 going up, via 6 going down).
    const deg = up ? 270 + 180 * t : 270 - 180 * t;
    const a = (deg * Math.PI) / 180;
    return { x: c.x + r * Math.sin(a), y: c.y - r * Math.cos(a) };
  });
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

/** Which page a sliding finger is on: the nearest within reach, or -1. */
export function pageUnder(finger: Point, spots: Point[], reach = FAN_ITEM * 0.8): number {
  let best = -1;
  let bestD = reach;
  spots.forEach((p, i) => {
    const d = Math.hypot(finger.x - p.x, finger.y - p.y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}
