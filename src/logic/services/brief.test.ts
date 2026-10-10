/**
 * Budge — brief engine tests.
 *
 * The brief is the product's main surface, and it's a notification: if the copy
 * is wrong, nobody sees a screen where they'd notice. These run in plain Node
 * with no test framework — `npm test`.
 *
 * What's actually being protected here isn't just arithmetic. Several of these
 * assertions encode product rules from the Character Bible, and a change that
 * breaks them is a change to what Budge *is*, not a regression in a helper.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  composeMorningBrief,
  leaveByMinute,
  buildBriefSchedule,
  recoveryOptions,
  applyRecovery,
  nextOpenDate,
  postponeChoice,
} from './brief';
import { formatMinute, minutesBetween, localDateKey, localDateAt } from './time';
import type { Goal, ScheduleBlock, UserProfile } from '../types';

const profile: UserProfile = {
  workStartMinute: 9 * 60,
  workEndMinute: 17 * 60,
  sleepStartMinute: 23 * 60,
  wakeMinute: 7 * 60,
  briefMinute: 7 * 60 + 30,
  onboardedAt: '2026-09-01T00:00:00.000Z',
};

function goal(over: Partial<Goal> = {}): Goal {
  return {
    id: 'g1',
    title: 'Gym',
    kind: 'habit',
    gravity: 'real',
    characterRecommended: 'budge',
    characterConfirmed: 'budge',
    state: 'active',
    recoverability: 'movable',
    dateHardness: 'rolling',
    cadencePerWeek: 1,
    sessionMinutes: 60,
    travelMinutes: 25,
    travelSource: 'user-stated',
    createdAt: '2026-09-01T00:00:00.000Z',
    ...over,
  };
}

function block(over: Partial<ScheduleBlock> = {}): ScheduleBlock {
  return {
    id: 'b1',
    goalId: 'g1',
    date: '2026-09-09',
    startMinute: 18 * 60,
    durationMinutes: 60,
    origin: 'user',
    status: 'pending',
    completedAt: null,
    ...over,
  };
}

// ---------------------------------------------------------------- time

test('formatMinute renders on-the-hour and off-the-hour times', () => {
  assert.equal(formatMinute(0), '12am');
  assert.equal(formatMinute(12 * 60), '12pm');
  assert.equal(formatMinute(18 * 60), '6pm');
  assert.equal(formatMinute(17 * 60 + 35), '5:35pm');
  assert.equal(formatMinute(9 * 60 + 5), '9:05am');
});

test('minutesBetween wraps past midnight', () => {
  assert.equal(minutesBetween(19 * 60, 23 * 60), 240);
  assert.equal(minutesBetween(23 * 60, 1 * 60), 120);
});

test('localDateKey uses local time, not UTC', () => {
  // A late-evening local time must not roll to tomorrow's date, which is
  // exactly what toISOString() would do for anyone west of Greenwich.
  const lateEvening = new Date(2026, 8, 9, 22, 30, 0);
  assert.equal(localDateKey(0, lateEvening), '2026-09-09');
  assert.equal(localDateKey(1, lateEvening), '2026-09-10');
});

test('localDateAt lands on the right day and minute', () => {
  const from = new Date(2026, 8, 9, 22, 30, 0);
  const d = localDateAt(2, 7 * 60 + 30, from);
  assert.equal(d.getDate(), 11);
  assert.equal(d.getHours(), 7);
  assert.equal(d.getMinutes(), 30);
});

// ------------------------------------------------------------- leave-by

test('leaveByMinute subtracts travel time', () => {
  assert.equal(leaveByMinute(block({ startMinute: 18 * 60 }), goal()), 17 * 60 + 35);
});

test('leaveByMinute wraps to the previous evening for an early block', () => {
  // A 12:10am session with 25 minutes of travel means leaving at 11:45pm.
  assert.equal(leaveByMinute(block({ startMinute: 10 }), goal()), 23 * 60 + 45);
});

test('leaveByMinute is null when the goal involves no travel', () => {
  assert.equal(leaveByMinute(block(), goal({ travelMinutes: null })), null);
});

// ---------------------------------------------------------------- brief

test('a single block reads with its leave-by time and the rest that follows', () => {
  const out = composeMorningBrief(
    { date: '2026-09-09', blocks: [{ block: block(), goal: goal() }] },
    profile,
  );
  assert.equal(out?.title, 'Today');
  assert.equal(out?.body, 'Gym at 6pm — leave by 5:35pm. Done by 7pm, which leaves about 4 hours before bed.');
});

test('multiple blocks are ordered by time regardless of input order', () => {
  const out = composeMorningBrief(
    {
      date: '2026-09-09',
      blocks: [
        { block: block({ id: 'b2', startMinute: 19 * 60 + 30, durationMinutes: 45 }), goal: goal({ title: 'Cook something new', travelMinutes: null }) },
        { block: block({ startMinute: 17 * 60 }), goal: goal() },
      ],
    },
    profile,
  );
  assert.equal(out?.title, 'Today — 2 things');
  assert.ok(out!.body.indexOf('Gym') < out!.body.indexOf('Cook'), 'earlier block should come first');
});

test('PRODUCT RULE — an empty day produces no brief at all', () => {
  // "No wasted touches": the last thing we want to do is touch someone when we
  // don't need to. A day with nothing on it gets silence, not a notification
  // announcing that nothing is on.
  assert.equal(composeMorningBrief({ date: '2026-09-09', blocks: [] }, profile), null);
});

test('PRODUCT RULE — a day whose blocks are all settled produces no brief', () => {
  const out = composeMorningBrief(
    { date: '2026-09-09', blocks: [{ block: block({ status: 'done' }), goal: goal() }] },
    profile,
  );
  assert.equal(out, null);
});

test('the rest-before-bed line is suppressed when it would be nonsense', () => {
  // A 10:30pm session ends at 11:30pm, past bedtime. Claiming "12 hours before
  // bed" by wrapping around the clock would be worse than saying nothing.
  const out = composeMorningBrief(
    { date: '2026-09-09', blocks: [{ block: block({ startMinute: 22 * 60 + 30 }), goal: goal() }] },
    profile,
  );
  assert.ok(!out!.body.includes('before bed'), `unexpected rest line: ${out!.body}`);
});

test('PRODUCT RULE — no brief copy implies doubt in the user', () => {
  // "We are not saying they're not great." Encouragement that implies doubt is
  // off-model; real computed numbers do the reassuring instead.
  const out = composeMorningBrief(
    { date: '2026-09-09', blocks: [{ block: block(), goal: goal() }] },
    profile,
  );
  const offModel = ['you can do it', 'don\'t give up', 'you got this', 'try to', 'at least'];
  for (const phrase of offModel) {
    assert.ok(!out!.body.toLowerCase().includes(phrase), `off-model phrase in brief: "${phrase}"`);
  }
});

// ------------------------------------------------------------- scheduling

test('the horizon only schedules days that have pending work', () => {
  const now = new Date(2026, 8, 9, 8, 0, 0);
  const today = localDateKey(0, now);
  const inThree = localDateKey(3, now);

  const briefs = buildBriefSchedule(
    [goal()],
    [block({ date: today }), block({ id: 'b2', date: inThree })],
    profile,
    now,
  );

  assert.equal(briefs.length, 2, 'exactly the two days with work');
  assert.ok(briefs.every((b) => b.kind === 'morning-brief'));
});

test('blocks belonging to a deleted goal are skipped rather than crashing', () => {
  const now = new Date(2026, 8, 9, 8, 0, 0);
  const briefs = buildBriefSchedule(
    [],
    [block({ date: localDateKey(0, now) })],
    profile,
    now,
  );
  assert.equal(briefs.length, 0);
});

test('briefs are scheduled at the profile brief time', () => {
  const now = new Date(2026, 8, 9, 8, 0, 0);
  const briefs = buildBriefSchedule([goal()], [block({ date: localDateKey(1, now) })], profile, now);
  assert.equal(briefs.length, 1);
  assert.equal(briefs[0].fireAt.getHours(), 7);
  assert.equal(briefs[0].fireAt.getMinutes(), 30);
});

// ------------------------------------------------------- missed-day recovery

test('a perishable goal is told the truth instead of offered a makeup', () => {
  const options = recoveryOptions(block(), goal({ recoverability: 'perishable' }));
  assert.equal(options.length, 1);
  assert.equal(options[0].id, 'acknowledge');
});

test('PRODUCT RULE — every recovery option carries its consequence', () => {
  // Options without outcomes are bare asks, and a bare ask is the thing this
  // product exists not to be. The user picks with the consequence in view.
  for (const g of [goal(), goal({ recoverability: 'perishable' })]) {
    for (const option of recoveryOptions(block(), g)) {
      assert.ok(option.outcome.length > 0, `${option.id} has no stated outcome`);
    }
  }
});

test('PRODUCT RULE — no recovery copy scores the user', () => {
  // No streaks, no counts of what was missed, no failure language.
  const forbidden = [/streak/i, /you failed/i, /missed \d/i, /behind/i, /back on track/i];
  const copy = [...recoveryOptions(block(), goal()), ...recoveryOptions(block(), goal({ recoverability: 'perishable' }))]
    .flatMap((o) => [o.label, o.outcome])
    .join(' ');
  for (const pattern of forbidden) {
    assert.ok(!pattern.test(copy), `recovery copy matched ${pattern}`);
  }
});

test('moving to tomorrow adds a block and leaves the missed one alone', () => {
  const now = new Date(2026, 8, 9, 20, 0, 0);
  const missed = block({ status: 'missed', date: localDateKey(0, now) });
  const next = applyRecovery('tomorrow', missed, [missed], () => 'b2', now);

  assert.equal(next.length, 2);
  assert.equal(next[0].status, 'missed'); // history stays honest
  assert.equal(next[1].date, localDateKey(1, now));
  assert.equal(next[1].status, 'pending');
  assert.equal(next[1].origin, 'proposed');
  assert.notEqual(next[1].id, missed.id);
});

test('this-week skips a day that already has the same goal on it', () => {
  const now = new Date(2026, 8, 9, 20, 0, 0);
  const missed = block({ status: 'missed', date: localDateKey(0, now) });
  const alreadyTomorrow = block({ id: 'b9', date: localDateKey(1, now) });
  const target = nextOpenDate(missed, [missed, alreadyTomorrow], now);
  assert.equal(target, localDateKey(2, now));
});

test('skipping changes nothing', () => {
  const missed = block({ status: 'missed' });
  const next = applyRecovery('skip', missed, [missed], () => 'b2');
  assert.equal(next.length, 1);
});

test('recovery copy of a scheduled block is a one-off', () => {
  // Moved onto a day the same weekly schedule also occurs, it must not
  // shadow that day's regular session — so it carries no scheduleId.
  const now = new Date(2026, 8, 9, 20, 0, 0);
  const missed = block({ status: 'missed', date: localDateKey(0, now), scheduleId: 's1' });
  const next = applyRecovery('tomorrow', missed, [missed], () => 'b2', now);
  assert.equal(next[1].scheduleId, undefined);
});

test('this-week recovery avoids days in the occupied view', () => {
  // Generated occurrences aren't stored, so double-booking is checked
  // against the expanded view, not the stored list.
  const now = new Date(2026, 8, 9, 20, 0, 0);
  const missed = block({ status: 'missed', date: localDateKey(0, now) });
  const occupied = [
    block({ id: 'v1', date: localDateKey(1, now) }),
    block({ id: 'v2', date: localDateKey(2, now) }),
  ];
  const next = applyRecovery('this-week', missed, [], () => 'b2', now, occupied);
  assert.equal(next[next.length - 1].date, localDateKey(3, now));
});

test('no "move to tomorrow" when tomorrow already has this goal', () => {
  // "Same time tomorrow. Nothing else shifts." would be false: it would stack
  // a duplicate on top of tomorrow's own session.
  const now = new Date(2026, 9, 4, 21, 0, 0); // Sunday evening
  const missed = block({ status: 'missed', date: localDateKey(0, now), scheduleId: 's1' });
  const view = [missed, block({ id: 's1@mon', scheduleId: 's1', date: localDateKey(1, now) })];
  const ids = recoveryOptions(missed, goal(), view, now).map((o) => o.id);
  assert.ok(!ids.includes('tomorrow'));
  assert.ok(ids.includes('this-week'));
});

test('"move to tomorrow" is offered when tomorrow is free', () => {
  const now = new Date(2026, 9, 4, 21, 0, 0);
  const missed = block({ status: 'missed', date: localDateKey(0, now) });
  const ids = recoveryOptions(missed, goal(), [missed], now).map((o) => o.id);
  assert.ok(ids.includes('tomorrow'));
});

test('postponeChoice prefers tomorrow, then later this week', () => {
  const opt = (id: string) => ({ id, label: id, outcome: id });
  assert.equal(postponeChoice([opt('tomorrow'), opt('this-week'), opt('skip')]), 'tomorrow');
  assert.equal(postponeChoice([opt('this-week'), opt('skip')]), 'this-week');
  assert.equal(postponeChoice([opt('acknowledge')]), null);
});
