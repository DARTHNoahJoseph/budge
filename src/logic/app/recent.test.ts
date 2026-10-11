import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecent } from './recent';

test('something just changed is fresh for a moment, then not; and only once', () => {
  const r = createRecent(2000);
  r.mark(['a', 'b'], 1000);
  assert.equal(r.take('a', 2500), true);
  assert.equal(r.take('a', 2600), false); // played once
  assert.equal(r.take('b', 3001), false); // too late
  assert.equal(r.take('c', 1000), false);
});
