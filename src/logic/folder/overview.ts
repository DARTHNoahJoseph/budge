/** The folder card's overview (and its tabs' VoiceOver labels): each part's current value, in words. Pure. */
import { describeSchedules } from '../board/describe';
import type { ScheduleRow } from '../../data/store';
import { S } from '../../strings';

export type OverviewValues = { urgency: string; spaces: string; schedule: string; notes: string };

export function overviewValues(input: {
  gravity: number | null;
  spaceNames: string[];
  schedules: Pick<ScheduleRow, 'recur' | 'days' | 'date' | 'startMinute' | 'durationMinutes'>[];
  today: string;
  noteCount: number;
}): OverviewValues {
  const g = input.gravity;
  return {
    urgency: g !== null && Number.isInteger(g) && g >= 1 && g <= 5 ? S.gravityNames[g - 1] : S.card.none,
    spaces: input.spaceNames.length ? input.spaceNames.join(', ') : S.card.homeOnly,
    schedule: describeSchedules(input.schedules, input.today) ?? S.card.noTime,
    notes: input.noteCount ? S.card.notes(input.noteCount) : S.card.noNotes,
  };
}
