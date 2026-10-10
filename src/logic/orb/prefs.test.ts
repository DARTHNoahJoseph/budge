/**
 * The orb's saved settings: size, menu side, and where it was left. Stored
 * data from an older or broken version falls back field by field. Plain Node.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { parseOrbPrefs, DEFAULT_ORB_PREFS, onOrbPrefsChanged, notifyOrbPrefsChanged } from './prefs';

test('nothing stored gives the defaults: half an inch, menu on the left, top left', () => {
  assert.deepEqual(parseOrbPrefs(undefined), { size: 80, side: 'left', spot: null });
  assert.deepEqual(DEFAULT_ORB_PREFS, { size: 80, side: 'left', spot: null });
  assert.deepEqual(parseOrbPrefs('garbage'), DEFAULT_ORB_PREFS);
});

test('size is kept between 40 and 160; anything else falls back to 80', () => {
  assert.equal(parseOrbPrefs({ size: 500 }).size, 160);
  assert.equal(parseOrbPrefs({ size: 'big' }).size, 80);
  assert.equal(parseOrbPrefs({ size: NaN }).size, 80);
});

test('menu side is left or right', () => {
  assert.equal(parseOrbPrefs({ side: 'top' }).side, 'left');
  assert.equal(parseOrbPrefs({ side: 'right' }).side, 'right');
});

test('a broken saved spot is dropped, not trusted', () => {
  assert.equal(parseOrbPrefs({ spot: { fx: 0.5, fy: NaN } }).spot, null);
  assert.equal(parseOrbPrefs({ spot: { fx: 1.4, fy: 0.2 } }).spot, null);
  assert.equal(parseOrbPrefs({ spot: 'here' }).spot, null);
});

test('valid prefs round-trip unchanged', () => {
  const p = { size: 120, side: 'right' as const, spot: { fx: 0.8, fy: 0.6 } };
  assert.deepEqual(parseOrbPrefs(JSON.parse(JSON.stringify(p))), p);
});

test('Settings changes reach the orb right away', () => {
  let calls = 0;
  const off = onOrbPrefsChanged(() => calls++);
  notifyOrbPrefsChanged();
  off();
  notifyOrbPrefsChanged();
  assert.equal(calls, 1);
});
