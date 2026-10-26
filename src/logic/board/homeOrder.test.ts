import test from 'node:test';
import assert from 'node:assert/strict';
import { byPlace, moved, moves, orderDrop, parseOrder, withGroupOrder, type Row } from './homeOrder';

const all = () => true;

test('parseOrder: ids in order, junk dropped, duplicates once', () => {
  assert.deepEqual([...parseOrder('["a","b","a",3]')], [['a', 0], ['b', 1]]);
  assert.deepEqual([...parseOrder('nope')], []);
  assert.deepEqual([...parseOrder(undefined)], []);
});

test('byPlace: unplaced ideas first, then your order', () => {
  const rank = parseOrder('["c","a"]');
  const ids = ['a', 'b', 'c'].map((id) => ({ id })).sort((x, y) => byPlace(rank, x, y));
  assert.deepEqual(ids.map((x) => x.id), ['b', 'c', 'a']);
});

// Judge (5) a, b; Budge (3) c, d, e; Nudge (1) f — as Home shows them.
const rows: Row[] = [
  { id: 'a', y: 100, h: 80, gravity: 5 },
  { id: 'b', y: 188, h: 80, gravity: 5 },
  { id: 'c', y: 276, h: 80, gravity: 3 },
  { id: 'd', y: 364, h: 80, gravity: 3 },
  { id: 'e', y: 452, h: 80, gravity: 3 },
  { id: 'f', y: 540, h: 80, gravity: 1 },
];

test('orderDrop: anywhere within its urgency — first, between, last', () => {
  assert.deepEqual(orderDrop({ finger: { y: 280 }, id: 'e', rows, gap: 8 }), { kind: 'order', before: 'c' });
  assert.deepEqual(orderDrop({ finger: { y: 410 }, id: 'c', rows, gap: 8 }), { kind: 'order', before: 'e' });
  assert.deepEqual(orderDrop({ finger: { y: 530 }, id: 'c', rows, gap: 8 }), { kind: 'order', before: null });
});

test('orderDrop: among another urgency, it goes back (a Nudge by the Judges)', () => {
  assert.deepEqual(orderDrop({ finger: { y: 150 }, id: 'f', rows, gap: 8 }), { kind: 'none' });
  assert.deepEqual(orderDrop({ finger: { y: 580 }, id: 'c', rows, gap: 8 }), { kind: 'none' });
  assert.deepEqual(orderDrop({ finger: { y: 300 }, id: 'pinned', rows, gap: 8 }), { kind: 'none' });
});

test('moved / moves', () => {
  assert.deepEqual(moved(['c', 'd', 'e'], 'e', 'c'), ['e', 'c', 'd']);
  assert.deepEqual(moved(['c', 'd', 'e'], 'c', null), ['d', 'e', 'c']);
  assert.equal(moves(['c', 'd', 'e'], 'c', 'd'), false, 'back in place');
  assert.equal(moves(['c', 'd', 'e'], 'e', null), false);
  assert.equal(moves(['c', 'd', 'e'], 'd', 'c'), true);
});

test('withGroupOrder places a group, keeps others (hidden by a Space) where they were, null when unchanged', () => {
  assert.equal(withGroupOrder(undefined, ['e', 'c', 'd'], all), '["e","c","d"]');
  assert.equal(withGroupOrder('["x","c","y","d"]', ['d', 'c'], all), '["x","d","c","y"]');
  assert.equal(withGroupOrder('["c","d"]', ['c', 'd'], all), null);
  assert.equal(withGroupOrder('["gone","c"]', ['d', 'c'], (id) => id !== 'gone'), '["d","c"]');
});
