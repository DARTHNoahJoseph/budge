import test from 'node:test';
import assert from 'node:assert/strict';
import { FAN_ITEM, fanMenuRadius, pageUnder, placeOrbFan } from './fanMenu';

const PHONE = { w: 390, h: 844, insets: { top: 59, right: 0, bottom: 34, left: 0 } };
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

test('four pages sit at 9, 11, 1 and 3 o\'clock (the founder\'s first layout)', () => {
  const c = { x: 195, y: 600 };
  const r = fanMenuRadius(80, 4);
  const pts = placeOrbFan(c, 80, PHONE, 4);
  assert.equal(Math.round(pts[0].x), Math.round(195 - r));
  assert.equal(Math.round(pts[0].y), 600);
  assert.equal(Math.round(pts[1].x), Math.round(195 - r / 2));
  assert.equal(Math.round(pts[1].y), Math.round(600 - (r * Math.sqrt(3)) / 2));
  assert.equal(Math.round(pts[3].x), Math.round(195 + r));
});

test('five pages spread evenly from 9 to 3 o\'clock, top one at 12', () => {
  const c = { x: 195, y: 600 };
  const pts = placeOrbFan(c, 80, PHONE, 5);
  assert.equal(Math.round(pts[2].x), 195);
  assert.ok(pts[2].y < c.y);
  assert.equal(Math.round(pts[0].y), Math.round(pts[4].y));
});

test('buttons never overlap, however many there are', () => {
  for (const n of [4, 5, 6, 7]) {
    const pts = placeOrbFan({ x: 195, y: 600 }, 80, PHONE, n);
    for (let i = 1; i < n; i++) assert.ok(dist(pts[i], pts[i - 1]) >= FAN_ITEM + 6, `n=${n}`);
  }
});

test('from the bottom spot the fan lifts clear of the home indicator', () => {
  const pts = placeOrbFan({ x: 195, y: 778 }, 80, PHONE, 5);
  for (const p of pts) assert.ok(p.y + FAN_ITEM / 2 + 14 <= PHONE.h - PHONE.insets.bottom - 8);
});

test('from the top half, the fan opens downward', () => {
  const c = { x: 195, y: 150 };
  const pts = placeOrbFan(c, 80, PHONE, 5);
  assert.ok(pts[2].y > c.y);
});

test('near a side edge, every page stays fully on screen', () => {
  for (const x of [30, 360]) {
    for (const p of placeOrbFan({ x, y: 778 }, 80, PHONE, 5)) {
      assert.ok(p.x - FAN_ITEM / 2 >= 8 && p.x + FAN_ITEM / 2 <= PHONE.w - 8, `x=${x} → ${p.x}`);
    }
  }
});

test('the radius clears the orb and grows with the number of pages', () => {
  assert.ok(fanMenuRadius(80, 5) >= 40 + FAN_ITEM / 2 + 8);
  assert.ok(fanMenuRadius(80, 7) > fanMenuRadius(80, 5));
});

test('the page under a sliding finger is the nearest one within reach', () => {
  const spots = [{ x: 100, y: 100 }, { x: 200, y: 50 }, { x: 300, y: 100 }];
  assert.equal(pageUnder({ x: 205, y: 60 }, spots), 1);
  assert.equal(pageUnder({ x: 120, y: 110 }, spots), 0);
  assert.equal(pageUnder({ x: 200, y: 300 }, spots), -1);
});
