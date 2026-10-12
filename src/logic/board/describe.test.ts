import test from 'node:test';
import assert from 'node:assert/strict';
import { describeSchedule, describeSchedules, upcomingSchedules } from './describe';

const T = '2026-10-10';
const once = (date: string, startMinute: number | null, durationMinutes: number | null = null) => ({
  recur: 'once' as const, days: [], date, startMinute, durationMinutes,
});
const weekly = (days: number[], startMinute: number | null, durationMinutes: number | null = null) => ({
  recur: 'weekly' as const, days, date: null, startMinute, durationMinutes,
});

test('once: today, tomorrow, a date', () => {
  assert.equal(describeSchedule(once('2026-10-10', 1020), T), 'Today · 5pm');
  assert.equal(describeSchedule(once('2026-10-11', 1020), T), 'Tomorrow · 5pm');
  assert.equal(describeSchedule(once('2026-10-17', null), T), 'Sat, Oct 17');
});

test('weekly: named days and the common sets', () => {
  assert.equal(describeSchedule(weekly([1, 3], 420), T), 'Mon & Wed · 7am');
  assert.equal(describeSchedule(weekly([1, 3, 5], null), T), 'Mon, Wed & Fri');
  assert.equal(describeSchedule(weekly([0, 1, 2, 3, 4, 5, 6], null), T), 'Every day');
  assert.equal(describeSchedule(weekly([0, 6], 600), T), 'Weekends · 10am');
});

test('ranges share the half of the day when they can', () => {
  assert.equal(describeSchedule(weekly([1, 2, 3, 4, 5], 360, 60), T), 'Weekdays · 6–7am');
  assert.equal(describeSchedule(once('2026-10-10', 660, 120), T), 'Today · 11am–1pm');
  assert.equal(describeSchedule(once('2026-10-10', 1020, 90), T), 'Today · 5–6:30pm');
});

const one = (date: string, start: number | null = 540, dur: number | null = 480) => ({ recur: 'once' as const, days: [], date, startMinute: start, durationMinutes: dur });

test('several times: the next one, then how many more; past one-offs are left out', () => {
  const today = '2026-10-12';
  const xs = [one('2026-10-15'), one('2026-10-10'), one('2026-10-13'), { recur: 'weekly' as const, days: [5], date: null, startMinute: 600, durationMinutes: 240 }];
  assert.equal(describeSchedules(xs, today), 'Tomorrow · 9am–5pm · +2 more');
  assert.deepEqual(upcomingSchedules(xs, today).map((x) => x.date ?? 'weekly'), ['2026-10-13', '2026-10-15', 'weekly']);
  assert.equal(describeSchedules([one('2026-10-13')], today), 'Tomorrow · 9am–5pm');
  assert.equal(describeSchedules([one('2026-10-01')], today), null);
  assert.equal(describeSchedules([], today), null);
});
