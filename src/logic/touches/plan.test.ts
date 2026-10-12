import test from 'node:test';
import assert from 'node:assert/strict';
import { toEngine, DEFAULT_PROFILE } from '../today/adapter';
import { DEFAULT_TOUCH_PREFS, MAX_TOUCHES, delivery, parseTouchPrefs, planTouches } from './plan';

const folder = (id: string, title = id) => ({
  id, title, color: null, symbol: null, gravity: null, pinned: false, pinOrder: null, createdAt: 1, touchedAt: 1, completedAt: null,
});
const sched = (id: string, folderId: string, over: Record<string, unknown> = {}) => ({
  id, folderId, recur: 'once' as const, days: [], date: '2026-10-11', startMinute: 17 * 60, durationMinutes: 60,
  travelMinutes: null, travelSource: null, ...over,
});
const NOW = new Date(2026, 9, 10, 9, 30); // Sat 10 Oct 09:30

function plan(folders: Record<string, ReturnType<typeof folder>>, schedules: Record<string, ReturnType<typeof sched>>, occurrences = {}, prefs = DEFAULT_TOUCH_PREFS, now = NOW) {
  return planTouches({ engine: toEngine({ folders, schedules, occurrences }, now), profile: DEFAULT_PROFILE, prefs, now });
}

test('a day with nothing on gets no brief', () => {
  assert.deepEqual(plan({}, {}), []);
});

test('a brief at the profile\'s brief time with Budge\'s own wording', () => {
  const t = plan({ gym: folder('gym', 'Gym') }, { s: sched('s', 'gym') });
  const brief = t.find((x) => x.kind === 'morning-brief')!;
  assert.equal(brief.id, 'brief:2026-10-11');
  assert.equal(brief.fireAt.getTime(), new Date(2026, 9, 11, 7, 30).getTime());
  assert.equal(brief.title, 'Today');
  assert.match(brief.body, /^Gym at 5pm\./);
});

test('departure 30 min before leave-by', () => {
  const t = plan({ gym: folder('gym', 'Gym') }, { s: sched('s', 'gym', { travelMinutes: 40, travelSource: 'user-stated' }) });
  const d = t.find((x) => x.kind === 'pre-departure')!;
  assert.equal(d.fireAt.getTime(), new Date(2026, 9, 11, 15, 50).getTime());
  assert.equal(d.title, 'Leave by 4:20pm for Gym');
  assert.equal(d.body, "It's 40 min to get there — Gym starts at 5pm.");
});

test('checked-in points get no touch', () => {
  const occ = { 's@2026-10-11': { id: 's@2026-10-11', goalId: 'gym', scheduleId: 's', date: '2026-10-11', startMinute: 1020, durationMinutes: 60, origin: 'user' as const, status: 'done' as const, completedAt: 'x' } };
  const t = plan({ gym: folder('gym', 'Gym') }, { s: sched('s', 'gym', { travelMinutes: 40, travelSource: 'user-stated' }) }, occ);
  assert.deepEqual(t, []);
});

test('nothing fires at night', () => {
  // 6:30am start, 60 min away: leave at 5:30, heads-up at 5:00 — before 7am wake.
  const t = plan({ swim: folder('swim', 'Swim') }, { s: sched('s', 'swim', { startMinute: 390, travelMinutes: 60, travelSource: 'user-stated' }) });
  assert.equal(t.some((x) => x.kind === 'pre-departure'), false);
  assert.ok(t.every((x) => { const m = x.fireAt.getHours() * 60 + x.fireAt.getMinutes(); return m >= DEFAULT_PROFILE.wakeMinute && m < DEFAULT_PROFILE.sleepStartMinute; }));
});

test('nothing in the past', () => {
  // Today 9am, brief time (7:30) already gone.
  const t = plan({ a: folder('a', 'A') }, { s: sched('s', 'a', { date: '2026-10-10', startMinute: 600 }) });
  assert.equal(t.some((x) => x.id === 'brief:2026-10-10'), false);
});

test('prefs turn each kind off', () => {
  const f = { gym: folder('gym', 'Gym') };
  const s = { s: sched('s', 'gym', { travelMinutes: 40, travelSource: 'user-stated' }) };
  assert.equal(plan(f, s, {}, { brief: false, departure: true, weekly: false }).some((x) => x.kind === 'morning-brief'), false);
  assert.equal(plan(f, s, {}, { brief: true, departure: false, weekly: false }).some((x) => x.kind === 'pre-departure'), false);
});

