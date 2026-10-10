/**
 * The Budge orb's geometry: size limits, keeping it on screen, VoiceOver
 * moves, and the five dots' orbits. Plain Node.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  clampSize,
  touchSize,
  clampCenter,
  defaultCenter,
  toFractions,
  fromFractions,
  step,
  describeSpot,
  DOTS,
  dotAt,
  type Screen,
} from './geometry';

const s: Screen = { w: 390, h: 844, insets: { top: 47, right: 0, bottom: 34, left: 0 } };

test('size stays between a quarter inch and an inch (40–160 pt), default half an inch', () => {
  assert.equal(clampSize(10), 40);
  assert.equal(clampSize(500), 160);
  assert.equal(clampSize(NaN), 80);
  assert.equal(clampSize(80), 80);
});

test('the touch area never drops below 44 pt', () => {
  assert.equal(touchSize(40), 44);
  assert.equal(touchSize(80), 80);
});

test('the orb is kept inside the safe area with a 12 pt margin', () => {
  assert.deepEqual(clampCenter({ x: -50, y: -50 }, 80, s), { x: 12 + 40, y: 47 + 12 + 40 });
  assert.deepEqual(clampCenter({ x: 9999, y: 9999 }, 80, s), {
    x: 390 - 12 - 40,
    y: 844 - 34 - 12 - 40,
  });
  assert.equal(clampCenter({ x: -50, y: 300 }, 40, s).x, 12 + 22, 'a small orb clamps by its 44 pt touch area');
});

test('it starts in the top left', () => {
  const corner = clampCenter({ x: 0, y: 0 }, 80, s);
  assert.deepEqual(defaultCenter(80, s), { x: corner.x + 10, y: corner.y });
});

test('a saved spot round-trips through screen fractions', () => {
  const p = { x: 200, y: 400 };
  const back = fromFractions(toFractions(p, s), 80, s);
  assert.ok(Math.abs(back.x - p.x) < 1e-9 && Math.abs(back.y - p.y) < 1e-9);
});

test('fromFractions clamps a saved spot that is now off screen', () => {
  const big: Screen = { w: 430, h: 932, insets: { top: 59, right: 0, bottom: 34, left: 0 } };
  const small: Screen = { w: 375, h: 667, insets: { top: 20, right: 0, bottom: 0, left: 0 } };
  const saved = toFractions({ x: 420, y: 900 }, big);
  const back = fromFractions(saved, 80, small);
  assert.ok(back.x <= 375 - 12 - 40);
  assert.ok(back.y <= 667 - 12 - 40);
});

test('VoiceOver moves step 10% of the screen and stop at the edges', () => {
  const p = defaultCenter(80, s);
  assert.deepEqual(step(p, 'up', 80, s), p);
  assert.equal(step(p, 'right', 80, s).x, p.x + 39);
  let q = p;
  for (let i = 0; i < 20; i++) q = step(q, 'down', 80, s);
  assert.equal(q.y, 844 - 34 - 12 - 40);
});

test('VoiceOver names where the orb is', () => {
  assert.equal(describeSpot(defaultCenter(80, s), s), 'top left');
  assert.equal(describeSpot({ x: 195, y: 422 }, s), 'middle');
  assert.equal(describeSpot(clampCenter({ x: 9999, y: 9999 }, 80, s), s), 'bottom right');
  assert.equal(describeSpot({ x: 195, y: 100 }, s), 'top');
  assert.equal(describeSpot({ x: 20, y: 422 }, s), 'left');
});

test('five dots, each with its own period (5–9 s) and tilt (15°–70°)', () => {
  assert.equal(DOTS.length, 5);
  for (const d of DOTS) {
    assert.ok(d.period >= 5 && d.period <= 9, `period ${d.period}`);
    assert.ok(d.tilt >= 15 && d.tilt <= 70, `tilt ${d.tilt}`);
  }
  assert.equal(new Set(DOTS.map((d) => d.period)).size, 5);
});

test('the dots go clockwise on screen', () => {
  const d = { period: 8, tilt: 45, phase: 0, radius: 1.3, roll: 0 };
  const a = dotAt(d, 0, 20);
  const b = dotAt(d, 2, 20); // a quarter turn later
  assert.ok(a.x * b.y - a.y * b.x > 0, 'y-down cross product is positive for clockwise');
});

test('a dot passes in front of and behind the sphere, and repeats', () => {
  for (const d of DOTS) {
    const samples = Array.from({ length: 40 }, (_, i) => dotAt(d, (d.period * i) / 40, 20));
    const front = samples.filter((p) => p.front);
    const back = samples.filter((p) => !p.front);
    assert.ok(front.length > 0 && back.length > 0);
    assert.ok(Math.max(...front.map((p) => p.scale)) > Math.max(...back.map((p) => p.scale)));
    assert.ok(Math.min(...back.map((p) => p.opacity)) < 1);
    const p0 = dotAt(d, 1.234, 20);
    const p1 = dotAt(d, 1.234 + d.period, 20);
    assert.ok(Math.abs(p0.x - p1.x) < 1e-9 && Math.abs(p0.y - p1.y) < 1e-9);
  }
});
