/** Today's peek at the week (Superhuman keeps your calendar beside your mail): the next seven days, with how much is on. Pure. */
import { addDays, weekdayOf } from '../services/schedules';

const LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export function weekPeek(byDay: Record<string, { finished?: boolean }[]>, today: string): { date: string; letter: string; count: number; today: boolean }[] {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i);
    return { date, letter: LETTERS[weekdayOf(date)], count: (byDay[date] ?? []).filter((b) => !b.finished).length, today: i === 0 };
  });
}
