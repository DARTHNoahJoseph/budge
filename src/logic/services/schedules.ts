/**
 * Budge — recurring schedules.
 *
 * A Schedule is a pattern; a ScheduleBlock is one occurrence of it. Everything
 * downstream — the brief, done/moved-on, recovery — works on occurrences, so
 * patterns are expanded here into the blocks those paths already understand.
 *
 * Only occurrences the user has acted on are stored. The rest are generated on
 * demand with a deterministic id (`<scheduleId>@<date>`), so marking one done
 * is an upsert, and a stored block always wins over what the pattern would say.
 *
 * Pure and native-free, like brief.ts, so it runs under Node's test runner.
 */

import type { Schedule, ScheduleBlock } from '../types';
import { localDateKey, minutesBetween, formatMinute } from './time';

function parseDate(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  // Local constructor, not Date.parse: 'YYYY-MM-DD' parses as UTC midnight,
  // which is the previous day anywhere west of Greenwich.
  return new Date(y, m - 1, d);
}

/** Local weekday of a 'YYYY-MM-DD' date. 0 = Sun … 6 = Sat. */
export function weekdayOf(date: string): number {
  return parseDate(date).getDay();
}

export function addDays(date: string, n: number): string {
  return localDateKey(n, parseDate(date));
}

export function occursOn(s: Schedule, date: string): boolean {
  if (s.recur === 'once') return s.date === date;
  return s.days.includes(weekdayOf(date));
}

export function occurrenceId(scheduleId: string, date: string): string {
  return `${scheduleId}@${date}`;
}

/**
 * Every occurrence in [from, from + days): stored blocks in range, plus a
 * generated pending block for each pattern occurrence the user hasn't touched.
 * Stored blocks pass through even when their schedule is gone — what happened
 * stays in the history.
 */
export function expandSchedules(
  schedules: Schedule[],
  stored: ScheduleBlock[],
  from: string,
  days: number,
): ScheduleBlock[] {
  const dates = Array.from({ length: days }, (_, i) => addDays(from, i));
  const inRange = new Set(dates);
  const out = stored.filter((b) => inRange.has(b.date));
  const taken = new Set(
    out.filter((b) => b.scheduleId).map((b) => occurrenceId(b.scheduleId!, b.date)),
  );

  for (const s of schedules) {
    for (const date of dates) {
      if (!occursOn(s, date) || taken.has(occurrenceId(s.id, date))) continue;
      out.push({
        id: occurrenceId(s.id, date),
        scheduleId: s.id,
        goalId: s.goalId,
        date,
        startMinute: s.startMinute,
        durationMinutes: s.durationMinutes,
        origin: 'user',
        status: 'pending',
        completedAt: null,
      });
    }
  }

  return out.sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute);
}

/** Replace a block by id, or append it. Never drops anything else — the stored
 *  list is the user's history, and a tap must not cost them any of it. */
export function upsertBlock(stored: ScheduleBlock[], block: ScheduleBlock): ScheduleBlock[] {
  const i = stored.findIndex((b) => b.id === block.id);
  if (i === -1) return [...stored, block];
  const next = [...stored];
  next[i] = block;
  return next;
}

/** Set a weekly schedule's days. Clearing every day deletes the schedule —
 *  there's no "paused" state (the Idea Log's rule). */
export function setScheduleDays(schedules: Schedule[], id: string, days: number[]): Schedule[] {
  const clean = [...new Set(days)].sort((a, b) => a - b);
  if (clean.length === 0) return schedules.filter((s) => s.id !== id);
  return schedules.map((s) => (s.id === id ? { ...s, days: clean } : s));
}

/** Minutes from start to end, wrapping past midnight (10pm–1am is 180).
 *  Equal times are 0 — not a schedule. */
export function durationBetween(startMinute: number, endMinute: number): number {
  return startMinute === endMinute ? 0 : minutesBetween(startMinute, endMinute);
}

export function newWeeklySchedule(
  id: string,
  goalId: string,
  days: number[],
  startMinute: number,
  endMinute: number,
  now: Date,
): Schedule {
  return {
    id,
    goalId,
    recur: 'weekly',
    days: [...new Set(days)].sort((a, b) => a - b),
    date: null,
    startMinute,
    durationMinutes: durationBetween(startMinute, endMinute),
    createdAt: now.toISOString(),
  };
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** 'Sun, Mon, Thu · 8pm–10pm', 'Weekdays · 9:30am–6pm', 'Every day · …'. */
export function scheduleLabel(s: Schedule): string {
  const range = `${formatMinute(s.startMinute)}–${formatMinute(
    (s.startMinute + s.durationMinutes) % (24 * 60),
  )}`;
  const key = s.days.join(',');
  const days =
    s.recur === 'once'
      ? s.date ?? ''
      : key === '0,1,2,3,4,5,6'
        ? 'Every day'
        : key === '1,2,3,4,5'
          ? 'Weekdays'
          : s.days.map((d) => DAY_NAMES[d]).join(', ');
  return `${days} · ${range}`;
}

/** The view grouped by day, for the "Next 7 days" list. Days with nothing on
 *  them are left out rather than shown empty. */
export function agenda(
  view: ScheduleBlock[],
  from: string,
  days: number,
): Array<{ date: string; blocks: ScheduleBlock[] }> {
  const out: Array<{ date: string; blocks: ScheduleBlock[] }> = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i);
    const blocks = view
      .filter((b) => b.date === date)
      .sort((a, b) => a.startMinute - b.startMinute);
    if (blocks.length) out.push({ date, blocks });
  }
  return out;
}

/** Only blocks whose goal still exists. A moved session outlives its goal in
 *  storage; screens shouldn't show it (the brief already skips it). */
export function withGoals(view: ScheduleBlock[], goalIds: Iterable<string>): ScheduleBlock[] {
  const ids = new Set(goalIds);
  return view.filter((b) => ids.has(b.goalId));
}

/** Whether the editor can save. A new goal needs at least one time; an
 *  existing one doesn't — onboarding goals have no weekly schedule and must
 *  still be renameable. Every time that is there must be a real range. */
export function canSave(
  title: string,
  drafts: Array<{ days: number[]; start: number; end: number }>,
  isExisting: boolean,
): boolean {
  return (
    title.trim().length > 0 &&
    (isExisting || drafts.length > 0) &&
    drafts.every((d) => d.days.length > 0 && durationBetween(d.start, d.end) > 0)
  );
}
