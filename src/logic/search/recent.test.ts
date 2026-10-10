import test from 'node:test';
import assert from 'node:assert/strict';
import { pushRecent } from './recent';

test('recent searches: newest first, no repeats, trimmed, at most 8', () => {
  assert.deepEqual(pushRecent([], '  gym '), ['gym']);
  assert.deepEqual(pushRecent(['tax', 'gym'], 'Gym'), ['Gym', 'tax']);
  assert.deepEqual(pushRecent(['a'], '   '), ['a']);
  const many = ['1', '2', '3', '4', '5', '6', '7', '8'];
  assert.deepEqual(pushRecent(many, '9'), ['9', '1', '2', '3', '4', '5', '6', '7']);
});
