/**
 * Budge 2 — the orb's home: bottom centre, where the tab bar sat. Tapping the orb fans the pages out
 * around it (src/logic/orb/fanMenu.ts). The orb can still be dragged anywhere.
 */
import type { Point, Screen } from './geometry';

/** Bottom centre; low enough to sit in the bar, high enough to keep its touch area off the home indicator. */
export function dockCenter(size: number, s: Screen): Point {
  return { x: s.w / 2, y: s.h - Math.max(s.insets.bottom, 12) - size / 2 + 8 };
}

/** Whether the orb is at (or very near) its dock. */
export function isDocked(p: Point, size: number, s: Screen): boolean {
  const d = dockCenter(size, s);
  return Math.hypot(p.x - d.x, p.y - d.y) < 12;
}
