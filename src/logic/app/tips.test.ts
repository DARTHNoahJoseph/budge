import test from 'node:test';
import assert from 'node:assert/strict';
import { TIPS, parseTips, showTip, withTip } from './tips';

test('a tip shows where its gesture is first useful, and never again once seen', () => {
  assert.equal(showTip('today-swipe', { seen: [], ready: true }), true);
  assert.equal(showTip('today-swipe', { seen: ['today-swipe'], ready: true }), false);
  assert.equal(showTip('today-swipe', { seen: [], ready: false }), false); // nothing to swipe yet
});

test('seen tips are kept (once each) and read safely', () => {
  assert.deepEqual(withTip(['a'], 'b'), ['a', 'b']);
  assert.deepEqual(withTip(['a'], 'a'), ['a']);
  assert.deepEqual(parseTips('["a",3]'), ['a']);
  assert.deepEqual(parseTips('nope'), []);
  assert.deepEqual(parseTips(undefined), []);
});

test('every tip has words', () => {
  for (const t of Object.values(TIPS)) assert.ok(t.length > 10);
});
