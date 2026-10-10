/**
 * Budge — schedule expansion tests.
 *
 * A Schedule is a pattern ("Sun, Mon, Thu at 8pm"); a ScheduleBlock is one
 * occurrence of it. These pin how patterns become occurrences, and that the
 * user's own record — what they marked done or moved — always wins over what
 * the pattern would generate. Plain Node, no framework — `npm test`.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  weekdayOf,
  addDays,
  occursOn,
  expandSchedules,
  upsertBlock,
  setScheduleDays,
  durationBetween,
  newWeeklySchedule,
  scheduleLabel,
  agenda,
  withGoals,
  canSave,
} from './schedules';
import { buildBriefSchedule } from './brief';
import type { Goal, Schedule, ScheduleBlock, UserProfile } from '../types';

function schedule(over: Partial<Schedule> = {}): Schedule {
  return {
    id: 's1',
    goalId: 'g1',
    recur: 'weekly',
    days: [0, 1, 4], // Sun, Mon, Thu
    date: null,
    startMinute: 20 * 60,
    durationMinutes: 120,
    createdAt: '2026-10-01T00:00:00.000Z',
    ...over,
  };
}

function block(over: Partial<ScheduleBlock> = {}): ScheduleBlock {
  return {
    id: 'b1',
    goalId: 'g1',
    date: '2026-10-05',
    startMinute: 18 * 60,
    durationMinutes: 60,
    origin: 'user',
    status: 'pending',
    completedAt: null,
    ...over,
  };
}

// ---------------------------------------------------------------- dates

test('weekdayOf is local, not UTC', () => {
  assert.equal(weekdayOf('2026-10-04'), 0);
  assert.equal(weekdayOf('2026-10-10'), 6);
});

test('addDays crosses month and year', () => {
  assert.equal(addDays('2026-10-31', 1), '2026-11-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

// ---------------------------------------------------------------- occursOn

test('weekly schedule occurs only on its days', () => {
  const s = schedule();
  assert.equal(occursOn(s, '2026-10-04'), true);
  assert.equal(occursOn(s, '2026-10-05'), true);
  assert.equal(occursOn(s, '2026-10-08'), true);
  assert.equal(occursOn(s, '2026-10-06'), false);
});

test('once schedule occurs only on its date', () => {
  const s = schedule({ recur: 'once', days: [], date: '2026-10-06' });
  assert.equal(occursOn(s, '2026-10-06'), true);
  assert.equal(occursOn(s, '2026-10-13'), false);
});

// ---------------------------------------------------------------- expand

test('expandSchedules generates occurrences in range', () => {
  const out = expandSchedules([schedule()], [], '2026-10-04', 7);
  assert.deepEqual(
    out.map((b) => b.date),
    ['2026-10-04', '2026-10-05', '2026-10-08'],
  );
  assert.deepEqual(
    out.map((b) => b.id),
    ['s1@2026-10-04', 's1@2026-10-05', 's1@2026-10-08'],
  );
  assert.ok(out.every((b) => b.status === 'pending' && b.scheduleId === 's1'));
});

test('stored block wins over generated', () => {
  const stored = [
    block({ id: 's1@2026-10-05', scheduleId: 's1', date: '2026-10-05', status: 'done' }),
  ];
  const out = expandSchedules([schedule()], stored, '2026-10-04', 7);
  const onFifth = out.filter((b) => b.date === '2026-10-05');
  assert.equal(onFifth.length, 1);
  assert.equal(onFifth[0].status, 'done');
});

test('stored blocks without a schedule pass through', () => {
  const inRange = block({ id: 'legacy', date: '2026-10-06' });
  const outOfRange = block({ id: 'old', date: '2026-09-01' });
  const out = expandSchedules([], [inRange, outOfRange], '2026-10-04', 7);
  assert.deepEqual(out.map((b) => b.id), ['legacy']);
});

test('deleted schedule keeps its stored history', () => {
  const done = block({ id: 's1@2026-10-05', scheduleId: 's1', status: 'done' });
  const out = expandSchedules([], [done], '2026-10-04', 7);
  assert.deepEqual(out.map((b) => b.id), ['s1@2026-10-05']);
});

test('results sort by date then start', () => {
  const evening = schedule({ id: 'eve', days: [1], startMinute: 18 * 60 });
  const morning = schedule({ id: 'morn', days: [1], startMinute: 7 * 60 });
  const out = expandSchedules([evening, morning], [], '2026-10-05', 1);
  assert.deepEqual(out.map((b) => b.scheduleId), ['morn', 'eve']);
});

// ---------------------------------------------------------------- edits

test('upsertBlock replaces by id and keeps others', () => {
  const a = block({ id: 'a' });
  const b = block({ id: 'b' });
  const b2 = { ...b, status: 'done' as const };
  assert.deepEqual(upsertBlock([a, b], b2), [a, b2]);
  assert.equal(upsertBlock([a, b], block({ id: 'c' })).length, 3);
});

test('setScheduleDays dedupes, sorts, and deletes when empty', () => {
  const s = schedule();
  assert.deepEqual(setScheduleDays([s], 's1', [4, 1, 1])[0].days, [1, 4]);
  assert.deepEqual(setScheduleDays([s], 's1', []), []);
});

// ---------------------------------------------------------------- product rule

test('PRODUCT RULE: a week of settled occurrences produces no brief', () => {
  const goal: Goal = {
    id: 'g1',
    title: 'Gym',
    kind: 'habit',
    gravity: 'real',
    characterRecommended: 'budge',
    characterConfirmed: 'budge',
    state: 'active',
    recoverability: 'movable',
    dateHardness: 'rolling',
    cadencePerWeek: 7,
    sessionMinutes: 60,
    travelMinutes: null,
    travelSource: null,
    createdAt: '2026-09-01T00:00:00.000Z',
  };
  const profile: UserProfile = {
    workStartMinute: 9 * 60,
    workEndMinute: 17 * 60,
    sleepStartMinute: 23 * 60,
    wakeMinute: 7 * 60,
    briefMinute: 7 * 60 + 30,
    onboardedAt: '2026-09-01T00:00:00.000Z',
  };
  const everyDay = schedule({ days: [0, 1, 2, 3, 4, 5, 6] });
  let stored: ScheduleBlock[] = [];
  for (const b of expandSchedules([everyDay], [], '2026-10-04', 7)) {
    stored = upsertBlock(stored, { ...b, status: 'done', completedAt: '2026-10-04T12:00:00.000Z' });
  }
  const view = expandSchedules([everyDay], stored, '2026-10-04', 7);
  const now = new Date(2026, 9, 4, 6, 0);
  const briefs = buildBriefSchedule([goal], view, profile, now);
  // Only the first 7 days are settled; days 8–14 of the horizon aren't in the view.
  assert.deepEqual(briefs, []);
});

// ---------------------------------------------------------------- editor helpers

test('durationBetween wraps overnight', () => {
  assert.equal(durationBetween(22 * 60, 60), 180);
  assert.equal(durationBetween(9 * 60 + 30, 18 * 60), 510);
});

test('durationBetween is 0 when start equals end', () => {
  assert.equal(durationBetween(600, 600), 0);
});

test('newWeeklySchedule sorts and dedupes days', () => {
  const s = newWeeklySchedule('s9', 'g1', [4, 0, 1, 1], 20 * 60, 22 * 60, new Date(2026, 9, 3));
  assert.deepEqual(s.days, [0, 1, 4]);
  assert.equal(s.recur, 'weekly');
  assert.equal(s.date, null);
  assert.equal(s.durationMinutes, 120);
});

test('scheduleLabel names days and range', () => {
  assert.equal(scheduleLabel(schedule()), 'Sun, Mon, Thu · 8pm–10pm');
  assert.equal(
    scheduleLabel(schedule({ days: [1, 2, 3, 4, 5], startMinute: 9 * 60 + 30, durationMinutes: 510 })),
    'Weekdays · 9:30am–6pm',
  );
  assert.ok(scheduleLabel(schedule({ days: [0, 1, 2, 3, 4, 5, 6] })).startsWith('Every day · '));
});

test('agenda omits empty days', () => {
  const view = expandSchedules([schedule()], [], '2026-10-04', 7);
  const out = agenda(view, '2026-10-04', 7);
  assert.deepEqual(out.map((d) => d.date), ['2026-10-04', '2026-10-05', '2026-10-08']);
  assert.equal(out[0].blocks.length, 1);
});

test('withGoals drops blocks whose goal is gone', () => {
  // A moved session for a deleted goal must not leave an empty day header.
  const out = withGoals([block({ id: 'keep', goalId: 'g1' }), block({ id: 'orphan', goalId: 'gone' })], ['g1']);
  assert.deepEqual(out.map((b) => b.id), ['keep']);
});

test('canSave: a new goal needs a title and at least one valid time', () => {
  const ok = { days: [1], start: 600, end: 660 };
  assert.equal(canSave('Gym', [ok], false), true);
  assert.equal(canSave('   ', [ok], false), false);
  assert.equal(canSave('Gym', [], false), false);
  assert.equal(canSave('Gym', [{ days: [1], start: 600, end: 600 }], false), false);
});

test('canSave: an existing goal can be saved with no weekly times', () => {
  // Onboarding goals have no weekly schedule; renaming one must still work.
  assert.equal(canSave('Gym', [], true), true);
});
