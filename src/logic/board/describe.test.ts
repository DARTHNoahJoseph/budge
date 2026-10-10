import test from 'node:test';
import assert from 'node:assert/strict';
import { describeSchedule } from './describe';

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
