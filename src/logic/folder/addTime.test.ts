import test from 'node:test';
import assert from 'node:assert/strict';
import { timesToAdd, type AddTimeChoice } from './addTime';

// Monday 2 November 2026, 10:30.
const now = new Date(2026, 10, 2, 10, 30);
const base: AddTimeChoice = { how: 'once', date: '2026-11-03', days: [], allDay: false, start: 9 * 60, end: 17 * 60, weeks: 0 };
const run = (o: Partial<AddTimeChoice>) => timesToAdd({ ...base, ...o }, now);

test('one time: that day, from start to end', () => {
  assert.deepEqual(run({}), { ok: true, times: [{ recur: 'once', days: [], date: '2026-11-03', startMinute: 540, durationMinutes: 480 }] });
});

test('one time all day has no time', () => {
  const r = run({ allDay: true, date: '2026-11-02' });
  assert.ok(r.ok && r.times[0].startMinute === null && r.times[0].durationMinutes === null);
});

test('one time already past is refused; later today is fine', () => {
  assert.deepEqual(run({ date: '2026-11-01' }), { ok: false, reason: 'past' });
  assert.deepEqual(run({ date: '2026-11-02', start: 9 * 60 }), { ok: false, reason: 'past' });
  assert.ok(run({ date: '2026-11-02', start: 11 * 60, end: 12 * 60 }).ok);
});

test('every day repeats on all seven days, every week', () => {
  assert.deepEqual(run({ how: 'daily' }), { ok: true, times: [{ recur: 'weekly', days: [0, 1, 2, 3, 4, 5, 6], date: null, startMinute: 540, durationMinutes: 480 }] });
});

test('certain days: sorted, no repeats; none chosen is refused', () => {
  const r = run({ how: 'weekly', days: [5, 1, 3, 1] });
  assert.ok(r.ok);
  assert.deepEqual(r.ok && r.times[0].days, [1, 3, 5]);
  assert.deepEqual(run({ how: 'weekly', days: [] }), { ok: false, reason: 'no-days' });
});

test('the end must come after the start, by at least five minutes', () => {
  assert.deepEqual(run({ end: 9 * 60 }), { ok: false, reason: 'end-before-start' });
  assert.deepEqual(run({ end: 8 * 60 }), { ok: false, reason: 'end-before-start' });
  assert.deepEqual(run({ end: 9 * 60 + 3 }), { ok: false, reason: 'too-short' });
});

test('for two weeks: one-time dates on those days, skipping a time already past today', () => {
  // Mon/Wed 9–5 for 2 weeks from Monday 10:30: today's 9am has passed.
  const r = run({ how: 'weekly', days: [1, 3], weeks: 2 });
  assert.ok(r.ok);
  assert.deepEqual(r.ok && r.times.map((t) => t.date), ['2026-11-04', '2026-11-09', '2026-11-11']);
  assert.ok(r.ok && r.times.every((t) => t.recur === 'once'));
});

test('every day for a week, all day, includes today', () => {
  const r = run({ how: 'daily', weeks: 1, allDay: true });
  assert.ok(r.ok && r.times.length === 7 && r.times[0].date === '2026-11-02');
});
