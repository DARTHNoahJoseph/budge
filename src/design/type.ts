/** Budge 2 — type. iOS text-style sizes; Rubik for UI, Fraunces for big titles. Dynamic Type scales all of it. */

export const FONTS = {
  ui: 'Rubik_400Regular',
  uiMedium: 'Rubik_500Medium',
  uiBold: 'Rubik_700Bold',
  display: 'Fraunces_600SemiBold',
} as const;

export type TypeVariant =
  | 'largeTitle' | 'title' | 'title2' | 'headline' | 'body' | 'callout' | 'subhead' | 'footnote' | 'caption';

export const TYPE: Record<TypeVariant, { size: number; lineHeight: number; font: keyof typeof FONTS }> = {
  largeTitle: { size: 34, lineHeight: 41, font: 'display' },
  title: { size: 28, lineHeight: 34, font: 'display' },
  title2: { size: 22, lineHeight: 28, font: 'uiBold' },
  headline: { size: 17, lineHeight: 22, font: 'uiMedium' },
  body: { size: 17, lineHeight: 22, font: 'ui' },
  callout: { size: 16, lineHeight: 21, font: 'ui' },
  subhead: { size: 15, lineHeight: 20, font: 'ui' },
  footnote: { size: 13, lineHeight: 18, font: 'ui' },
  caption: { size: 12, lineHeight: 16, font: 'ui' },
};
