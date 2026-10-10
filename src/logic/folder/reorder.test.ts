import test from 'node:test';
import assert from 'node:assert/strict';
import { dropTarget } from './reorder';

// Four lines, 40 pt each, stacked from y = 0.
const tops = [0, 40, 80, 120];
const heights = [40, 40, 40, 40];
const ids = ['a', 'b', 'c', 'd'];

test('dragging a line down past the middle of the next one moves it after that one', () => {
  // 'a' dragged 50 pt down: its centre (20+50=70) is past 'b''s middle (60) → before 'c'.
  assert.deepEqual(dropTarget(ids, tops, heights, 0, 50), { index: 1, before: 'c' });
});

test('a small drag leaves it where it is', () => {
  assert.deepEqual(dropTarget(ids, tops, heights, 1, 10), { index: 1, before: 'c' });
});

test('dragging up past the line above puts it before that line', () => {
  assert.deepEqual(dropTarget(ids, tops, heights, 2, -45), { index: 1, before: 'b' });
});

test('dragging past the end puts it last', () => {
  assert.deepEqual(dropTarget(ids, tops, heights, 0, 500), { index: 3, before: null });
});

test('dragging past the start puts it first', () => {
  assert.deepEqual(dropTarget(ids, tops, heights, 3, -500), { index: 0, before: 'a' });
});
