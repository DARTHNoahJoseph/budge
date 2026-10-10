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

/** ζ = c / (2·√(k·m)); ≥ 1 means no overshoot. */
export function dampingRatio(s: SpringConfig): number {
  return s.damping / (2 * Math.sqrt(s.stiffness * s.mass));
}
