/**
 * Schedule-derived updates. These are the first "sheets" in the Updates
 * folder: things the user's own schedule needs from them. Plain Node.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { updatesFromSchedule, sortUpdates, URGENCY_LABEL } from './fromSchedule';
import type { Update } from './types';
import type { Goal, ScheduleBlock } from '../types';
import { newGoal } from '../services/goals';
import { localDateKey } from '../services/time';

const now = new Date(2026, 9, 4, 17, 0); // Sunday 5pm
const today = localDateKey(0, now);
const tomorrow = localDateKey(1, now);

function goal(over: Partial<Goal> = {}): Goal {
  return { ...newGoal('Gym', 'g1', now), ...over };
}
function block(over: Partial<ScheduleBlock> = {}): ScheduleBlock {
  return {
    id: 'b1',
    goalId: 'g1',
    date: today,
    startMinute: 20 * 60,
    durationMinutes: 120,
    origin: 'user',
    status: 'pending',
    completedAt: null,
    ...over,
  };
}

test('urgency labels are the agreed calm wording', () => {
  assert.deepEqual(URGENCY_LABEL, {
    today: 'Needs you today',
    soon: 'When you have a minute',
    fyi: 'FYI',
  });
});

test('a missed block today with nothing moved yet asks what happens next', () => {
  const out = updatesFromSchedule([goal()], [block({ status: 'missed' })], now);
  assert.equal(out.length, 1);
  assert.equal(out[0].urgency, 'soon');
  assert.equal(out[0].id, 'sched:missed:b1');
  assert.equal(out[0].title, 'Pick what happens with Gym');
  assert.equal(out[0].source.kind, 'schedule');
});

test('a missed block that was already moved raises nothing', () => {
  const moved = block({ id: 'b2', status: 'pending', origin: 'proposed', date: tomorrow });
  const out = updatesFromSchedule(
    [goal()],
    [block({ status: 'missed', recoveryChoice: 'tomorrow' }), moved],
    now,
  );
  assert.equal(out.filter((u) => u.id.startsWith('sched:missed')).length, 0);
});

test('a leave-by time within two hours needs you today', () => {
  const g = goal({ travelMinutes: 25 }); // 8pm start → leave by 7:35, 2h35m away → not yet
  assert.equal(updatesFromSchedule([g], [block()], now).length, 0);
  const soon = new Date(2026, 9, 4, 18, 0); // leave-by 1h35m away
  const out = updatesFromSchedule([g], [block()], soon);
  assert.equal(out.length, 1);
  assert.equal(out[0].urgency, 'today');
  assert.equal(out[0].title, 'Leave by 7:35pm for Gym');
});

test('no travel time means no leave-by sheet', () => {
  const at = new Date(2026, 9, 4, 19, 0);
  assert.equal(updatesFromSchedule([goal({ travelMinutes: null })], [block()], at).length, 0);
});

test('a leave-by time already passed raises nothing', () => {
  const late = new Date(2026, 9, 4, 19, 50);
  assert.equal(updatesFromSchedule([goal({ travelMinutes: 25 })], [block()], late).length, 0);
});

test('an early start tomorrow is an FYI', () => {
  const early = block({ id: 'b9', date: tomorrow, startMinute: 6 * 60 + 30 });
  const out = updatesFromSchedule([goal()], [early], now);
  assert.equal(out.length, 1);
  assert.equal(out[0].urgency, 'fyi');
  assert.equal(out[0].title, 'Early start tomorrow');
  assert.match(out[0].description, /Gym at 6:30am/);
});

test('blocks for deleted goals raise nothing', () => {
  assert.equal(updatesFromSchedule([], [block({ status: 'missed' })], now).length, 0);
});

test('sortUpdates: today, then soon, then fyi; newest first within a level', () => {
  const u = (id: string, urgency: Update['urgency'], createdAt: string): Update => ({
    v: 1,
    id,
    urgency,
    createdAt,
    title: id,
    description: '',
    actions: [],
    status: 'open',
    source: { kind: 'schedule', name: 'Schedule' },
  });
  const out = sortUpdates([
    u('f', 'fyi', '2026-10-04T10:00:00Z'),
    u('s1', 'soon', '2026-10-04T09:00:00Z'),
    u('t', 'today', '2026-10-04T08:00:00Z'),
    u('s2', 'soon', '2026-10-04T11:00:00Z'),
  ]);
  assert.deepEqual(
    out.map((x) => x.id),
    ['t', 's2', 's1', 'f'],
  );
});

test('a miss with a recorded choice (even "skip") raises nothing', () => {
  const out = updatesFromSchedule(
    [goal()],
    [block({ status: 'missed', recoveryChoice: 'skip' })],
    now,
  );
  assert.equal(out.length, 0);
});

test('an earlier, unrelated move does not silence a new miss', () => {
  const leftover = block({ id: 'old', status: 'pending', origin: 'proposed', date: tomorrow });
  const out = updatesFromSchedule([goal()], [block({ status: 'missed' }), leftover], now);
  assert.equal(out.filter((u) => u.id === 'sched:missed:b1').length, 1);
});
