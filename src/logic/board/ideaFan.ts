/**
 * The fan on an idea on Home (hold it): what it offers, left to right from 9 o'clock over the top to 3 o'clock.
 * Done sits in the middle, at the top, where the thumb lands first; a finished idea offers Not done instead. Pure.
 */
import { S } from '../../strings';

export type IdeaFanOption = { key: 'open' | 'pin' | 'unpin' | 'done' | 'undone' | 'spaces' | 'delete'; label: string; symbol: string; danger?: boolean };

export function ideaFanOptions(idea: { pinned: boolean; completedAt: number | null }): IdeaFanOption[] {
  const finished = idea.completedAt !== null;
  return [
    { key: 'open', label: S.ideaFan.open, symbol: 'arrow.up.forward.app' },
    idea.pinned ? { key: 'unpin', label: S.unpin, symbol: 'pin.slash' } : { key: 'pin', label: S.pin, symbol: 'pin' },
    finished
      ? { key: 'undone', label: S.ideaFan.undone, symbol: 'arrow.uturn.backward' }
      : { key: 'done', label: S.ideaFan.done, symbol: 'checkmark.circle' },
    { key: 'spaces', label: S.spacesAction, symbol: 'square.grid.2x2' },
    { key: 'delete', label: S.delete, symbol: 'trash', danger: true },
  ];
}
