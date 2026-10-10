/**
 * The week payload behind the day planner: seven days, each with its bullet
 * points (in each item's urgency color) and its timed blocks. Plain Node.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildWeekPayload } from './week';
import type { Goal, ScheduleBlock, UserProfile } from '../types';
import type { Update } from '../updates/types';
import { newGoal } from '../services/goals';
import { localDateKey } from '../services/time';

const now = new Date(2026, 9, 5, 17, 0); // Monday 5pm
const today = localDateKey(0, now);
const yesterday = localDateKey(-1, now);
const tomorrow = localDateKey(1, now);
const profile: UserProfile = {
  workStartMinute: 540,
  workEndMinute: 1020,
  sleepStartMinute: 1380,
  wakeMinute: 420,
  briefMinute: 450,
  onboardedAt: '2026-09-01T00:00:00.000Z',
};
const gym: Goal = { ...newGoal('Gym', 'idealog:gym', now), travelMinutes: 25 };
const work: Goal = newGoal('Work', 'idealog:work', now);
function block(over: Partial<ScheduleBlock> = {}): ScheduleBlock {
  return {
    id: 'b1',
    goalId: 'idealog:gym',
    date: today,
    startMinute: 1200,
    durationMinutes: 120,
    origin: 'user',
    status: 'pending',
    completedAt: null,
    ...over,
  };
}
const base = {
  goals: [gym, work],
  profile,
  now,
  weekStart: '2026-10-04',
  updates: [],
  dismissed: [],
  colors: { 'idealog:gym': 'nudge', 'idealog:work': 'hudge' } as Record<string, string>,
};

test('seven days from the week start, today marked', () => {
  const p = buildWeekPayload({ ...base, view: [] });
  assert.equal(p.days.length, 7);
  assert.equal(p.days[0].ymd, '2026-10-04');
  assert.equal(p.days[6].ymd, '2026-10-10');
  assert.equal(p.today, today);
  assert.deepEqual(
    p.days.map((d) => d.isToday),
    [false, true, false, false, false, false, false],
  );
  assert.equal(p.days[1].label, 'Monday, October 5');
  assert.equal(p.days[1].short, 'Mon 5');
});

test('an empty day has the empty line and no bullets or blocks', () => {
  const d = buildWeekPayload({ ...base, view: [] }).days[1];
  assert.match(d.emptyLine ?? '', /Nothing on/);
  assert.deepEqual(d.bullets, []);
  assert.deepEqual(d.blocks, []);
});

test("bullets read as plain points, colored by the item's urgency", () => {
  const view = [
    block({
      id: 'w',
      goalId: 'idealog:work',
      startMinute: 570,
      durationMinutes: 510,
      status: 'done',
    }),
    block(),
  ];
  const d = buildWeekPayload({ ...base, view }).days[1];
  assert.deepEqual(d.bullets.slice(0, 2), [
    { text: 'Work, 9:30am–6pm. Done.', color: 'hudge', blockId: 'w' },
    { text: 'Gym at 8pm. Leave by 7:35pm.', color: 'nudge', blockId: 'b1' },
  ]);
  // A closing line with the real number, in neutral ink.
  assert.deepEqual(d.bullets[2], { text: 'Done by 10pm, about 1 hour before bed.', color: 'ink' });
  assert.equal(d.emptyLine, null);
});

test('blocks carry timing for the planner, color, and today-only actions', () => {
  const view = [block(), block({ id: 'y', date: yesterday }), block({ id: 't', date: tomorrow })];
  const p = buildWeekPayload({ ...base, view });
  const todayBlock = p.days[1].blocks[0];
  assert.deepEqual(
    {
      id: todayBlock.id,
      title: todayBlock.title,
      start: todayBlock.startMinute,
      end: todayBlock.endMinute,
      time: todayBlock.time,
      leaveBy: todayBlock.leaveBy,
      color: todayBlock.color,
      actionable: todayBlock.actionable,
    },
    {
      id: 'b1',
      title: 'Gym',
      start: 1200,
      end: 1320,
      time: '8pm–10pm',
      leaveBy: '7:35pm',
      color: 'nudge',
      actionable: true,
    },
  );
  assert.equal(p.days[0].blocks[0].actionable, false);
  assert.equal(p.days[2].blocks[0].actionable, false);
});

test('an undecided miss today carries recovery options and says so in its bullet', () => {
  const d = buildWeekPayload({ ...base, view: [block({ status: 'missed' })] }).days[1];
  assert.deepEqual(
    d.blocks[0].recovery.map((o) => o.id),
    ['tomorrow', 'this-week', 'skip'],
  );
  assert.equal(d.bullets[0].text, 'Gym at 8pm. Not today — pick what happens next.');
});

test('a decided miss reads as moved on, with no options', () => {
  const d = buildWeekPayload({
    ...base,
    view: [block({ status: 'missed', recoveryChoice: 'skip' })],
  }).days[1];
  assert.deepEqual(d.blocks[0].recovery, []);
  assert.equal(d.bullets[0].text, 'Gym at 8pm. Moved on.');
});

test('goals without a board color fall back to Budge teal; deleted goals are skipped', () => {
  const native = newGoal('Run', 'n1', now);
  const view = [block({ id: 'r', goalId: 'n1' }), block({ id: 'gone', goalId: 'missing' })];
  const d = buildWeekPayload({ ...base, goals: [native], view }).days[1];
  assert.deepEqual(
    d.blocks.map((b) => [b.id, b.color]),
    [['r', 'budge']],
  );
});

test('blocks are ordered by start time', () => {
  const view = [
    block({ id: 'late', startMinute: 1200 }),
    block({ id: 'early', goalId: 'idealog:work', startMinute: 540 }),
  ];
  assert.deepEqual(
    buildWeekPayload({ ...base, view }).days[1].blocks.map((b) => b.id),
    ['early', 'late'],
  );
});

test('"move to tomorrow" is not offered when tomorrow already has this goal', () => {
  const d = buildWeekPayload({
    ...base,
    view: [block({ status: 'missed' }), block({ id: 't', date: tomorrow })],
  }).days[1];
  assert.ok(!d.blocks[0].recovery.some((o) => o.id === 'tomorrow'));
});

function update(id: string): Update {
  return {
    v: 1,
    id,
    urgency: 'soon',
    createdAt: now.toISOString(),
    title: id,
    description: '',
    actions: [],
    status: 'open',
    source: { kind: 'schedule', name: 'Your schedule' },
  };
}

test('updates are capped at five sheets, with the total and the full list', () => {
  const p = buildWeekPayload({
    ...base,
    view: [],
    updates: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(update),
  });
  assert.equal(p.updates.length, 5);
  assert.equal(p.updateCount, 7);
  assert.equal(p.allUpdates.length, 7);
  assert.equal(p.updates[0].urgencyLabel, 'When you have a minute');
});

test('dismissed updates are left out', () => {
  const p = buildWeekPayload({
    ...base,
    view: [],
    updates: [update('a'), update('b')],
    dismissed: ['a'],
  });
  assert.deepEqual(
    p.allUpdates.map((u) => u.id),
    ['b'],
  );
});

test('the "Done by" line shows for today while it is still ahead and for future days, never the past', () => {
  // today (Mon 5pm): gym ends 10pm → shown
  const view = [
    block(),
    block({ id: 'past', date: yesterday, startMinute: 900, durationMinutes: 60 }),
    block({ id: 'next', date: tomorrow, startMinute: 900, durationMinutes: 60 }),
  ];
  const p = buildWeekPayload({ ...base, view });
  const hasDoneBy = (i: number) => p.days[i].bullets.some((b) => b.color === 'ink');
  assert.equal(hasDoneBy(1), true);
  assert.equal(hasDoneBy(0), false);
  assert.equal(hasDoneBy(2), true);
  // today, but the last pending block already ended
  const late = buildWeekPayload({ ...base, now: new Date(2026, 9, 5, 22, 30), view: [block()] });
  assert.equal(
    late.days[1].bullets.some((b) => b.color === 'ink'),
    false,
  );
});

test("bullets for today's blocks carry their block id; the closing line does not", () => {
  const d = buildWeekPayload({ ...base, view: [block()] }).days[1];
  assert.equal(d.bullets[0].blockId, 'b1');
  assert.equal(d.bullets[1].blockId, undefined);
});

test('pending blocks today say where "postpone" would go — or that it can\'t', () => {
  const free = buildWeekPayload({ ...base, view: [block()] }).days[1].blocks[0];
  assert.equal(free.postpone, 'tomorrow');
  const taken = buildWeekPayload({
    ...base,
    view: [block(), block({ id: 't', date: tomorrow })],
  }).days[1].blocks[0];
  assert.equal(taken.postpone, 'this-week');
  const perishable = buildWeekPayload({
    ...base,
    goals: [{ ...gym, recoverability: 'perishable' }, work],
    view: [block()],
  }).days[1].blocks[0];
  assert.equal(perishable.postpone, null);
  const other = buildWeekPayload({ ...base, view: [block({ date: tomorrow })] }).days[2].blocks[0];
  assert.equal(other.postpone, null); // only today's blocks can be postponed from the board
});
