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
  leap: 16,
  leapMs: 230,
  land: { damping: 11, stiffness: 260, mass: 1 },
  /** Tilt it rises with (degrees; the left box leans left, the right box right), settled by `sway`. */
  tilt: 9,
  sway: { damping: 7, stiffness: 170, mass: 1 },
  /** The squash on landing (scale along y, from the bottom edge). */
  squash: 0.92,
  /** The right box follows the left by this much. */
  staggerMs: 70,
  sinkMs: 170,
} as const;

/** ζ = c / (2·√(k·m)); ≥ 1 means no overshoot. */
export function dampingRatio(s: SpringConfig): number {
  return s.damping / (2 * Math.sqrt(s.stiffness * s.mass));
}
