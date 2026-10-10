import test from 'node:test';
import assert from 'node:assert/strict';
import { HOLD_MS, MOVE_SLOP, PRE_HOLD_SLOP, createOrbTracker } from './gesture';

test('the thresholds', () => {
  assert.equal(HOLD_MS, 300);
  assert.equal(MOVE_SLOP, 8);
  assert.equal(PRE_HOLD_SLOP, 10);
});

test('quick tap opens the menu', () => {
  const t = createOrbTracker();
  t.down(0, 100, 100);
  t.move(60, 102, 101);
  assert.equal(t.up(120), 'menu');
});

test('hold and let go captures', () => {
  const t = createOrbTracker();
  t.down(0, 100, 100);
  assert.equal(t.hold(300), true);
  assert.equal(t.up(400), 'capture');
});

test('the hold counts even if the timer is late', () => {
  const t = createOrbTracker();
  t.down(0, 100, 100);
  assert.equal(t.up(350), 'capture');
});

test('jitter under the slop is still capture', () => {
  const t = createOrbTracker();
  t.down(0, 100, 100);
  t.hold(300);
  assert.equal(t.move(380, 105, 105), 'none'); // 7.07 pt from the hold point
  assert.equal(t.up(450), 'capture');
});

test('finger roll before the hold does not count against capture', () => {
  const t = createOrbTracker();
  t.down(0, 100, 100);
  t.move(150, 106, 100); // 6 pt before the hold, under the pre-hold slop
  t.hold(300);
  assert.equal(t.move(350, 109, 100), 'none'); // only 3 pt since the hold
  assert.equal(t.up(400), 'capture');
});

test('hold and move drags', () => {
  const t = createOrbTracker();
  t.down(0, 100, 100);
  t.hold(300);
  assert.equal(t.move(320, 108, 100), 'startDrag');
  assert.equal(t.move(340, 140, 100), 'drag');
  assert.equal(t.up(400), 'drag');
});

test('a quick swipe cancels', () => {
  const t = createOrbTracker();
  t.down(0, 100, 100);
  assert.equal(t.move(100, 130, 100), 'cancel');
  assert.equal(t.up(150), 'cancel');
});

test('a cancelled swipe never becomes a drag, however long it goes on', () => {
  const t = createOrbTracker();
  t.down(0, 100, 100);
  t.move(100, 120, 100);
  assert.equal(t.hold(300), false);
  assert.equal(t.move(350, 125, 100), 'none');
  assert.equal(t.move(500, 200, 100), 'none');
  assert.equal(t.up(600), 'cancel');
});

test('once held, the touch must not be taken away', () => {
  const t = createOrbTracker();
  t.down(0, 100, 100);
  assert.equal(t.keepTouch(), false);
  t.hold(300);
  assert.equal(t.keepTouch(), true);
});
