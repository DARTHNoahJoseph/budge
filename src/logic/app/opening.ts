/**
 * Budge 2 — the opening (founder, 2026-10-26): every fresh launch, the orb sits big in the middle of a teal blanket
 * rippling in the wind; then the blanket fades and the orb falls into its place. A tap skips it. Pure: timing, and
 * the blanket's folds (`blanketPath`, a worklet the intro redraws on the UI thread every frame).
 */

/** How long the opening lasts from launch (it never ends before the first screen has drawn). */
export const INTRO_MS = 3200;
/** With Reduce Motion: shorter, and the blanket holds still. */
export const INTRO_CALM_MS = 1200;
/** The blanket fades over this; the orb starts falling partway in. */
export const INTRO_FADE_MS = 520;
export const INTRO_FALL_DELAY_MS = 220;
/** The orb's fall to its place (accelerating, like something dropped), then a small squash as it lands. */
export const INTRO_FALL_MS = 640;

/** When the opening ends: INTRO_MS (or the calm length) after launch, but never before the first screen is drawn. */
export function introEndsAt(launchedAt: number, drawnAt: number, calm: boolean): number {
  return Math.max(launchedAt + (calm ? INTRO_CALM_MS : INTRO_MS), drawnAt);
}

/** The blanket's folds, darkest at the top: the teal of Budge, shaded so neighbouring folds read as cloth. */
export const BLANKET = {
  ground: '#0F5E4F',
  folds: ['#13705E', '#1B8570', '#167964', '#1E8F76', '#198069', '#23987E', '#1C8A72'],
  /** Sample points across the screen per fold edge. */
  steps: 36,
} as const;

/**
 * One fold of the blanket at time `t` (seconds): its top edge a wave across the screen, filled down to the bottom.
 * The wind comes from the left — the cloth is calmer there and billows more to the right — with a slower gust
 * passing over it all. Fold `i` of `count` sits at its share of the height.
 */
export function blanketPath(i: number, count: number, t: number, w: number, h: number): string {
  'worklet';
  const base = (h * (i + 0.35)) / count;
  const gust = 7 * Math.sin(0.55 * t + i * 0.8);
  const steps = 36;
  let d = '';
  for (let s = 0; s <= steps; s++) {
    const u = s / steps;
    const x = u * w;
    const amp = 8 + 24 * u;
    const y =
      base +
      gust +
      amp * Math.sin(Math.PI * 2 * (1.15 * u) - 1.9 * t + i * 0.9) +
      0.38 * amp * Math.sin(Math.PI * 2 * (2.6 * u) + 1.3 * t + i * 1.7);
    d += (s === 0 ? 'M' : 'L') + Math.round(x * 10) / 10 + ' ' + Math.round(y * 10) / 10 + ' ';
  }
  return d + 'L' + w + ' ' + h + ' L0 ' + h + ' Z';
}
