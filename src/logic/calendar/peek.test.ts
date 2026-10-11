import test from 'node:test';
import assert from 'node:assert/strict';
import { weekPeek } from './peek';

test('the next seven days from today, each with its letter and how many points it has', () => {
  const byDay = { '2026-10-12': [{ finished: false }, { finished: false }], '2026-10-14': [{ finished: true }, { finished: false }] };
  const days = weekPeek(byDay, '2026-10-12'); // a Monday
  assert.deepEqual(days.map((d) => d.date), ['2026-10-12', '2026-10-13', '2026-10-14', '2026-10-15', '2026-10-16', '2026-10-17', '2026-10-18']);
  assert.deepEqual(days.map((d) => d.letter).join(''), 'MTWTFSS');
  // A finished folder's past points are history, not plans: not counted.
  assert.deepEqual(days.map((d) => d.count), [2, 0, 1, 0, 0, 0, 0]);
  assert.equal(days[0].today, true);
});
