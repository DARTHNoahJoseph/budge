/**
 * Budge 2 — colors. Seeded from Budge's tokens (budge-app src/theme/tokens.ts):
 * the wordmark palette is canonical, light and dark are two designs of one
 * shape, and true black is dark on an OLED-black ground. design.test.ts holds
 * every theme to WCAG contrast floors.
 */

export type ThemeName = 'light' | 'dark' | 'black';

export interface Palette {
  ground: string;
  surface: string;
  surfaceSunken: string;
  ink: string;
  inkSoft: string;
  inkFaint: string;
  line: string;
  accent: string;
  accentBright: string;
  /** Text and icons placed on `accent`. */
  onAccent: string;
  done: string;
  attention: string;
  stop: string;
}

/** One color per character; the wordmark spells the spectrum. */
export const CHARACTER = {
  nudge: '#C9962E',
  mudge: '#3FAE58',
  budge: '#1E8F76',
  hudge: '#1FA6C9',
  judge: '#C9453A',
  workspace: '#8B5FD1',
} as const;

const light: Palette = {
  ground: '#F2F4EE',
  surface: '#FFFFFF',
  surfaceSunken: '#EAEEE8',
  ink: '#0C201C',
  inkSoft: '#3C534E',
  inkFaint: '#7C8F8A',
  line: 'rgba(14,74,64,0.16)',
  accent: '#0E4A40',
  accentBright: '#1E8F76',
  onAccent: '#FFFFFF',
  done: '#1F7A5C',
  attention: '#B5741C',
  stop: '#B23A2E',
};

const dark: Palette = {
  ground: '#0B1614',
  surface: '#0F1E1A',
  surfaceSunken: '#081210',
  ink: '#EAEFEC',
  inkSoft: '#A9BDB6',
  inkFaint: '#6E8079',
  line: 'rgba(140,190,178,0.22)',
  accent: '#4FBBA6',
  accentBright: '#5FD4BC',
  // Dark text on the bright dark-mode teal: white is 2.3:1 there (design.test.ts
  // 'onAccent is AA on the accent'); the ground color is 7.9:1.
  onAccent: '#0B1614',
  done: '#4FBB8E',
  attention: '#DFA054',
  stop: '#E0685A',
};

const black: Palette = {
  ...dark,
  ground: '#000000',
  surface: '#0E0F0F',
  surfaceSunken: '#151717',
};

export const PALETTES: Record<ThemeName, Palette> = { light, dark, black };

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function luminance(hex: string): number {
  const n = parseInt(hex.replace('#', ''), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** WCAG 2.x contrast ratio of two `#rrggbb` colors (1–21). */
export function contrastRatio(fg: string, bg: string): number {
  const [a, b] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}
