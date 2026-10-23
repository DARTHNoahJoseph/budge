import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PROFILE, profileFrom, toEngine } from './adapter';

const folder = (id: string, over: Record<string, unknown> = {}) => ({
  id, title: id, color: null, symbol: null, gravity: null, pinned: false, pinOrder: null,
  createdAt: 1, touchedAt: 1, completedAt: null, ...over,
});
const sched = (id: string, folderId: string, over: Record<string, unknown> = {}) => ({
  id, folderId, recur: 'weekly' as const, days: [1, 3], date: null, startMinute: 420, durationMinutes: 45,
  travelMinutes: null, travelSource: null, ...over,
});
const NOW = new Date(2026, 9, 10, 9, 30);

test('a weekly folder becomes a goal and a weekly schedule', () => {
  const e = toEngine({ folders: { g: folder('g') }, schedules: { s: sched('s', 'g', { travelMinutes: 20, travelSource: 'user-stated' }) }, occurrences: {} }, NOW);
  assert.equal(e.goals.length, 1);
  assert.equal(e.goals[0].title, 'g');
  assert.equal(e.goals[0].cadencePerWeek, 2);
  assert.equal(e.goals[0].sessionMinutes, 45);
  assert.equal(e.goals[0].travelMinutes, 20);
  assert.deepEqual(
    { recur: e.schedules[0].recur, days: e.schedules[0].days, start: e.schedules[0].startMinute, dur: e.schedules[0].durationMinutes, goal: e.schedules[0].goalId },
    { recur: 'weekly', days: [1, 3], start: 420, dur: 45, goal: 'g' },
  );
});

test('a once schedule keeps its date; no duration means an hour', () => {
  const e = toEngine({ folders: { g: folder('g') }, schedules: { s: sched('s', 'g', { recur: 'once', days: [], date: '2026-10-12', durationMinutes: null }) }, occurrences: {} }, NOW);
  assert.equal(e.schedules[0].recur, 'once');
  assert.equal(e.schedules[0].date, '2026-10-12');
  assert.equal(e.schedules[0].durationMinutes, 60);
  assert.equal(e.goals[0].cadencePerWeek, 1);
});

test('gravity maps to the five bands', () => {
  const folders = Object.fromEntries([null, 1, 2, 3, 4, 5].map((g, i) => [`f${i}`, folder(`f${i}`, { gravity: g })]));
  const e = toEngine({ folders, schedules: {}, occurrences: {} }, NOW);
  assert.deepEqual(
    e.goals.map((g) => [g.gravity, g.characterConfirmed]),
    [['moderate', 'budge'], ['light', 'nudge'], ['moderate', 'mudge'], ['real', 'budge'], ['heavy', 'hudge'], ['critical', 'judge']],
  );
});

test('untimed schedules are anytime items, not blocks', () => {
  const e = toEngine({ folders: { d: folder('d', { title: 'Dentist' }) }, schedules: { s: sched('s', 'd', { recur: 'once', days: [], date: '2026-10-12', startMinute: null }) }, occurrences: {} }, NOW);
  assert.equal(e.schedules.length, 0);
  assert.deepEqual(e.anytime, [{ folderId: 'd', title: 'Dentist', date: '2026-10-12', days: [] }]);
});

test('completed folders are left out', () => {
  const e = toEngine({ folders: { a: folder('a', { completedAt: 5 }) }, schedules: { s: sched('s', 'a') }, occurrences: {} }, NOW);
  assert.equal(e.goals.length, 0);
  assert.equal(e.schedules.length, 0);
});

test('stored occurrences pass through', () => {
  const o = { id: 'x', goalId: 'g', date: '2026-10-10', startMinute: 420, durationMinutes: 45, origin: 'user' as const, status: 'done' as const, completedAt: 'now' };
  const e = toEngine({ folders: { g: folder('g') }, schedules: {}, occurrences: { x: o } }, NOW);
  assert.deepEqual(e.stored, [o]);
});

test('colors map to character keys', () => {
  const e = toEngine({ folders: { a: folder('a', { color: '#C9962E' }), b: folder('b', { color: '#8B5FD1' }), c: folder('c') }, schedules: {}, occurrences: {} }, NOW);
  assert.deepEqual(e.colors, { a: 'nudge' });
});

test('profileFrom falls back field by field', () => {
  assert.deepEqual(profileFrom({}), DEFAULT_PROFILE);
  assert.deepEqual(profileFrom({ 'profile.v1': '{"wakeMinute":360,"briefMinute":"x"}' }), { ...DEFAULT_PROFILE, wakeMinute: 360 });
  assert.deepEqual(profileFrom({ 'profile.v1': 'not json' }), DEFAULT_PROFILE);
});

test('a done folder keeps its past check-ins as history, and nothing ahead', () => {
  const o = (id: string, date: string) => ({ id, goalId: 'a', date, startMinute: 420, durationMinutes: 45, origin: 'user' as const, status: 'done' as const, completedAt: 'x' });
  const e = toEngine(
    { folders: { a: folder('a', { title: 'Taxes', completedAt: 5 }) }, schedules: { s: sched('s', 'a') }, occurrences: { p: o('p', '2026-10-08'), f: o('f', '2026-10-12') } },
    NOW,
  );
  assert.equal(e.goals.length, 0);
  assert.equal(e.stored.length, 0);
  assert.deepEqual(e.history.map((h) => [h.title, h.block.date]), [['Taxes', '2026-10-08']]);
});

test('a folder with several weekly times aims for all their days together', () => {
  const e = toEngine({ folders: { g: folder('g') }, schedules: { a: sched('a', 'g', { days: [1, 3] }), b: sched('b', 'g', { days: [5], startMinute: 600 }) }, occurrences: {} }, NOW);
  assert.equal(e.goals[0].cadencePerWeek, 3);
  assert.equal(e.schedules.length, 2);
});

test('the goal takes its length and travel from the folder’s own time, not a subtask’s', () => {
  const own = sched('s1', 'g', { durationMinutes: 45, travelMinutes: 20, travelSource: 'user-stated' });
  const sub = sched('s2', 'g', { recur: 'once', days: [], date: '2026-10-12', durationMinutes: 60, blockId: 'b1' });
  for (const schedules of [{ s1: own, s2: sub }, { s2: sub, s1: own }]) {
    const g = toEngine({ folders: { g: folder('g') }, schedules, occurrences: {} }, NOW).goals[0];
    assert.deepEqual([g.sessionMinutes, g.travelMinutes], [45, 20]);
  }
});

test('a subtask time is titled with the subtask text (first line, trimmed); empty or missing falls back to the folder title', () => {
  const sc = (id: string, blockId: string) => sched(id, 'g', { recur: 'once', days: [], date: '2026-10-12', blockId });
  const e = toEngine({
    folders: { g: folder('g', { title: 'Trip', color: '#C9453A' }) },
    schedules: { a: sc('a', 'n1'), b: sc('b', 'n2'), c: sc('c', 'gone'), d: sched('d', 'g') },
    occurrences: {},
    blocks: { n1: { body: '  Book flights \nand more' }, n2: { body: '   ' } },
  }, NOW);
  assert.deepEqual(e.scheduleTitles, { a: 'Book flights' });
  assert.equal(e.colors.g, 'judge');
  assert.equal(e.goals[0].title, 'Trip');
});
