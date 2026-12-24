import test from 'node:test';
import assert from 'node:assert/strict';
import { follow, stillMeant, type Swapped } from './follow';

const swap = (became: Record<string, string>, ...swapped: string[]): Swapped => ({ became: new Map(Object.entries(became)), swapped: new Set(swapped) });

test('ids held past a pull go by the version they were, and what they’re called now', () => {
  const swaps: Swapped[] = [];
  const at = follow(() => swaps);
  assert.deepEqual([at.now('trip'), at.was('trip')], ['trip', 'trip']);
  swaps.push(swap({ trip: 'trip2', line: 'line2', time: 'time2' }, 'trip', 'line', 'time'));
  assert.deepEqual(['trip', 'line', 'other'].map(at.now), ['trip2', 'line2', 'other']);
  // A check-in that's still to be made has its time's id, and the day.
  assert.equal(at.now('time@2026-12-14'), 'time2@2026-12-14');
  // The same as ever for the screen, however often.
  swaps.push(swap({ trip2: 'trip3' }, 'trip2'));
  assert.deepEqual([at.now('trip'), at.was('trip3'), at.was('line2'), at.was('other')], ['trip3', 'trip', 'line', 'other']);
  // What's held from now on under the old id is the copy that has it.
  const later = follow(() => swaps);
  assert.deepEqual([later.now('trip'), later.was('trip3')], ['trip', 'trip3']);
});

test('…and nothing, once nothing has that version: the copy that has its id is another', () => {
  const swaps: Swapped[] = [];
  const at = follow(() => swaps);
  swaps.push(swap({}, 'trip', 'line', 'time'));
  assert.deepEqual(['trip', 'line', 'time@2026-12-14', 'other'].map(at.now), [null, null, null, 'other']);
  swaps.push(swap({ trip: 'trip2' }, 'trip'));
  assert.equal(at.now('trip'), null);
  // Its new one goes too.
  const next = follow(() => swaps);
  swaps.push(swap({ trip: 'trip4' }, 'trip'), swap({}, 'trip4'));
  assert.equal(next.now('trip'), null);
});

test('what was tapped just before a pull is done to the version it was tapped on, or one that says the same, and no other', () => {
  const tapped = { key: 0, says: 'Trip, his' };
  // The card hasn't started again: it's that version, whatever a pull has changed in it since.
  assert.equal(stillMeant(tapped, { key: 0, says: 'Trip, his, and a line from his other phone' }), true);
  // It has: nothing has his version any more.
  assert.equal(stillMeant(tapped, { key: 1, says: 'Trip, his' }), true);
  assert.equal(stillMeant(tapped, { key: 1, says: 'Trip, hers' }), false);
  // Gone altogether, before or since: there's nothing to compare, so nothing is done.
  assert.equal(stillMeant(tapped, { key: 1, says: null }), false);
  assert.equal(stillMeant({ key: 0, says: null }, { key: 1, says: null }), false);
});
