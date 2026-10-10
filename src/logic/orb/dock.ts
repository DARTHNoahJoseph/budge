/**
 * Budge 2 — the orb's home: bottom centre, where the tab bar sat. Tapping the orb opens the bar
 * (Home, Today, the orb, Calendar, Settings) around that spot. The orb can still be dragged anywhere.
 */
import type { Point, Screen } from './geometry';

export const BAR_HEIGHT = 64;
const SIDE = 16;

/** Bottom centre; low enough to sit in the bar, high enough to keep its touch area off the home indicator. */
export function dockCenter(size: number, s: Screen): Point {
  return { x: s.w / 2, y: s.h - Math.max(s.insets.bottom, 12) - size / 2 + 8 };
}

/** The bar that opens around the docked orb. */
export function barFrame(size: number, s: Screen): { left: number; top: number; width: number; height: number } {
  const c = dockCenter(size, s);
  return { left: SIDE, top: c.y - BAR_HEIGHT / 2, width: s.w - SIDE * 2, height: BAR_HEIGHT };
}

/** Whether the orb is at (or very near) its dock. */
export function isDocked(p: Point, size: number, s: Screen): boolean {
  const d = dockCenter(size, s);
  return Math.hypot(p.x - d.x, p.y - d.y) < 12;
}
