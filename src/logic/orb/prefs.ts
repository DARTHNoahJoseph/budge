/**
 * Budge — the orb's saved settings: its size, which side the menu opens on,
 * and where it was left (as fractions of the screen; null = top left).
 *
 * Stored data is checked field by field, so a broken or older value falls
 * back to the default for that field instead of breaking the orb. Pure, so
 * it's tested in Node; src/storage/store.ts does the reading and writing.
 */

import { clampSize, ORB_DEFAULT } from './geometry';

export type MenuSide = 'left' | 'right';
export type OrbPrefs = { size: number; side: MenuSide; spot: { fx: number; fy: number } | null };

export const DEFAULT_ORB_PREFS: OrbPrefs = { size: ORB_DEFAULT, side: 'left', spot: null };

const unit = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1;

export function parseOrbPrefs(raw: unknown): OrbPrefs {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const size = typeof o.size === 'number' ? clampSize(o.size) : ORB_DEFAULT;
  const side: MenuSide = o.side === 'right' ? 'right' : 'left';
  const sp = o.spot && typeof o.spot === 'object' ? (o.spot as Record<string, unknown>) : null;
  const spot = sp && unit(sp.fx) && unit(sp.fy) ? { fx: sp.fx, fy: sp.fy } : null;
  return { size, side, spot };
}

// Settings changes reach the orb right away (it lives above every screen).
const listeners = new Set<() => void>();
export function onOrbPrefsChanged(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
export function notifyOrbPrefsChanged(): void {
  listeners.forEach((cb) => cb());
}
