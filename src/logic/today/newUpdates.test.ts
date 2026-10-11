import test from 'node:test';
import assert from 'node:assert/strict';
import { newSince } from './newUpdates';

test('counts updates that appeared since the last look', () => {
  assert.equal(newSince(['a', 'b'], ['a', 'b', 'c']), 1);
  assert.equal(newSince(['a', 'b'], ['b']), 0);
  assert.equal(newSince(null, ['a', 'b']), 0); // the first look is not "new"
});
