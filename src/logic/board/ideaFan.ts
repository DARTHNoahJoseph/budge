/**
 * The fan on an idea on Home (hold it): what it offers, left to right from 9 o'clock over the top to 3 o'clock —
 * Tuck away (Bring back when tucked), Pin, Done, Urgency, Spaces, Delete.
 * Done sits near the top, where the thumb lands first; a finished idea offers Not done instead. Urgency opens a
 * second fan (urgencyFanOptions): Nudge … Judge in their colors, and Clear when one is set. Pure.
 */
import { S } from '../../strings';
import { URGENCY } from '../folder/urgency';

export type IdeaFanKey = 'open' | 'tuck' | 'untuck' | 'pin' | 'unpin' | 'done' | 'undone' | 'urgency' | 'spaces' | 'delete';
export type IdeaFanOption = { key: IdeaFanKey; label: string; symbol: string; danger?: boolean; color?: string; opens?: boolean };

export function ideaFanOptions(idea: { pinned: boolean; completedAt: number | null; gravity?: number | null }, tucked = false): IdeaFanOption[] {
  const finished = idea.completedAt !== null;
  return [
    // A tap opens an idea, so the fan's first place goes to Tucked away (src/logic/board/tucked.ts) instead.
    tucked
      ? { key: 'untuck', label: S.ideaFan.bringBack, symbol: 'tray.and.arrow.up' }
      : { key: 'tuck', label: S.ideaFan.tuckAway, symbol: 'tray.and.arrow.down' },
    idea.pinned ? { key: 'unpin', label: S.unpin, symbol: 'pin.slash' } : { key: 'pin', label: S.pin, symbol: 'pin' },
    finished
      ? { key: 'undone', label: S.ideaFan.undone, symbol: 'arrow.uturn.backward' }
      : { key: 'done', label: S.ideaFan.done, symbol: 'checkmark.circle' },
    { key: 'urgency', label: S.ideaFan.urgency, symbol: 'flame', color: URGENCY.find((u) => u.gravity === idea.gravity)?.color, opens: true },
    { key: 'spaces', label: S.spacesAction, symbol: 'square.grid.2x2' },
    { key: 'delete', label: S.delete, symbol: 'trash', danger: true },
  ];
}

export type UrgencyFanOption = { key: `urgency:${number}` | 'urgency:clear'; label: string; symbol: string; color?: string; on?: boolean };

/** The second fan, after Urgency: Nudge … Judge left to right (calm to urgent), the current one checked; Clear last when one is set. */
export function urgencyFanOptions(gravity: number | null): UrgencyFanOption[] {
  const levels: UrgencyFanOption[] = URGENCY.map((u) => ({
    key: `urgency:${u.gravity}` as const,
    label: S.gravityNames[u.gravity - 1],
    symbol: gravity === u.gravity ? 'checkmark.circle.fill' : 'circle.fill',
    color: u.color,
    on: gravity === u.gravity,
  }));
  return gravity === null ? levels : [...levels, { key: 'urgency:clear', label: S.ideaFan.clearUrgency, symbol: 'circle.slash' }];
}

/** The gravity an urgency-fan choice sets: 1–5, null for Clear, undefined if it isn't one. */
export function gravityFromFanKey(key: string): number | null | undefined {
  if (key === 'urgency:clear') return null;
  const m = /^urgency:([1-5])$/.exec(key);
  return m ? Number(m[1]) : undefined;
}
