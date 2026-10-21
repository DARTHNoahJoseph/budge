/**
 * Budge 2 — the folder card's calendar: a week (one row) or a month (six rows), weeks starting Sunday, with the days
 * a folder occurs on marked. Dates are local 'YYYY-MM-DD'. Pure.
 */
import type { ScheduleRow } from '../../data/store';
import { addDays, weekdayOf } from '../services/schedules';

export type CalendarView = 'week' | 'month';
export type CalendarDay = { date: string; day: number; inMonth: boolean; today: boolean; on: boolean };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const parts = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return { y, m, d };
};
const pad = (n: number) => String(n).padStart(2, '0');
const abbr = (m: number) => MONTHS[m - 1].slice(0, 3);

/** The seven days (Sunday first) of the week holding `date`. */
export function weekOf(date: string): string[] {
  const start = addDays(date, -weekdayOf(date));
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** The 42 days (six Sunday-first weeks) of the month holding `date`. */
export function monthOf(date: string): string[] {
  const { y, m } = parts(date);
  const first = `${y}-${pad(m)}-01`;
  const start = addDays(first, -weekdayOf(first));
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

/** Moves a week or a month; a month keeps the day where it can (Jan 31 → Feb 28). */
export function shift(view: CalendarView, date: string, by: -1 | 1): string {
  if (view === 'week') return addDays(date, 7 * by);
  const { y, m, d } = parts(date);
  const target = new Date(y, m - 1 + by, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(Math.min(d, last))}`;
}

export function calendarModel(
  view: CalendarView,
  anchor: string,
  schedules: ScheduleRow[],
  today: string,
): { title: string; days: CalendarDay[] } {
  const dates = view === 'week' ? weekOf(anchor) : monthOf(anchor);
  const a = parts(anchor);
  let title: string;
  if (view === 'month') {
    title = `${MONTHS[a.m - 1]} ${a.y}`;
  } else {
    const s = parts(dates[0]);
    const e = parts(dates[6]);
    title = s.m === e.m ? `${abbr(s.m)} ${s.d} – ${e.d}` : `${abbr(s.m)} ${s.d} – ${abbr(e.m)} ${e.d}`;
  }
  const occurs = (date: string) =>
    schedules.some((s) => (s.recur === 'once' ? s.date === date : s.days.includes(weekdayOf(date))));
  const days = dates.map((date) => {
    const p = parts(date);
    return {
      date,
      day: p.d,
      inMonth: view === 'week' || (p.y === a.y && p.m === a.m),
      today: date === today,
      on: occurs(date),
    };
  });
  return { title, days };
}
