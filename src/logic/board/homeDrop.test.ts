import test from 'node:test';
import assert from 'node:assert/strict';
import { homeDrop, movesPin } from './homeDrop';

// Window coordinates. Space chips in a row at y 100–136; pins a, b, c (80 tall, 8 apart) from y 200; Recent from 460.
const chips = [
  { id: 'health', rect: { x: 80, y: 100, w: 90, h: 36 } },
  { id: 'work', rect: { x: 180, y: 100, w: 80, h: 36 } },
];
const pins = [
  { id: 'a', y: 200, h: 80 },
  { id: 'b', y: 288, h: 80 },
  { id: 'c', y: 376, h: 80 },
];
const zone = { top: 170, bottom: 460 };
const base = { chips, pins, pinZone: zone };

test('over a Space in the bar: that Space', () => {
  assert.deepEqual(homeDrop({ ...base, id: 'x', finger: { x: 120, y: 118 } }), { kind: 'space', id: 'health' });
  assert.deepEqual(homeDrop({ ...base, id: 'x', finger: { x: 262, y: 118 } }), { kind: 'space', id: 'work' }); // a little slop
});

test('among the pins: before the first pin whose middle is below the finger', () => {
  assert.deepEqual(homeDrop({ ...base, id: 'x', finger: { x: 100, y: 230 } }), { kind: 'pin', before: 'a' });
  assert.deepEqual(homeDrop({ ...base, id: 'x', finger: { x: 100, y: 300 } }), { kind: 'pin', before: 'b' });
  assert.deepEqual(homeDrop({ ...base, id: 'x', finger: { x: 100, y: 450 } }), { kind: 'pin', before: null });
});

test('a pin being dragged is skipped when finding its place', () => {
  // Dragging 'a' down past b's middle (328): goes before c.
  assert.deepEqual(homeDrop({ ...base, id: 'a', finger: { x: 100, y: 340 } }), { kind: 'pin', before: 'c' });
});

test('with no pins yet, the zone (the "drop here to pin" box) pins it', () => {
  assert.deepEqual(homeDrop({ chips, pins: [], pinZone: { top: 170, bottom: 240 }, id: 'x', finger: { x: 100, y: 200 } }), { kind: 'pin', before: null });
});

test('anywhere else: nothing (the card goes back)', () => {
  assert.deepEqual(homeDrop({ ...base, id: 'x', finger: { x: 100, y: 600 } }), { kind: 'none' });
  assert.deepEqual(homeDrop({ ...base, id: 'x', finger: { x: 20, y: 150 } }), { kind: 'none' });
  assert.deepEqual(homeDrop({ chips: [], pins: [], pinZone: null, id: 'x', finger: { x: 100, y: 200 } }), { kind: 'none' });
});

test('a pin dropped back where it was (among the pins shown) changes nothing, even with hidden pins between', () => {
  // Shown: a, c (b is hidden by a Space, or done). Dropping a before c is where it already is.
  assert.equal(movesPin(['a', 'c'], 'a', 'c'), false);
  assert.equal(movesPin(['a', 'c'], 'c', null), false);
  assert.equal(movesPin(['a', 'c'], 'c', 'a'), true);
  assert.equal(movesPin(['a', 'c'], 'a', null), true);
  // Not a pin yet: dropping it pins it.
  assert.equal(movesPin(['a', 'c'], 'x', 'c'), true);
});
