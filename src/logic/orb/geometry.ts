/**
 * Budge — the orb's geometry. Pure, so every rule is tested in plain Node.
 *
 * Size: a quarter inch to an inch (iPhones draw about 160 points per inch),
 * starting at half an inch. The orb is kept inside the safe area, and its
 * spot is saved as fractions of the screen so it survives a new phone or a
 * rotation. dotAt is called on the UI thread by Reanimated, so it's a worklet.
 */

export const PT_PER_INCH = 160;
export const ORB_MIN = 40; // ¼"
export const ORB_MAX = 160; // 1"
export const ORB_DEFAULT = 80; // ½"
export const TOUCH_MIN = 44;
export const ORB_MARGIN = 12;
const STEP = 0.1;

export type Insets = { top: number; right: number; bottom: number; left: number };
export type Screen = { w: number; h: number; insets: Insets };
export type Point = { x: number; y: number };

export function clampSize(n: number): number {
  if (!Number.isFinite(n)) return ORB_DEFAULT;
  return Math.max(ORB_MIN, Math.min(ORB_MAX, n));
}

export function touchSize(size: number): number {
  return Math.max(size, TOUCH_MIN);
}

/** Keep the orb's touch area inside the safe area, with a margin. */
export function clampCenter(p: Point, size: number, s: Screen): Point {
  const half = touchSize(size) / 2;
  const minX = s.insets.left + ORB_MARGIN + half;
  const maxX = s.w - s.insets.right - ORB_MARGIN - half;
  const minY = s.insets.top + ORB_MARGIN + half;
  const maxY = s.h - s.insets.bottom - ORB_MARGIN - half;
  return {
    x: Math.max(minX, Math.min(maxX, p.x)),
    y: Math.max(minY, Math.min(maxY, p.y)),
  };
}

/** The orb starts in the top-left corner, nudged 1/16" in from the edge. */
export const ORB_START_NUDGE = PT_PER_INCH / 16;

export function defaultCenter(size: number, s: Screen): Point {
  const corner = clampCenter({ x: 0, y: 0 }, size, s);
  return clampCenter({ x: corner.x + ORB_START_NUDGE, y: corner.y }, size, s);
}

export function toFractions(p: Point, s: Screen): { fx: number; fy: number } {
  return { fx: p.x / s.w, fy: p.y / s.h };
}

export function fromFractions(f: { fx: number; fy: number }, size: number, s: Screen): Point {
  return clampCenter({ x: f.fx * s.w, y: f.fy * s.h }, size, s);
}

export type Direction = 'up' | 'down' | 'left' | 'right';

/** One VoiceOver move: 10% of the screen, stopping at the edges. */
export function step(p: Point, dir: Direction, size: number, s: Screen): Point {
  const dx = dir === 'left' ? -STEP * s.w : dir === 'right' ? STEP * s.w : 0;
  const dy = dir === 'up' ? -STEP * s.h : dir === 'down' ? STEP * s.h : 0;
  return clampCenter({ x: p.x + dx, y: p.y + dy }, size, s);
}

/** Where the orb is, in words, by thirds of the screen. */
export function describeSpot(p: Point, s: Screen): string {
  const col = p.x < s.w / 3 ? 'left' : p.x > (2 * s.w) / 3 ? 'right' : '';
  const row = p.y < s.h / 3 ? 'top' : p.y > (2 * s.h) / 3 ? 'bottom' : '';
  if (row && col) return `${row} ${col}`;
  return row || col || 'middle';
}

/**
 * One orbiting dot. tilt: how open its ellipse is (degrees; small = flat).
 * roll: the ellipse's turn in the screen plane (degrees). radius: its orbit as
 * a multiple of the sphere's radius.
 */
export type Dot = { period: number; tilt: number; phase: number; radius: number; roll: number };

/** Nudge, Mudge, Budge, Hudge, Judge — each on its own path, so their
 *  motion never lines up into a pattern. */
export const DOTS: readonly Dot[] = [
  { period: 5.2, tilt: 18, phase: 0.0, radius: 1.3, roll: -24 },
  { period: 6.1, tilt: 34, phase: 1.9, radius: 1.38, roll: 12 },
  { period: 7.0, tilt: 48, phase: 3.7, radius: 1.25, roll: 38 },
  { period: 7.9, tilt: 60, phase: 5.1, radius: 1.42, roll: -8 },
  { period: 8.8, tilt: 68, phase: 2.6, radius: 1.33, roll: 22 },
];

/**
 * Where a dot is at time t (seconds), relative to the sphere's centre, with
 * y down. Clockwise on screen; the lower half of its ellipse is the near
 * side, where it passes in front of the sphere, larger and brighter.
 */
export function dotAt(
  dot: Dot,
  t: number,
  orbRadius: number,
): { x: number; y: number; front: boolean; scale: number; opacity: number } {
  'worklet';
  const theta = (2 * Math.PI * t) / dot.period + dot.phase;
  const r = dot.radius * orbRadius;
  const ex = Math.cos(theta) * r;
  const depth = Math.sin(theta); // -1 far .. 1 near
  const ey = depth * r * Math.sin((dot.tilt * Math.PI) / 180);
  const roll = (dot.roll * Math.PI) / 180;
  const x = ex * Math.cos(roll) - ey * Math.sin(roll);
  const y = ex * Math.sin(roll) + ey * Math.cos(roll);
  const front = depth > 0;
  const scale = front ? 1 + 0.15 * depth : 1 + 0.2 * depth;
  const opacity = front ? 1 : 1 + 0.45 * depth;
  return { x, y, front, scale, opacity };
}
