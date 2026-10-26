/**
 * Budge 2 — motion. Two springs and nothing else: `snappy` for tools (never
 * overshoots) and `calm` for the orb and arrivals (soft, settles). With Reduce
 * Motion, movement becomes a crossfade of CROSSFADE_MS.
 */

export type SpringConfig = { damping: number; stiffness: number; mass: number };

export const SPRINGS = {
  snappy: { damping: 36, stiffness: 320, mass: 1 },
  calm: { damping: 14, stiffness: 90, mass: 1 },
} as const satisfies Record<string, SpringConfig>;

export const CROSSFADE_MS = 180;

/**
 * The one exception to "two springs" (founder, 2026-10-26): tuck mode's Cancel and Tuck boxes leap up from below
 * the screen like something jumping out of the water onto a dock — past their place, down with a small squash,
 * then a sway that settles upright. `land` overshoots on purpose; `sway` wobbles once or twice and stops.
 */
export const DOCK = {
  /** How far below its place a box starts, and how far past its place it leaps. */
  from: 140,
  leap: 12,
  leapMs: 300,
  land: { damping: 16, stiffness: 210, mass: 1 },
  /** Tilt it rises with (degrees; the left box leans left, the right box right), settled by `sway`. */
  tilt: 6,
  sway: { damping: 11, stiffness: 140, mass: 1 },
  /** The squash on landing (scale along y, from the bottom edge). */
  squash: 0.95,
  /** The right box follows the left by this much. */
  staggerMs: 80,
  sinkMs: 220,
} as const;

/**
 * Select / tuck mode: how cards narrow and widen. An eased glide rather than a spring (founder, 2026-10-26: smooth it
 * out) — slow in, long soft finish, so the whole list moves as one.
 */
export const NARROW_MS = 380;

/** ζ = c / (2·√(k·m)); ≥ 1 means no overshoot. */
export function dampingRatio(s: SpringConfig): number {
  return s.damping / (2 * Math.sqrt(s.stiffness * s.mass));
}
