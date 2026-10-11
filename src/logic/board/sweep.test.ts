import test from 'node:test';
import assert from 'node:assert/strict';
import { sweep } from './sweep';

const rows = [
  { id: 'a', y: 100, h: 80 },
  { id: 'b', y: 188, h: 80 },
  { id: 'c', y: 276, h: 80 },
  { id: 'd', y: 364, h: 80 },
];

test('dragging down from a card selects every card the finger has passed (and the one it started on)', () => {
  assert.deepEqual(sweep(rows, [], 120, 300), ['a', 'b', 'c']);
});

test('dragging up works the same way', () => {
  assert.deepEqual(sweep(rows, [], 400, 200), ['b', 'c', 'd']);
});

test('starting on a selected card deselects the swept ones instead; the rest of the selection stays', () => {
  assert.deepEqual(sweep(rows, ['a', 'b', 'd'], 120, 200), ['d']);
});

test('starting off any card does nothing', () => {
  assert.deepEqual(sweep(rows, ['a'], 10, 300), ['a']);
});
