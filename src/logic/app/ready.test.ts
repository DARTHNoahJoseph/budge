import test from 'node:test';
import assert from 'node:assert/strict';
import { createReady } from './ready';

test('listeners hear the first screen once', () => {
  const r = createReady();
  let n = 0;
  r.onFirstScreen(() => n++);
  r.firstScreenDrawn();
  r.firstScreenDrawn();
  assert.equal(n, 1);
});

test('a listener added after the first screen is called at once', () => {
  const r = createReady();
  r.firstScreenDrawn();
  let n = 0;
  r.onFirstScreen(() => n++);
  assert.equal(n, 1);
});
