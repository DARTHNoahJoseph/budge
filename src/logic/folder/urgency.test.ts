import test from 'node:test';
import assert from 'node:assert/strict';
import { URGENCY, colorForGravity, gravityForColor } from './urgency';
import { CHARACTER } from '../../design/palette';

test('urgency 1–5 is Nudge … Judge, each in its character color', () => {
  assert.deepEqual(URGENCY.map((u) => u.key), ['nudge', 'mudge', 'budge', 'hudge', 'judge']);
  assert.deepEqual(URGENCY.map((u) => u.gravity), [1, 2, 3, 4, 5]);
  URGENCY.forEach((u) => assert.equal(u.color, CHARACTER[u.key]));
});

test('colorForGravity: a character color for 1–5, else null', () => {
  assert.equal(colorForGravity(1), CHARACTER.nudge);
  assert.equal(colorForGravity(5), CHARACTER.judge);
  for (const g of [null, 0, 6, 2.5, NaN]) assert.equal(colorForGravity(g), null, String(g));
});

test('gravityForColor: matches a character hex in any case, else null', () => {
  assert.equal(gravityForColor(CHARACTER.hudge), 4);
  assert.equal(gravityForColor(CHARACTER.hudge.toLowerCase()), 4);
  assert.equal(gravityForColor(CHARACTER.workspace), null);
  assert.equal(gravityForColor('#123456'), null);
  assert.equal(gravityForColor(null), null);
});
