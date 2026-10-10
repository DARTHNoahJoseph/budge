import test from 'node:test';
import assert from 'node:assert/strict';
import { BAR_HEIGHT, barFrame, dockCenter, isDocked } from './dock';

// iPhone with a home indicator: 390 × 844, 34 pt at the bottom.
const PHONE = { w: 390, h: 844, insets: { top: 59, right: 0, bottom: 34, left: 0 } };
// Older iPhone with a home button: no bottom inset.
const OLD = { w: 375, h: 667, insets: { top: 20, right: 0, bottom: 0, left: 0 } };

test('the orb rests bottom centre, where the tab bar was', () => {
  assert.deepEqual(dockCenter(80, PHONE), { x: 195, y: 778 });
  assert.deepEqual(dockCenter(80, OLD), { x: 187.5, y: 623 });
});

test('its touch area stays clear of the home indicator', () => {
  const c = dockCenter(80, PHONE);
  assert.ok(c.y + 40 <= PHONE.h - 21);
});

test('the bar is centred on the dock, inset from the edges', () => {
  const f = barFrame(80, PHONE);
  assert.equal(f.height, BAR_HEIGHT);
  assert.equal(f.top + f.height / 2, 778);
  assert.equal(f.left, 16);
  assert.equal(f.width, 358);
});

test('isDocked is true near the dock and false elsewhere', () => {
  assert.equal(isDocked({ x: 196, y: 776 }, 80, PHONE), true);
  assert.equal(isDocked({ x: 60, y: 120 }, 80, PHONE), false);
});
