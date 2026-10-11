import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY_END, DAY_START, HOUR_PT, dayRange, layoutDay, minuteToY, monthGrid, nextLevel, resizedDuration, weekOf, yToMinute, isResizable } from './geometry';

test('month grid always has six weeks starting on Sunday', () => {
  const g = monthGrid('2026-10-10');
  assert.equal(g.length, 6);
  assert.ok(g.every((w) => w.length === 7));
  assert.equal(g[0][0], '2026-09-27'); // Oct 1 2026 is a Thursday
  assert.equal(g[0][4], '2026-10-01');
  assert.equal(g[5][6], '2026-11-07');
});

test('week of a date runs Sunday to Saturday', () => {
  assert.deepEqual(weekOf('2026-10-10'), ['2026-10-04', '2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10']);
  assert.equal(weekOf('2026-10-11')[0], '2026-10-11');
});

test('range is 6am to 10pm and stretches to fit early and late blocks', () => {
  assert.deepEqual(dayRange([]), { start: DAY_START, end: DAY_END });
  assert.deepEqual(dayRange([{ startMinute: 5 * 60 + 30, endMinute: 6 * 60 + 30 }, { startMinute: 22 * 60, endMinute: 23 * 60 + 10 }]), { start: 5 * 60, end: 24 * 60 });
});

test('minute ↔ y round-trips and snaps to 15', () => {
  const r = { start: 6 * 60, end: 22 * 60 };
  assert.equal(minuteToY(7 * 60, r), HOUR_PT);
  assert.equal(yToMinute(HOUR_PT, r), 7 * 60);
  assert.equal(yToMinute(HOUR_PT * 1.3, r), 7 * 60 + 15);
  assert.equal(yToMinute(-50, r), 6 * 60);
  assert.equal(yToMinute(HOUR_PT * 100, r), 22 * 60);
});

test('overlapping blocks share the width; separate ones get it all', () => {
  const r = { start: 6 * 60, end: 22 * 60 };
  const out = layoutDay([
    { id: 'a', startMinute: 9 * 60, endMinute: 10 * 60 },
    { id: 'b', startMinute: 9 * 60 + 30, endMinute: 11 * 60 },
    { id: 'c', startMinute: 12 * 60, endMinute: 13 * 60 },
  ], r);
  const by = Object.fromEntries(out.map((o) => [o.id, o]));
  assert.deepEqual([by.a.column, by.a.columns, by.b.column, by.b.columns], [0, 2, 1, 2]);
  assert.deepEqual([by.c.column, by.c.columns], [0, 1]);
  assert.equal(by.a.top, HOUR_PT * 3);
  assert.equal(by.a.height, HOUR_PT);
});

test('a block across midnight is clipped to its day', () => {
  const r = dayRange([{ startMinute: 23 * 60, endMinute: 25 * 60 }]);
  assert.equal(r.end, 24 * 60);
  const [o] = layoutDay([{ id: 'x', startMinute: 23 * 60, endMinute: 25 * 60 }], r);
  assert.equal(o.top + o.height, minuteToY(24 * 60, r));
});

test('a very short block is still tall enough to touch', () => {
  const r = { start: 6 * 60, end: 22 * 60 };
  const [o] = layoutDay([{ id: 'x', startMinute: 9 * 60, endMinute: 9 * 60 + 5 }], r);
  assert.ok(o.height >= 22);
});

test('pinching out goes day → week → month and stops; pinching in comes back', () => {
  assert.equal(nextLevel('day', 'out'), 'week');
  assert.equal(nextLevel('week', 'out'), 'month');
  assert.equal(nextLevel('month', 'out'), 'month');
  assert.equal(nextLevel('month', 'in'), 'week');
  assert.equal(nextLevel('day', 'in'), 'day');
});

test('resizing by the bottom edge snaps to 15 minutes, never under 15', () => {
  const r = { start: 6 * 60, end: 22 * 60 };
  assert.equal(resizedDuration(9 * 60, 60, HOUR_PT / 2, r), 90);
  assert.equal(resizedDuration(9 * 60, 60, -HOUR_PT * 2, r), 15);
  assert.equal(resizedDuration(9 * 60, 60, HOUR_PT * 0.2, r), 75);
});

test('resizing: a touch that doesn’t reach the next quarter changes nothing (off-quarter starts, short and late points)', () => {
  const r = { start: 6 * 60, end: 22 * 60 };
  // 9:10 for 60 (ends 10:10): a few points' drag keeps 60, not 65.
  assert.equal(resizedDuration(9 * 60 + 10, 60, 2, r), 60);
  // A 5-minute point barely touched stays 5.
  assert.equal(resizedDuration(9 * 60, 5, 1, r), 5);
  // 23:00 for 120 (runs past midnight) barely touched keeps its 120.
  assert.equal(resizedDuration(23 * 60, 120, 2, r), 120);
});

test('resizing never runs past midnight, but a point already past it can keep (not grow) its length', () => {
  const r = { start: 6 * 60, end: 22 * 60 };
  assert.equal(resizedDuration(23 * 60, 30, HOUR_PT * 3, r), 60);
  assert.equal(resizedDuration(23 * 60, 120, HOUR_PT, r), 120);
  assert.equal(resizedDuration(23 * 60, 120, -HOUR_PT, r), 60);
});

test('only a schedule’s own regular point can be resized — not a moved one, a stored one, or one without a schedule', () => {
  const stored = new Set(['s1@2026-10-12']);
  assert.equal(isResizable({ id: 's1@2026-10-13', scheduleId: 's1', date: '2026-10-13', status: 'pending' }, stored), true);
  assert.equal(isResizable({ id: 's1@2026-10-12', scheduleId: 's1', date: '2026-10-12', status: 'pending' }, stored), false);
  assert.equal(isResizable({ id: 'moved-1', scheduleId: 's1', date: '2026-10-14', status: 'pending' }, stored), false);
  assert.equal(isResizable({ id: 's1@2026-10-13', scheduleId: 's1', date: '2026-10-13', status: 'done' }, stored), false);
  assert.equal(isResizable({ id: 'x', scheduleId: undefined, date: '2026-10-13', status: 'pending' }, stored), false);
});

test('resizing: a wobble of a few points near a rounding line still changes nothing (it takes half a step to move)', () => {
  const r = { start: 6 * 60, end: 22 * 60 };
  assert.equal(resizedDuration(9 * 60 + 10, 60, -3, r), 60);
  assert.equal(resizedDuration(9 * 60, 40, -2.5, r), 40);
  assert.equal(resizedDuration(9 * 60, 67, 1, r), 67);
  // A real drag of a quarter hour moves it, onto the quarter grid.
  assert.equal(resizedDuration(9 * 60 + 10, 60, HOUR_PT / 4, r), 80);
});
