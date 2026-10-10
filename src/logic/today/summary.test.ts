/**
 * The Today summary: computed facts plus a rule-written note on the shape of
 * the day. Plain Node.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { summarizeDay } from './summary';
import type { DayPlan, PlannerBlock } from './week';

function pb(start: number, minutes: number, status: PlannerBlock['status'] = 'pending'): PlannerBlock {
  return {
    id: `b${start}`,
    title: 'x',
    startMinute: start,
    endMinute: start + minutes,
    time: '',
    leaveBy: null,
    status,
    color: 'budge',
    actionable: true,
    postpone: null,
    recovery: [],
  };
}
function day(blocks: PlannerBlock[]): DayPlan {
  return { ymd: '2026-10-08', label: '', short: '', isToday: true, bullets: [], blocks, emptyLine: null };
}
const EARLY = 7 * 60;

test('an empty day keeps its real-answer line', () => {
  assert.deepEqual(summarizeDay(day([]), EARLY), {
    facts: null,
    note: "Nothing on today. That's a real answer, not an empty one.",
  });
});

test('facts count what is pending, with real times', () => {
  const s = summarizeDay(day([pb(540, 60), pb(780, 30), pb(840, 30)]), EARLY);
  assert.equal(s.facts, '3 things today · first at 9am · wraps up at 2:30pm');
});

test('once the day has started it says what is left and next', () => {
  const s = summarizeDay(day([pb(540, 60, 'done'), pb(780, 30), pb(840, 30)]), 600);
  assert.equal(s.facts, '2 things left today · next at 1pm · wraps up at 2:30pm');
  assert.equal(summarizeDay(day([pb(780, 45)]), EARLY).facts, '1 thing today · 1pm–1:45pm');
});

test('when nothing is pending it closes the day without scoring it', () => {
  assert.equal(summarizeDay(day([pb(540, 60, 'done')]), 700).note, 'All done for today.');
  assert.equal(
    summarizeDay(day([pb(540, 60, 'done'), pb(600, 30, 'missed')]), 700).note,
    'Nothing else on today.',
  );
  assert.equal(summarizeDay(day([pb(540, 60, 'done')]), 700).facts, null);
});

test('the note describes the shape of the day', () => {
  const note = (bs: PlannerBlock[]) => summarizeDay(day(bs), EARLY).note;
  assert.equal(note([pb(540, 60)]), 'One thing today, plenty of room around it.');
  assert.equal(note([pb(480, 60), pb(600, 60)]), 'Busy morning, open afternoon.');
  assert.equal(note([pb(780, 60), pb(900, 60)]), 'A quiet morning, then a busy afternoon.');
  assert.equal(note([pb(1080, 60), pb(1200, 60)]), 'Clear until the evening.');
  assert.equal(note([pb(480, 60), pb(1140, 60)]), 'Morning and evening, open in the middle.');
  assert.equal(note([pb(480, 60), pb(780, 60), pb(1140, 60)]), 'Spread across the day, with room in between.');
  assert.equal(note([pb(480, 240), pb(780, 180)]), 'A full day. One thing at a time.');
});
