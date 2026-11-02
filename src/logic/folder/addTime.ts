/**
 * "+ Schedule" in a folder's Schedule tab: what the person chose (one time, every day, or certain days; all day or
 * from–to; for repeats, always or for a few weeks) becomes the times to add. Repeats "for N weeks" become one-time
 * dates, as Tell Budge does, since a weekly time has no end. Days are 0 = Sunday … 6 = Saturday. Pure.
 */
import type { ScheduleInput } from '../../data/store';
import { localDateKey } from '../services/time';

export type HowOften = 'once' | 'daily' | 'weekly';
export type AddTimeChoice = {
  how: HowOften;
  /** One time: the day (YYYY-MM-DD). */
  date: string;
  /** Certain days: which weekdays. */
  days: number[];
  allDay: boolean;
  /** Minutes after midnight. */
  start: number;
  end: number;
  /** Repeats: 0 = always (every week), else for this many weeks from today. */
  weeks: number;
};
export type AddTimeResult = { ok: true; times: ScheduleInput[] } | { ok: false; reason: 'past' | 'no-days' | 'end-before-start' | 'too-short' | 'none-left' };

export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
/** The shortest a time can be (the store refuses less). */
export const MIN_MINUTES = 5;

export function timesToAdd(c: AddTimeChoice, now: Date): AddTimeResult {
  const today = localDateKey(0, now);
  const startMinute = c.allDay ? null : c.start;
  let durationMinutes: number | null = null;
  if (!c.allDay) {
    if (c.end <= c.start) return { ok: false, reason: 'end-before-start' };
    if (c.end - c.start < MIN_MINUTES) return { ok: false, reason: 'too-short' };
    durationMinutes = c.end - c.start;
  }
  const nowMinute = now.getHours() * 60 + now.getMinutes();
  // Still ahead: a later day, or today with no time or a start not yet passed.
  const ahead = (date: string) => date > today || (date === today && (startMinute === null || startMinute > nowMinute));

  if (c.how === 'once') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.date) || !ahead(c.date)) return { ok: false, reason: 'past' };
    return { ok: true, times: [{ recur: 'once', days: [], date: c.date, startMinute, durationMinutes }] };
  }
  const days = c.how === 'daily' ? ALL_DAYS : [...new Set(c.days)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b);
  if (!days.length) return { ok: false, reason: 'no-days' };
  if (!c.weeks) return { ok: true, times: [{ recur: 'weekly', days, date: null, startMinute, durationMinutes }] };
  const times: ScheduleInput[] = [];
  for (let i = 0; i < c.weeks * 7; i++) {
    const date = localDateKey(i, now);
    const [y, m, d] = date.split('-').map(Number);
    if (days.includes(new Date(y, m - 1, d).getDay()) && ahead(date)) times.push({ recur: 'once', days: [], date, startMinute, durationMinutes });
  }
  return times.length ? { ok: true, times } : { ok: false, reason: 'none-left' };
}
