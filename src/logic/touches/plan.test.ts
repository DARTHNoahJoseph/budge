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
  assert.equal(plan(f, s, {}, { brief: false, departure: true }).some((x) => x.kind === 'morning-brief'), false);
  assert.equal(plan(f, s, {}, { brief: true, departure: false }).some((x) => x.kind === 'pre-departure'), false);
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
  assert.deepEqual(parseTouchPrefs('{"brief":false}'), { brief: false, departure: true });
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

test('how each touch reaches you: a leave-by heads-up is time-sensitive (gets through Focus); the brief is ordinary; each kind is its own thread', () => {
  assert.deepEqual(delivery('pre-departure'), { interruptionLevel: 'timeSensitive', threadIdentifier: 'b2:pre-departure' });
  assert.deepEqual(delivery('morning-brief'), { interruptionLevel: 'active', threadIdentifier: 'b2:morning-brief' });
});
