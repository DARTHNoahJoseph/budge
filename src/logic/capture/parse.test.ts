import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCapture } from './parse';

// Saturday 10 October 2026, 09:30 local.
const NOW = new Date(2026, 9, 10, 9, 30);
const SPACES = [
  { id: 'g', name: 'Gym' },
  { id: 'd', name: 'Deep' },
  { id: 'dw', name: 'Deep work' },
];
const p = (text: string) => parseCapture(text, NOW, SPACES);
const once = (date: string, start: number | null, dur: number | null = null) => ({
  recur: 'once', days: [], date, startMinute: start, durationMinutes: dur,
});
const weekly = (days: number[], start: number | null, dur: number | null = null) => ({
  recur: 'weekly', days, date: null, startMinute: start, durationMinutes: dur,
});

test('plain text is just a title', () => {
  const r = p('call the plumber');
  assert.equal(r.title, 'call the plumber');
  assert.equal(r.schedule, null);
  assert.deepEqual(r.spaceIds, []);
  assert.deepEqual(r.tokens, []);
});

test('tomorrow 5pm', () => {
  const r = p('pay rent tomorrow 5pm');
  assert.equal(r.title, 'pay rent');
  assert.deepEqual(r.schedule, once('2026-10-11', 1020));
});

test('explicit today keeps today, even for a time that passed', () => {
  assert.deepEqual(p('stretch today at 8am').schedule, once('2026-10-10', 480));
});

test('bare hour picks the next one that has not passed', () => {
  assert.deepEqual(p('call mom at 7').schedule, once('2026-10-10', 1140));
  assert.deepEqual(p('call mom at 10').schedule, once('2026-10-10', 600));
});

test('a time with no day that already passed means tomorrow', () => {
  assert.deepEqual(p('vitamins 8am').schedule, once('2026-10-11', 480));
});

test('tonight', () => {
  assert.deepEqual(p('read tonight').schedule, once('2026-10-10', 1140));
  assert.deepEqual(p('read tonight at 9:15pm').schedule, once('2026-10-10', 1275));
});

test('weekdays by name', () => {
  assert.deepEqual(p('swim mon 7am').schedule, once('2026-10-12', 420));
  assert.deepEqual(p('swim next mon').schedule, once('2026-10-19', null));
  assert.deepEqual(p('market sat 8am').schedule, once('2026-10-17', 480));
  assert.deepEqual(p('market sat 11am').schedule, once('2026-10-10', 660));
  assert.deepEqual(p('dinner thurs').schedule, once('2026-10-15', null));
});

test('dates', () => {
  assert.deepEqual(p('dentist oct 12 noon').schedule, once('2026-10-12', 720));
  assert.deepEqual(p('dentist on oct 12').schedule, once('2026-10-12', null));
  assert.deepEqual(p('renew passport 9/1').schedule, once('2027-09-01', null));
  assert.deepEqual(p('party 10/31 at 8pm').schedule, once('2026-10-31', 1200));
});

test('ranges', () => {
  assert.deepEqual(p('focus 5-6pm').schedule, once('2026-10-10', 1020, 60));
  assert.deepEqual(p('focus from 5 to 6:30pm').schedule, once('2026-10-10', 1020, 90));
  assert.deepEqual(p('class tomorrow 5pm-6:30pm').schedule, once('2026-10-11', 1020, 90));
});

test('24-hour times, noon and midnight', () => {
  assert.deepEqual(p('call 17:00').schedule, once('2026-10-10', 1020));
  assert.deepEqual(p('lunch noon').schedule, once('2026-10-10', 720));
  assert.deepEqual(p('backup midnight').schedule, once('2026-10-11', 0));
});

test('repeats', () => {
  assert.deepEqual(p('walk every day 6am').schedule, weekly([0, 1, 2, 3, 4, 5, 6], 360));
  assert.deepEqual(p('walk daily').schedule, weekly([0, 1, 2, 3, 4, 5, 6], null));
  assert.deepEqual(p('standup weekdays').schedule, weekly([1, 2, 3, 4, 5], null));
  assert.deepEqual(p('hike weekends').schedule, weekly([0, 6], null));
  assert.deepEqual(p('lift every mon and wed 7am').schedule, weekly([1, 3], 420));
  assert.deepEqual(p('lift every mon, wed and fri').schedule, weekly([1, 3, 5], null));
  assert.deepEqual(p('piano mondays').schedule, weekly([1], null));
  assert.equal(p('lift every mon and wed 7am').title, 'lift');
});

test('@space files it', () => {
  const r = p('gym @Gym tomorrow 6pm');
  assert.equal(r.title, 'gym');
  assert.deepEqual(r.spaceIds, ['g']);
  assert.deepEqual(r.schedule, once('2026-10-11', 1080));
});

test('@space prefers the longest matching name', () => {
  assert.deepEqual(p('write @deep work').spaceIds, ['dw']);
  assert.equal(p('write @deep work').title, 'write');
  assert.deepEqual(p('write @deep').spaceIds, ['d']);
});

test('unknown @space stays text', () => {
  const r = p('call @mom');
  assert.equal(r.title, 'call @mom');
  assert.deepEqual(r.spaceIds, []);
});

test('tokens point into the original text', () => {
  const text = 'lift tomorrow 6pm @Gym';
  const r = p(text);
  const got = r.tokens.map((t) => [t.kind, text.slice(t.start, t.end)]);
  assert.deepEqual(got, [
    ['date', 'tomorrow'],
    ['time', '6pm'],
    ['space', '@Gym'],
  ]);
});

test('title never ends with a dangling at or on', () => {
  assert.equal(p('meet sam on tues').title, 'meet sam');
  assert.equal(p('meet sam at 3pm').title, 'meet sam');
});

test('numbers that are not times stay in the title', () => {
  assert.equal(p('buy 3 lemons').title, 'buy 3 lemons');
  assert.equal(p('buy 3 lemons').schedule, null);
});
