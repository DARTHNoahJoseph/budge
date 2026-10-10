import test from 'node:test';
import assert from 'node:assert/strict';
import { PULL_TO_SEARCH, pullDistance, scrolledDistance } from './pull';

// Dynamic Island phone: the list rests at y = -59 with contentInset.top = 0.
test('at rest there is no pull', () => {
  assert.equal(pullDistance(-59, 0, 59), 0);
});

test('a small drag stays well under the threshold', () => {
  assert.ok(pullDistance(-64, 0, 59) < PULL_TO_SEARCH);
});

test('a real pull crosses it', () => {
  assert.ok(pullDistance(-59 - 70, 0, 59) > PULL_TO_SEARCH);
});

test('scrolled distance is measured from rest too', () => {
  assert.equal(scrolledDistance(-59, 0, 59), 0);
  assert.equal(scrolledDistance(241, 0, 59), 300);
});
