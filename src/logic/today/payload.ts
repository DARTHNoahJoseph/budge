/**
 * Budge — what the board page may send back, and the shared Updates shape it
 * draws. The page's messages are input, not trusted: each is parsed and
 * checked here. (The day plans themselves are built in ./week.ts.)
 */

import type { Update } from '../updates/types';

/** Sheets shown in the Updates folder before "See all". */
export const MAX_SHEETS = 5;

export type TodayUpdate = Update & { urgencyLabel: string };

/** Only an open update that offers "dismiss" can be dismissed from the board. */
export function canDismiss(updates: Update[], updateId: string): boolean {
  return updates.some(
    (u) => u.id === updateId && u.status === 'open' && u.actions.some((a) => a.id === 'dismiss'),
  );
}

export type BoardAction =
  | { type: 'budge:mark'; blockId: string; event: 'done' | 'missed' }
  | { type: 'budge:recover'; blockId: string; optionId: string }
  | { type: 'budge:dismiss'; updateId: string }
  /** A soft tick while scrubbing the calendars (the page can't vibrate on iOS). */
  | { type: 'budge:haptic' }
  /** Not today, moved to tomorrow (or the next open day) in one move. */
  | { type: 'budge:postpone'; blockId: string }
  /** The page moved to another week; send that week's day plans. */
  | { type: 'budge:week'; start: string };

const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 200;

export function parseBoardAction(raw: string): BoardAction | null {
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof m !== 'object' || m === null) return null;
  const a = m as Record<string, unknown>;
  switch (a.type) {
    case 'budge:mark':
      return isStr(a.blockId) && (a.event === 'done' || a.event === 'missed')
        ? { type: a.type, blockId: a.blockId, event: a.event }
        : null;
    case 'budge:recover':
      return isStr(a.blockId) && isStr(a.optionId)
        ? { type: a.type, blockId: a.blockId, optionId: a.optionId }
        : null;
    case 'budge:dismiss':
      return isStr(a.updateId) ? { type: a.type, updateId: a.updateId } : null;
    case 'budge:haptic':
      return { type: a.type };
    case 'budge:postpone':
      return isStr(a.blockId) ? { type: a.type, blockId: a.blockId } : null;
    case 'budge:week':
      return typeof a.start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a.start)
        ? { type: a.type, start: a.start }
        : null;
    default:
      return null;
  }
}
