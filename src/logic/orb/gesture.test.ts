import test from 'node:test';
import assert from 'node:assert/strict';
import { HOLD_MS, MOVE_SLOP, classifyOrbRelease, isDragging } from './gesture';

test('the thresholds are a third of a second and 8 points', () => {
  assert.equal(HOLD_MS, 300);
  assert.equal(MOVE_SLOP, 8);
});

test('quick tap opens the menu', () => {
  assert.equal(classifyOrbRelease({ heldMs: 120, movedPt: 2 }), 'menu');
});

test('hold and let go captures', () => {
  assert.equal(classifyOrbRelease({ heldMs: 300, movedPt: 0 }), 'capture');
});

test('jitter under the slop is still capture', () => {
  assert.equal(classifyOrbRelease({ heldMs: 450, movedPt: 7.9 }), 'capture');
});

test('hold and move drags', () => {
  assert.equal(classifyOrbRelease({ heldMs: 320, movedPt: 8 }), 'drag');
});

test('a quick swipe cancels', () => {
  assert.equal(classifyOrbRelease({ heldMs: 150, movedPt: 30 }), 'cancel');
});

test('isDragging needs both the hold and the movement', () => {
  assert.equal(isDragging({ heldMs: 299, movedPt: 50 }), false);
  assert.equal(isDragging({ heldMs: 300, movedPt: 7 }), false);
  assert.equal(isDragging({ heldMs: 300, movedPt: 8 }), true);
});
