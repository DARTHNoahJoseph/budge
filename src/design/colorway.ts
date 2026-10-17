/**
 * Colorways (founder, 2026-10-17): the whole look in one color — Original is Budge's own teal; the rest wash
 * their hue into the grounds and take it as the accent. Light / dark / true black stay a separate choice, so
 * every colorway has all three. The five gravity levels become shades of the colorway, lightest to strongest.
 * design.test.ts holds every colorway × theme to the same WCAG floors as Original. Pure.
 */
import { CHARACTER, PALETTES, contrastRatio, type Palette, type ThemeName } from './palette';

export type ColorwayId = 'original' | 'black' | 'white' | 'gray' | 'brown' | 'red' | 'orange' | 'blue' | 'pink' | 'purple';

/** In Settings order. `seed` is the colorway's own color; null = Original. */
export const COLORWAYS: { id: ColorwayId; seed: string | null }[] = [
  { id: 'original', seed: null },
  { id: 'black', seed: '#000000' },
  { id: 'white', seed: '#FFFFFF' },
  { id: 'gray', seed: '#6E6E73' },
  { id: 'brown', seed: '#8B5A3C' },
  { id: 'red', seed: '#D0393B' },
  { id: 'orange', seed: '#E07A1F' },
  { id: 'blue', seed: '#2F6FD6' },
  { id: 'pink', seed: '#D9488F' },
  { id: 'purple', seed: '#8B5FD1' },
];

export function parseColorway(raw: string | null | undefined): ColorwayId {
  return COLORWAYS.some((c) => c.id === raw) ? (raw as ColorwayId) : 'original';
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (c: number[]) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('').toUpperCase();

/** `a` moved toward `b` by t (0–1). */
export function mix(a: string, b: string, t: number): string {
  const [x, y] = [rgb(a), rgb(b)];
  return toHex(x.map((v, i) => v + (y[i] - v) * t));
}

function hsl(h: number, s: number, l: number): string {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return toHex([f(0), f(8), f(4)].map((v) => v * 255));
}

function hslOf(hex: string): [number, number, number] {
  const [r, g, b] = rgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  if (d === 0) return [0, 0, l];
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, d / (1 - Math.abs(2 * l - 1)), l];
}

const hueOf = (hex: string) => hslOf(hex)[0];

const isLight = (ground: string) => contrastRatio('#000000', ground) > contrastRatio('#FFFFFF', ground);

/** The color moved toward black (on a light ground) or white (on a dark one) just until it is ≥ `min`:1 there. */
export function fit(color: string, ground: string, min: number): string {
  const target = isLight(ground) ? '#000000' : '#FFFFFF';
  for (let k = 0; k <= 100; k++) {
    const c = mix(color, target, k / 100);
    if (contrastRatio(c, ground) >= min) return c;
  }
  return target;
}

const lineOf = (c: string, a: number) => `rgba(${rgb(c).join(',')},${a})`;

function build(theme: ThemeName, id: ColorwayId, seed: string): Palette {
  const o = PALETTES[theme];
  const h = hueOf(seed);
  const neutral = id === 'black' || id === 'white' || id === 'gray';
  const s = neutral ? 0 : 0.28;
  const light = theme === 'light';
  const ground = light
    ? id === 'white' ? '#FFFFFF' : hsl(h, s, id === 'black' ? 0.93 : 0.95)
    : theme === 'black' ? '#000000' : id === 'white' ? '#1C1C1E' : hsl(h, s * 0.8, id === 'black' ? 0.04 : 0.065);
  const surface = light
    ? id === 'white' ? '#F4F4F5' : hsl(h, s * 0.6, 0.995)
    : theme === 'black' ? hsl(h, s * 0.6, 0.055) : id === 'white' ? '#2C2C2E' : hsl(h, s * 0.8, id === 'black' ? 0.08 : 0.1);
  const surfaceSunken = light
    ? id === 'white' ? '#EBEBED' : hsl(h, s, 0.91)
    : theme === 'black' ? hsl(h, s * 0.6, 0.085) : id === 'white' ? '#111113' : hsl(h, s * 0.8, 0.035);
  const ink = fit(light ? hsl(h, s * 1.4, 0.1) : hsl(h, s * 0.5, 0.93), ground, 12);
  const inkSoft = fit(light ? hsl(h, s * 0.8, 0.3) : hsl(h, s * 0.6, 0.72), ground, 5.5);
  const inkFaint = fit(light ? hsl(h, s * 0.5, 0.52) : hsl(h, s * 0.5, 0.46), ground, 2.6);
  // Black and white take the ink itself as the accent; a hue keeps its own color, deepened or brightened to read.
  const accent = id === 'black' || id === 'white' ? ink : fit(light ? seed : mix(seed, '#FFFFFF', 0.15), light ? '#FFFFFF' : ground, light ? 7 : 6.5);
  const accentBright = id === 'black' || id === 'white' ? ink : fit(light ? seed : mix(seed, '#FFFFFF', 0.25), surface, light ? 3.6 : 4.5);
  const onAccent = contrastRatio('#FFFFFF', accent) >= contrastRatio(ground, accent) ? '#FFFFFF' : ground;
  return {
    ...o, ground, surface, surfaceSunken, ink, inkSoft, inkFaint,
    line: lineOf(light ? accent : accentBright, light ? 0.16 : 0.22),
    accent, accentBright, onAccent,
  };
}

const cache = new Map<string, Palette>();

/** The palette for a theme in a colorway. Original is exactly `PALETTES[theme]`. */
export function paletteFor(theme: ThemeName, id: ColorwayId): Palette {
  const seed = COLORWAYS.find((c) => c.id === id)?.seed ?? null;
  if (!seed) return PALETTES[theme];
  const key = theme + id;
  let p = cache.get(key);
  if (!p) cache.set(key, (p = build(theme, id, seed)));
  return p;
}

export type Shade = { fill: string; on: string };
const ORIGINAL_TONES = [CHARACTER.nudge, CHARACTER.mudge, CHARACTER.budge, CHARACTER.hudge, CHARACTER.judge];
/** Each level's contrast against the surface: Nudge just reads (3:1), Judge is the strongest. */
const STEPS = [3, 4.6, 6.6, 9.5, 13.5];

/**
 * Nudge → Judge as fills: Original keeps the wordmark's characters; a colorway runs its own color from
 * light to deep (on a dark ground, from dim to bright). `on` is the text placed on each fill.
 */
export function gravityShades(theme: ThemeName, id: ColorwayId): Shade[] {
  const seed = COLORWAYS.find((c) => c.id === id)?.seed ?? null;
  if (!seed) return ORIGINAL_TONES.map((fill) => ({ fill, on: '#FFFFFF' }));
  const p = paletteFor(theme, id);
  const light = isLight(p.surface);
  // Keep the colorway's hue and saturation and step only the lightness, so every shade still looks like it.
  const [h, sat] = hslOf(seed);
  return STEPS.map((min) => {
    let fill = light ? '#000000' : '#FFFFFF';
    for (let k = 0; k <= 200; k++) {
      const c = hsl(h, sat, light ? 1 - k / 200 : k / 200);
      if (contrastRatio(c, p.surface) >= min) {
        fill = c;
        break;
      }
    }
    return { fill, on: contrastRatio('#FFFFFF', fill) >= contrastRatio('#000000', fill) ? '#FFFFFF' : '#000000' };
  });
}
