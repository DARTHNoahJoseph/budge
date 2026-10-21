/**
 * Budge 2 — one urgency. A folder's urgency (gravity 1–5, Nudge … Judge) is its only color: `color` is always the
 * character's color for its gravity, or null. Pure.
 */
import { CHARACTER } from '../../design/palette';

export type UrgencyKey = 'nudge' | 'mudge' | 'budge' | 'hudge' | 'judge';

/** Gravity 1 (Nudge) … 5 (Judge), each with its character's color. */
export const URGENCY: readonly { gravity: number; key: UrgencyKey; color: string }[] = (
  ['nudge', 'mudge', 'budge', 'hudge', 'judge'] as const
).map((key, i) => ({ gravity: i + 1, key, color: CHARACTER[key] }));

/** The color an urgency draws in, or null (no urgency, or not one of the five). */
export function colorForGravity(g: number | null): string | null {
  return URGENCY.find((u) => u.gravity === g)?.color ?? null;
}

/** The urgency a character color stands for (any case), or null. */
export function gravityForColor(hex: string | null): number | null {
  if (!hex) return null;
  const up = hex.toUpperCase();
  return URGENCY.find((u) => u.color.toUpperCase() === up)?.gravity ?? null;
}

/** Home's "Urgency…" filter choices: Nudge … Judge, each with its character hex. */
export const URGENCY_FILTERS: readonly { key: UrgencyKey; label: string; hex: string }[] = URGENCY.map((u) => ({
  key: u.key,
  label: u.key[0].toUpperCase() + u.key.slice(1),
  hex: u.color,
}));

/** A saved filter read as an urgency: a character color stays (as its canonical hex), anything else (violet, junk, null) is dropped. */
export function readUrgencyFilter(hex: string | null): string | null {
  const g = gravityForColor(hex);
  return g === null ? null : colorForGravity(g);
}
