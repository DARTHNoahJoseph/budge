import test from 'node:test';
import assert from 'node:assert/strict';
import { overviewValues } from './overview';

const base = { gravity: null, spaceNames: [], schedules: [], today: '2026-10-20', noteCount: 0 };
const weekly = { recur: 'weekly' as const, days: [3], date: null, startMinute: 19 * 60, durationMinutes: 240 };

test('nothing set: None, Home only, No time, None yet', () => {
  assert.deepEqual(overviewValues(base), { urgency: 'None', spaces: 'Home only', schedule: 'No time', notes: 'None yet' });
});

test('urgency by name, Nudge … Judge', () => {
  assert.equal(overviewValues({ ...base, gravity: 1 }).urgency, 'Nudge');
  assert.equal(overviewValues({ ...base, gravity: 5 }).urgency, 'Judge');
  assert.equal(overviewValues({ ...base, gravity: 9 }).urgency, 'None');
});

test('spaces joined by comma', () => {
  assert.equal(overviewValues({ ...base, spaceNames: ['SoHarlem', 'Gym'] }).spaces, 'SoHarlem, Gym');
});

test('schedule: the next time; a past one-off is no time', () => {
  assert.equal(overviewValues({ ...base, schedules: [weekly] }).schedule, 'Wed · 7–11pm');
  const past = { recur: 'once' as const, days: [], date: '2026-10-01', startMinute: null, durationMinutes: null };
  assert.equal(overviewValues({ ...base, schedules: [past] }).schedule, 'No time');
});

test('notes: 1 note, 4 notes', () => {
  assert.equal(overviewValues({ ...base, noteCount: 1 }).notes, '1 note');
  assert.equal(overviewValues({ ...base, noteCount: 4 }).notes, '4 notes');
});
