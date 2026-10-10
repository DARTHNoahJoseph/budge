/**
 * Budge — the reader's text settings: a typeface and a text size, chosen in
 * Settings → Customize. Budge's own type (Fraunces, Newsreader, JetBrains
 * Mono) is the default.
 *
 * The board page takes them as a small stylesheet (boardTextCss) that swaps
 * its three font roles and scales the page; native screens use nativeText.
 * Stored data is checked field by field, so an unknown or older value falls
 * back to Budge's own. Pure, so it's tested in Node.
 */

export type FaceId = 'budge' | 'clean' | 'rounded' | 'classic' | 'strong' | 'readable';
export type SizeId = 'small' | 'default' | 'large' | 'xlarge';
export type TextPrefs = { face: FaceId; size: SizeId };

export const DEFAULT_TEXT_PREFS: TextPrefs = { face: 'budge', size: 'default' };

type Face = {
  id: FaceId;
  label: string;
  /** One plain line under the choice in Settings. */
  about: string;
  /** The board's three roles: headings, reading text, small labels. */
  css: { display: string; body: string; mono: string };
  /** The family native screens use for headings (undefined = the system's). */
  nativeHeading?: string;
  nativeBody?: string;
};

const SYSTEM = "-apple-system,BlinkMacSystemFont,system-ui,'Helvetica Neue',sans-serif";
const ROUNDED = "ui-rounded,'SF Pro Rounded',-apple-system,BlinkMacSystemFont,system-ui,sans-serif";
const SERIF = "ui-serif,'New York',Georgia,'Times New Roman',serif";
const MONO = "ui-monospace,'SF Mono',Menlo,monospace";

export const FACES: readonly Face[] = [
  {
    id: 'budge',
    label: 'Budge',
    about: "Budge's own: a warm serif for headings and reading, a typewriter touch for labels.",
    css: {
      display: "'Fraunces',Georgia,'Times New Roman',serif",
      body: "'Newsreader',Georgia,'Times New Roman',serif",
      mono: "'JetBrains Mono',ui-monospace,'SF Mono',Menlo,monospace",
    },
    nativeHeading: 'Fraunces_600SemiBold',
  },
  {
    id: 'clean',
    label: 'Clean',
    about: "Your iPhone's own type, everywhere. Simple and familiar.",
    css: { display: SYSTEM, body: SYSTEM, mono: SYSTEM },
  },
  {
    id: 'rounded',
    label: 'Rounded',
    about: 'Soft, rounded letters. Friendly and easy on the eyes.',
    css: { display: ROUNDED, body: ROUNDED, mono: ROUNDED },
  },
  {
    id: 'classic',
    label: 'Classic',
    about: 'A bookish serif, like a printed page.',
    css: { display: SERIF, body: SERIF, mono: MONO },
    nativeHeading: 'Georgia',
    nativeBody: 'Georgia',
  },
  {
    id: 'strong',
    label: 'Strong',
    about: 'Bold, sturdy letters — the same family as the orb’s B.',
    css: {
      display: "'Rubik',-apple-system,system-ui,sans-serif",
      body: "'Rubik',-apple-system,system-ui,sans-serif",
      mono: "'Rubik',-apple-system,system-ui,sans-serif",
    },
    nativeHeading: 'Rubik_900Black',
  },
  {
    id: 'readable',
    label: 'Easy reading',
    about: 'Atkinson Hyperlegible: letters made to be told apart at a glance.',
    css: {
      display: "'Atkinson Hyperlegible',-apple-system,system-ui,sans-serif",
      body: "'Atkinson Hyperlegible',-apple-system,system-ui,sans-serif",
      mono: "'Atkinson Hyperlegible',-apple-system,system-ui,sans-serif",
    },
  },
];

export const SIZES: readonly { id: SizeId; label: string; scale: number }[] = [
  { id: 'small', label: 'Small', scale: 0.9 },
  { id: 'default', label: 'Default', scale: 1 },
  { id: 'large', label: 'Large', scale: 1.15 },
  { id: 'xlarge', label: 'Largest', scale: 1.3 },
];

export function faceOf(id: FaceId): Face {
  return FACES.find((f) => f.id === id) ?? FACES[0];
}

export function scaleOf(id: SizeId): number {
  return (SIZES.find((s) => s.id === id) ?? SIZES[1]).scale;
}

export function parseTextPrefs(raw: unknown): TextPrefs {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const face = FACES.some((f) => f.id === o.face) ? (o.face as FaceId) : DEFAULT_TEXT_PREFS.face;
  const size = SIZES.some((s) => s.id === o.size) ? (o.size as SizeId) : DEFAULT_TEXT_PREFS.size;
  return { face, size };
}

/**
 * The board page's text stylesheet. Swaps the page's three font roles and
 * scales the page (CSS zoom: text and the room around it grow together, so
 * nothing overlaps). The orb's room at the top is unscaled, so the page still
 * starts just under the orb. Budge's own at the default size changes nothing.
 */
export function boardTextCss(p: TextPrefs): string {
  const f = faceOf(p.face).css;
  const z = scaleOf(p.size);
  // The week view's sturdy type (Rubik) is Budge's own; other faces use their heading type.
  const strong = p.face === 'budge' ? '' : `--f-strong:${f.display};`;
  return (
    // html:root / html body: placed before the page's own styles, so it must outrank them.
    `html:root{--f-display:${f.display};--f-body:${f.body};--f-mono:${f.mono};${strong}--budge-zoom:${z};}` +
    `html body{zoom:${z};}`
  );
}

/** For native screens: a font size at the chosen scale, and the families. */
export function nativeText(p: TextPrefs) {
  const face = faceOf(p.face);
  const scale = scaleOf(p.size);
  return {
    size: (n: number) => Math.round(n * scale * 2) / 2,
    heading: face.nativeHeading,
    body: face.nativeBody,
  };
}

// Settings changes reach open screens right away.
const listeners = new Set<() => void>();
export function onTextPrefsChanged(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
export function notifyTextPrefsChanged(): void {
  listeners.forEach((cb) => cb());
}
