/**
 * One meaning, one symbol and color, everywhere (Things: star = Today, moon = Evening): the parts of a day.
 * Colors come from the wordmark's characters; each is checked for ≥ 3:1 against every ground (a symbol is a graphic).
 */
import { CHARACTER, contrastRatio } from './palette';

export type DayPart = 'morning' | 'afternoon' | 'evening' | 'anytime';

export const DAY_PART: Record<DayPart, { symbol: string; color: string }> = {
  morning: { symbol: 'sunrise.fill', color: CHARACTER.nudge },
  afternoon: { symbol: 'sun.max.fill', color: CHARACTER.mudge },
  evening: { symbol: 'moon.stars.fill', color: CHARACTER.workspace },
  anytime: { symbol: 'star.fill', color: CHARACTER.budge },
};

/** The color, deepened (toward black on a light ground, toward white on a dark one) just enough to be ≥ 3:1 there. */
export function legible(color: string, ground: string, min = 3): string {
  const light = contrastRatio('#000000', ground) > contrastRatio('#FFFFFF', ground);
  const target = light ? 0 : 255;
  const ch = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  for (let k = 0; k <= 20; k++) {
    const t = k / 20;
    const hex = '#' + ch.map((c) => Math.round(c + (target - c) * t).toString(16).padStart(2, '0')).join('').toUpperCase();
    if (contrastRatio(hex, ground) >= min) return hex;
  }
  return light ? '#000000' : '#FFFFFF';
}
