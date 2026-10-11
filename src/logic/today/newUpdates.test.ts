import test from 'node:test';
import assert from 'node:assert/strict';
import { SEEN_CAP, newSince, unseenIds, withSeen } from './newUpdates';

test('counts updates that appeared since the last look', () => {
  assert.equal(newSince(['a', 'b'], ['a', 'b', 'c']), 1);
  assert.equal(newSince(['a', 'b'], ['b']), 0);
  assert.equal(newSince(null, ['a', 'b']), 0); // the first look is not "new"
});

test('seeing updates adds them to what was seen (one that leaves and comes back is not new again), capped', () => {
  assert.deepEqual(withSeen(['a', 'b'], ['b', 'c']), ['a', 'b', 'c']);
  assert.deepEqual(withSeen(null, ['a']), ['a']);
  // 'a' dropped out of what's shown, then came back: not new.
  assert.equal(newSince(withSeen(['a', 'b'], ['b', 'c']), ['a', 'c']), 0);
  const many = Array.from({ length: 250 }, (_, i) => `u${i}`);
  const kept = withSeen(many, ['new'])!;
  assert.equal(kept.length, SEEN_CAP);
  assert.equal(kept[kept.length - 1], 'new');
});

test('nothing to write when everything shown was already seen', () => {
  assert.equal(withSeen(['a', 'b'], ['a']), null);
});

test('unseen: shown now, not seen when the page was last opened, and not looked at since', () => {
  assert.deepEqual(unseenIds(['a'], ['a', 'b', 'c'], new Set(['c'])), ['b']);
  assert.deepEqual(unseenIds(null, ['a', 'b'], new Set()), []); // the first look: nothing is "new"
});
