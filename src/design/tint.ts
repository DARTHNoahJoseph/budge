/** A Space's color, washed softly into the page's ground (Spotify's colors from the artwork). Pure. */
import type { ThemeName } from './palette';

export const TINT = 0.08;
const HEX = /^#[0-9a-fA-F]{6}$/;

export function tintGround(ground: string, color: string, theme: ThemeName): string {
  if (theme === 'black' || !HEX.test(ground) || !HEX.test(color)) return ground;
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return (
    '#' +
    [0, 1, 2]
      .map((i) => Math.round(ch(ground, i) * (1 - TINT) + ch(color, i) * TINT).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/** Two #RRGGBB colors mixed: t = 0 is `a`, 1 is `b`. Anything that isn't #RRGGBB comes back as `a`. */
export function mixHex(a: string, b: string, t: number): string {
  if (!HEX.test(a) || !HEX.test(b)) return a;
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return (
    '#' +
    [0, 1, 2]
      .map((i) => Math.round(ch(a, i) * (1 - t) + ch(b, i) * t).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}
