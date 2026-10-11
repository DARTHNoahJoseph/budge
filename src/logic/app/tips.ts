/**
 * Gestures taught in place (Instagram teaches by doing): one quiet line, where the gesture is first useful, once.
 * Tap it and it's gone for good (kv `tips.seen`). Pure.
 */
import { S } from '../../strings';

export const TIPS = {
  'today-swipe': S.tips.todaySwipe,
  'folder-drag': S.tips.folderDrag,
  'home-hold': S.tips.homeHold,
} as const;
export type TipId = keyof typeof TIPS;

export function showTip(id: TipId, s: { seen: string[]; ready: boolean }): boolean {
  return s.ready && !s.seen.includes(id);
}

export function withTip(seen: string[], id: string): string[] {
  return seen.includes(id) ? seen : [...seen, id];
}

export function parseTips(raw: string | undefined): string[] {
  try {
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
