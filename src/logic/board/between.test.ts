import test from 'node:test';
import assert from 'node:assert/strict';
import { between } from './order';

test('between finds a position between two others', () => {
  assert.equal(between(1, 2), 1.5);
  assert.equal(between(null, 0), -1024);
  assert.equal(between(5, null), 1029);
  assert.equal(between(null, null), 1024);
});
