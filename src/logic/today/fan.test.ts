/**
 * The check-in fan: which choices a point offers, where they sit, and which
 * one a held finger is pointing at. Plain Node.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { fanOptions, placeFan, pickChoice, FAN_RADIUS } from './fan';
import type { PlannerBlock } from './week';

function pb(over: Partial<PlannerBlock> = {}): PlannerBlock {
  return {
    id: 'b1',
    title: 'Gym',
    startMinute: 540,
    endMinute: 600,
    time: '9am–10am',
    leaveBy: null,
    status: 'pending',
    color: 'budge',
    actionable: true,
    postpone: 'tomorrow',
    recovery: [],
    ...over,
  };
}

test('a pending point offers Done, Not today and the move that can happen', () => {
  assert.deepEqual(
    fanOptions(pb()).map((o) => o.label),
    ['Done ✓', 'Not today', 'Tomorrow'],
  );
  assert.deepEqual(
    fanOptions(pb({ postpone: 'this-week' })).map((o) => o.label),
    ['Done ✓', 'Not today', 'Later this week'],
  );
  assert.deepEqual(
    fanOptions(pb({ postpone: null })).map((o) => o.id),
    ['done', 'missed'],
  );
});

test('a missed point offers its recovery; done or past days offer nothing', () => {
  const recovery = [
    { id: 'tomorrow', label: '', outcome: '' },
    { id: 'this-week', label: '', outcome: '' },
    { id: 'skip', label: '', outcome: '' },
  ];
  assert.deepEqual(
    fanOptions(pb({ status: 'missed', recovery })).map((o) => [o.id, o.label]),
    [
      ['recover:tomorrow', 'Tomorrow'],
      ['recover:this-week', 'Later this week'],
      ['recover:skip', 'Let it go'],
    ],
  );
  assert.deepEqual(fanOptions(pb({ status: 'done' })), []);
  assert.deepEqual(fanOptions(pb({ status: 'missed', recovery: [] })), []);
  assert.deepEqual(fanOptions(pb({ actionable: false })), []);
});

const screen = { w: 375, h: 812 };
const sizes = [
  { w: 75, h: 38 },
  { w: 98, h: 38 },
  { w: 90, h: 38 },
];

test('choices sit at 2, 3 and 4 o\'clock from the finger', () => {
  const { items, flipped } = placeFan(120, 300, sizes, screen);
  assert.equal(flipped, false);
  const deg = items.map((it) => Math.round((Math.atan2(it.y - 300, it.x - 120) * 180) / Math.PI));
  assert.deepEqual(deg, [-30, 0, 30]);
  assert.equal(Math.round(Math.hypot(items[1].x - 120, items[1].y - 300)), FAN_RADIUS);
});

test('near the right edge they flip to 10, 9 and 8 o\'clock', () => {
  const { items, flipped } = placeFan(330, 300, sizes, screen);
  assert.equal(flipped, true);
  const deg = items.map((it) => Math.round((Math.atan2(it.y - 300, it.x - 330) * 180) / Math.PI));
  assert.deepEqual(deg, [-150, 180, 150]);
});

test('near the top the whole fan moves down instead of squashing', () => {
  const { items } = placeFan(120, 20, sizes, screen);
  assert.ok(items[0].y - 19 >= 12, 'top choice stays on screen');
  assert.equal(Math.round(items[1].y - items[0].y), Math.round(items[2].y - items[1].y));
});

test('a held finger picks the choice it moves toward; the middle cancels', () => {
  const start = { x: 120, y: 300 };
  const { items } = placeFan(start.x, start.y, sizes, screen);
  assert.equal(pickChoice(start, { x: 125, y: 302 }, items), -1, 'still in the middle');
  assert.equal(pickChoice(start, { x: 170, y: 270 }, items), 0, 'up and right: 2 o\'clock');
  assert.equal(pickChoice(start, { x: 180, y: 300 }, items), 1, 'right: 3 o\'clock');
  assert.equal(pickChoice(start, { x: 170, y: 330 }, items), 2, 'down and right: 4 o\'clock');
  assert.equal(pickChoice(start, { x: 60, y: 300 }, items), -1, 'away from all of them');
});

test('the fan shows the gesture for each choice that has one (Done: swipe right; Not today: swipe left)', () => {
  assert.deepEqual(
    fanOptions(pb()).map((o) => [o.id, o.hint ?? null]),
    [['done', 'swipe →'], ['missed', 'swipe ←'], ['postpone', null]],
  );
  // A missed point's choices have no gesture.
  const recovery = [{ id: 'tomorrow', label: 'x' }] as never;
  assert.ok(fanOptions(pb({ status: 'missed', recovery })).every((o) => !o.hint));
});
