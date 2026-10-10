/**
 * Budge — goal helpers. Pure, so they're tested in Node like the rest of
 * src/services.
 */

import type { Goal, Schedule } from '../types';

/** A goal created from the + button. v1 has one character, so every goal is
 *  Budge's; the other fields take the same defaults onboarding would. */
export function newGoal(title: string, id: string, now: Date): Goal {
  return {
    id,
    title: title.trim(),
    kind: 'habit',
    gravity: 'moderate',
    characterRecommended: 'budge',
    characterConfirmed: 'budge',
    state: 'active',
    recoverability: 'movable',
    dateHardness: 'rolling',
    cadencePerWeek: 1,
    sessionMinutes: 60,
    travelMinutes: null,
    travelSource: null,
    createdAt: now.toISOString(),
  };
}

/** Remove a goal and its schedules. Stored blocks are deliberately untouched:
 *  sessions that happened stay in the history. */
export function removeGoal(
  goals: Goal[],
  schedules: Schedule[],
  goalId: string,
): { goals: Goal[]; schedules: Schedule[] } {
  return {
    goals: goals.filter((g) => g.id !== goalId),
    schedules: schedules.filter((s) => s.goalId !== goalId),
  };
}
