/**
 * The Today payload the board renders, and the actions it may send back.
 * Everything the page shows is computed here. Plain Node.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { parseBoardAction, canDismiss } from './payload';
import type { Update } from '../updates/types';
import type { Goal, ScheduleBlock, UserProfile } from '../types';
import { newGoal } from '../services/goals';
import { localDateKey } from '../services/time';

const now = new Date(2026, 9, 4, 17, 0);
const today = localDateKey(0, now);
const tomorrow = localDateKey(1, now);
const profile: UserProfile = {
  workStartMinute: 540,
  workEndMinute: 1020,
  sleepStartMinute: 1380,
  wakeMinute: 420,
  briefMinute: 450,
  onboardedAt: '2026-09-01T00:00:00.000Z',
};
const gym: Goal = { ...newGoal('Gym', 'g1', now), travelMinutes: 25 };
function block(over: Partial<ScheduleBlock> = {}): ScheduleBlock {
  return {
    id: 'b1',
    goalId: 'g1',
    date: today,
    startMinute: 1200,
    durationMinutes: 120,
    origin: 'user',
    status: 'pending',
    completedAt: null,
    ...over,
  };
}
function update(id: string, urgency: Update['urgency']): Update {
  return {
    v: 1,
    id,
    urgency,
    createdAt: now.toISOString(),
    title: id,
    description: '',
    actions: [],
    status: 'open',
    source: { kind: 'schedule', name: 'Your schedule' },
  };
}
const base = { goals: [gym], profile, now, updates: [] as Update[], dismissed: [] as string[] };

test('parseBoardAction accepts only well-formed actions', () => {
  assert.deepEqual(
    parseBoardAction(JSON.stringify({ type: 'budge:mark', blockId: 'b1', event: 'done' })),
    {
      type: 'budge:mark',
      blockId: 'b1',
      event: 'done',
    },
  );
  assert.deepEqual(
    parseBoardAction(JSON.stringify({ type: 'budge:recover', blockId: 'b1', optionId: 'skip' })),
    {
      type: 'budge:recover',
      blockId: 'b1',
      optionId: 'skip',
    },
  );
  assert.deepEqual(parseBoardAction(JSON.stringify({ type: 'budge:dismiss', updateId: 'u1' })), {
    type: 'budge:dismiss',
    updateId: 'u1',
  });
  assert.equal(
    parseBoardAction(JSON.stringify({ type: 'budge:mark', blockId: 'b1', event: 'deleted' })),
    null,
  );
  assert.equal(
    parseBoardAction(JSON.stringify({ type: 'budge:mark', blockId: 5, event: 'done' })),
    null,
  );
  assert.equal(parseBoardAction(JSON.stringify({ type: 'idealog:save', store: {} })), null);
  assert.equal(parseBoardAction('nope'), null);
});

test('canDismiss only allows open updates that offer a dismiss action', () => {
  const withDismiss = { ...update('a', 'fyi'), actions: [{ id: 'dismiss', label: 'Got it' }] };
  const without = update('b', 'today');
  assert.equal(canDismiss([withDismiss, without], 'a'), true);
  assert.equal(canDismiss([withDismiss, without], 'b'), false);
  assert.equal(canDismiss([withDismiss, without], 'nope'), false);
});

test('parseBoardAction accepts haptic ticks and week requests', () => {
  assert.deepEqual(parseBoardAction(JSON.stringify({ type: 'budge:haptic' })), {
    type: 'budge:haptic',
  });
  assert.deepEqual(parseBoardAction(JSON.stringify({ type: 'budge:week', start: '2026-10-04' })), {
    type: 'budge:week',
    start: '2026-10-04',
  });
  assert.equal(parseBoardAction(JSON.stringify({ type: 'budge:week', start: '10/04/2026' })), null);
  assert.equal(parseBoardAction(JSON.stringify({ type: 'budge:week' })), null);
});

test('parseBoardAction accepts postpone', () => {
  assert.deepEqual(parseBoardAction(JSON.stringify({ type: 'budge:postpone', blockId: 'b1' })), {
    type: 'budge:postpone',
    blockId: 'b1',
  });
  assert.equal(parseBoardAction(JSON.stringify({ type: 'budge:postpone' })), null);
});
