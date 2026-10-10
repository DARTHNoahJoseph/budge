import test from 'node:test';
import assert from 'node:assert/strict';
import { FAN_ITEM, fanMenuRadius, placeOrbFan } from './fanMenu';

const PHONE = { w: 390, h: 844, insets: { top: 59, right: 0, bottom: 34, left: 0 } };

test("from the bottom, the pages sit at 9, 11, 1 and 3 o'clock, lifted clear of the home indicator", () => {
  const c = { x: 195, y: 778 };
  const r = fanMenuRadius(80);
  const pts = placeOrbFan(c, 80, PHONE);
  // The clock-face shape, wherever the fan ends up:
  assert.equal(Math.round(pts[3].x - pts[0].x), Math.round(2 * r));
  assert.equal(Math.round(pts[0].y), Math.round(pts[3].y));
  assert.equal(Math.round(pts[0].y - pts[1].y), Math.round((r * Math.sqrt(3)) / 2));
  assert.equal(Math.round(pts[2].x - pts[1].x), Math.round(r));
  assert.equal(Math.round(pts[0].x), Math.round(195 - r));
  // Labels under the 9 and 3 o'clock pages stay above the bottom inset.
  assert.ok(pts[0].y + FAN_ITEM / 2 + 14 <= PHONE.h - PHONE.insets.bottom - 8);
});

test('from the top half, the fan opens downward (9, 7, 5, 3)', () => {
  const c = { x: 195, y: 150 };
  const r = fanMenuRadius(80);
  const pts = placeOrbFan(c, 80, PHONE);
  assert.ok(pts[1].y > c.y && pts[2].y > c.y);
  assert.equal(Math.round(pts[0].x), Math.round(195 - r));
});

test('near a side edge, every page stays fully on screen', () => {
  for (const x of [30, 360]) {
    for (const p of placeOrbFan({ x, y: 778 }, 80, PHONE)) {
      assert.ok(p.x - FAN_ITEM / 2 >= 8 && p.x + FAN_ITEM / 2 <= PHONE.w - 8, `x=${x} → ${p.x}`);
    }
  }
});

test('the radius clears the orb', () => {
  assert.ok(fanMenuRadius(80) >= 40 + FAN_ITEM / 2 + 8);
  assert.ok(fanMenuRadius(160) > fanMenuRadius(80));
});
