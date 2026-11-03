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

test('a quick slide opens the fan to choose by sliding', () => {
  const t = createOrbTracker();
  t.down(0, 100, 100);
  assert.equal(t.move(100, 130, 100), 'fan');
  assert.equal(t.move(140, 150, 90), 'fan');
  assert.equal(t.up(200), 'fan');
});

test('a slide never becomes a drag of the orb, however long it goes on', () => {
  const t = createOrbTracker();
  t.down(0, 100, 100);
  t.move(100, 120, 100);
  assert.equal(t.hold(300), false);
  assert.equal(t.move(350, 125, 100), 'fan');
  assert.equal(t.move(500, 200, 100), 'fan');
  assert.equal(t.up(600), 'fan');
  assert.equal(t.isCarrying(), false);
});

test('a sliding finger keeps the touch', () => {
  const t = createOrbTracker();
  t.down(0, 100, 100);
  t.move(100, 130, 100);
  assert.equal(t.keepTouch(), true);
});

test('once held, the touch must not be taken away', () => {
  const t = createOrbTracker();
  t.down(0, 100, 100);
  assert.equal(t.keepTouch(), false);
  t.hold(300);
  assert.equal(t.keepTouch(), true);
});

test('menu open: hold the orb and it tucks the menu, then moves freely', () => {
  const t = createOrbTracker();
  t.down(0, 100, 100, true);
  assert.equal(t.hold(300), true);
  assert.equal(t.move(320, 109, 100), 'startDrag');
  assert.equal(t.move(340, 200, 300), 'drag');
  assert.equal(t.up(400), 'drag');
});

test('menu open: hold and let go without moving just tucks the menu (no capture)', () => {
  const t = createOrbTracker();
  t.down(0, 100, 100, true);
  t.hold(300);
  assert.equal(t.up(500), 'tuck');
});

test('menu open: moving the orb at once grabs it (no hold needed); a quick tap still closes the menu', () => {
  const tap = createOrbTracker();
  tap.down(0, 100, 100, true);
  assert.equal(tap.up(100), 'menu');
  const grab = createOrbTracker();
  grab.down(0, 100, 100, true);
  assert.equal(grab.move(40, 104, 104), 'none'); // under the slop: still a tap
  assert.equal(grab.move(80, 110, 100), 'startDrag');
  assert.equal(grab.move(120, 250, 400), 'drag');
  assert.equal(grab.keepTouch(), true);
  assert.equal(grab.up(200), 'drag');
});

test('menu closed: a quick slide still opens the fan to pick a page', () => {
  const t = createOrbTracker();
  t.down(0, 100, 100);
  assert.equal(t.move(100, 130, 100), 'fan');
});
