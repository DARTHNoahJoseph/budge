import test from 'node:test';
import assert from 'node:assert/strict';
import { STARTER_LIMIT, starterCards } from './starters';

const base = { folders: 1, spaces: 0, timed: 0, templates: 0, calendarOn: false, toldBudge: false, hidden: false, done: [] as string[] };

test('a new Home offers the ways to start, each one an action', () => {
  assert.deepEqual(starterCards(base).map((c) => c.id), ['tell', 'orb', 'space', 'template', 'today', 'calendar']);
});

test('a card goes once its thing is done', () => {
  const ids = (o: Partial<typeof base>) => starterCards({ ...base, ...o }).map((c) => c.id);
  assert.ok(!ids({ spaces: 1 }).includes('space'));
  assert.ok(!ids({ toldBudge: true }).includes('tell'));
  assert.ok(!ids({ templates: 1 }).includes('template'));
  assert.ok(!ids({ calendarOn: true }).includes('calendar'));
  assert.ok(!ids({ timed: 1 }).includes('today') === false); // Today stays useful once something is timed
  assert.ok(!ids({ done: ['orb'] }).includes('orb'));
});

test('the section steps aside: hidden by the person, or once Home is full enough', () => {
  assert.deepEqual(starterCards({ ...base, hidden: true }), []);
  assert.deepEqual(starterCards({ ...base, folders: STARTER_LIMIT }), []);
});

test('each card names the quality it brings', () => {
  for (const c of starterCards(base)) assert.match(c.quality, /^Q\d+$/);
});
