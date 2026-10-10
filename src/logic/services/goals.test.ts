/**
 * Budge — goal helper tests. Plain Node — `npm test`.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { newGoal, removeGoal } from './goals';
import type { Schedule } from '../types';

const now = new Date(2026, 9, 3, 12, 0);

test('newGoal trims and defaults to budge', () => {
  const g = newGoal('  Gym  ', 'g1', now);
  assert.equal(g.title, 'Gym');
  assert.equal(g.id, 'g1');
  assert.equal(g.characterRecommended, 'budge');
  assert.equal(g.characterConfirmed, 'budge');
  assert.equal(g.state, 'active');
  assert.equal(g.travelMinutes, null);
  assert.equal(g.createdAt, now.toISOString());
});

test('removeGoal drops the goal and its schedules only', () => {
  const a = newGoal('Gym', 'g1', now);
  const b = newGoal('Work', 'g2', now);
  const sched = (id: string, goalId: string): Schedule => ({
    id,
    goalId,
    recur: 'weekly',
    days: [1],
    date: null,
    startMinute: 600,
    durationMinutes: 60,
    createdAt: now.toISOString(),
  });
  const out = removeGoal([a, b], [sched('s1', 'g1'), sched('s2', 'g2'), sched('s3', 'g1')], 'g1');
  assert.deepEqual(out.goals.map((g) => g.id), ['g2']);
  assert.deepEqual(out.schedules.map((s) => s.id), ['s2']);
});