test(`never more than ${MAX_TOUCHES} touches, soonest first`, () => {
  const folders: Record<string, ReturnType<typeof folder>> = {};
  const schedules: Record<string, ReturnType<typeof sched>> = {};
  for (let i = 0; i < 8; i++) {
    folders[`f${i}`] = folder(`f${i}`);
    schedules[`s${i}`] = sched(`s${i}`, `f${i}`, { recur: 'weekly', days: [0, 1, 2, 3, 4, 5, 6], date: null, startMinute: 600 + i * 30, travelMinutes: 20, travelSource: 'user-stated' });
  }
  const t = plan(folders, schedules);
  assert.equal(t.length, MAX_TOUCHES);
  for (let i = 1; i < t.length; i++) assert.ok(t[i].fireAt >= t[i - 1].fireAt);
});

test('ids are stable across runs', () => {
  const f = { gym: folder('gym', 'Gym') };
  const s = { s: sched('s', 'gym', { travelMinutes: 40, travelSource: 'user-stated' }) };
  assert.deepEqual(plan(f, s).map((x) => x.id), plan(f, s).map((x) => x.id));
});

test('touch prefs parse field by field', () => {
  assert.deepEqual(parseTouchPrefs(undefined), DEFAULT_TOUCH_PREFS);
  assert.deepEqual(parseTouchPrefs('{"brief":false}'), { brief: false, departure: true, weekly: true });
  assert.deepEqual(parseTouchPrefs('nope'), DEFAULT_TOUCH_PREFS);
});

test('the brief never comes before you wake: a late riser gets it at wake time', () => {
  const late = { ...DEFAULT_PROFILE, wakeMinute: 8 * 60 }; // brief stays 7:30
  const t = planTouches({
    engine: toEngine({ folders: { gym: folder('gym', 'Gym') }, schedules: { s: sched('s', 'gym') }, occurrences: {} }, NOW),
    profile: late, prefs: DEFAULT_TOUCH_PREFS, now: NOW,
  });
  const brief = t.find((x) => x.kind === 'morning-brief')!;
  assert.equal(brief.fireAt.getHours() * 60 + brief.fireAt.getMinutes(), 8 * 60);
});

test('how each touch reaches you: a leave-by heads-up is time-sensitive (gets through Focus); the brief is ordinary; never a sound', () => {
  assert.deepEqual(delivery('pre-departure'), { interruptionLevel: 'timeSensitive', sound: false });
  assert.deepEqual(delivery('morning-brief'), { interruptionLevel: 'active', sound: false });
});

test('a Sunday-evening look at the week ahead — only when something is on, in plain numbers', () => {
  // Sat 10 Oct: the next Sunday is the 11th; its week is Mon 12 – Sun 18.
  const t = plan(
    { gym: folder('gym', 'Gym'), dent: folder('dent', 'Dentist') },
    {
      a: sched('a', 'gym', { recur: 'weekly', days: [1, 3], date: null, startMinute: 7 * 60 }),
      b: sched('b', 'dent', { date: '2026-10-14', startMinute: 15 * 60 }),
    },
  );
  const w = t.filter((x) => x.kind === 'weekly');
  assert.equal(w.length, 1);
  assert.equal(w[0].id, 'weekly:2026-10-11');
  assert.deepEqual([w[0].fireAt.getDate(), w[0].fireAt.getHours()], [11, 18]);
  assert.equal(w[0].title, 'Your week ahead');
  assert.equal(w[0].body, '3 things this week — Wednesday has the most (2). First up: Gym, Monday 7am.');
});

test('no weekly look when the week ahead is empty, or when it is turned off', () => {
  assert.equal(plan({ gym: folder('gym') }, { s: sched('s', 'gym') }).filter((x) => x.kind === 'weekly').length, 0);
  const prefs = { ...DEFAULT_TOUCH_PREFS, weekly: false };
  assert.equal(plan({ gym: folder('gym') }, { a: sched('a', 'gym', { recur: 'weekly', days: [1], date: null }) }, {}, prefs).filter((x) => x.kind === 'weekly').length, 0);
});

test('touch prefs: the weekly look is on unless turned off', () => {
  assert.equal(parseTouchPrefs(undefined).weekly, true);
  assert.equal(parseTouchPrefs('{"weekly":false}').weekly, false);
});

test('on a Sunday after 6pm, the weekly look is for next Sunday (never a skipped week)', () => {
  const sundayNight = new Date(2026, 9, 11, 19, 0); // Sun 11 Oct 19:00
  const t = plan({ gym: folder('gym', 'Gym') }, { a: sched('a', 'gym', { recur: 'weekly', days: [1], date: null }) }, {}, DEFAULT_TOUCH_PREFS, sundayNight);
  const w = t.filter((x) => x.kind === 'weekly');
  assert.deepEqual(w.map((x) => x.id), ['weekly:2026-10-18']);
});
