import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCapture } from './parse';

const at = (h: number, m = 0, day = 10) => new Date(2026, 9, day, h, m); // October 2026; the 10th is a Saturday
const once = (date: string, start: number | null, dur: number | null = null) => ({
  recur: 'once', days: [], date, startMinute: start, durationMinutes: dur,
});
const p = (text: string, now: Date, spaces: { id: string; name: string }[] = []) => parseCapture(text, now, spaces);

// ---- ranges without am/pm resolve as a pair, and the end is the first time after the start
test('"from 9 to 5" is a working day', () => {
  assert.deepEqual(p('work from 9 to 5', at(9, 30)).schedule, once('2026-10-11', 540, 480));
  assert.deepEqual(p('work from 9 to 5', at(7)).schedule, once('2026-10-10', 540, 480));
});

test('a bare range picks the next one that has not passed', () => {
  assert.deepEqual(p('focus from 5-6', at(9, 30)).schedule, once('2026-10-10', 1020, 60));
});

test('a bare end follows its start', () => {
  assert.deepEqual(p('lunch 11am-1', at(9, 30)).schedule, once('2026-10-10', 660, 120));
});

test('an afternoon range that passed means tomorrow afternoon', () => {
  assert.deepEqual(p('class from 2 to 4', at(15)).schedule, once('2026-10-11', 840, 120));
});

// ---- a bare hour on today (said, or today's weekday) is never a time that already passed
test('today at 7 after 7 am means 7 pm', () => {
  assert.deepEqual(p('call today at 7', at(10)).schedule, once('2026-10-10', 1140));
});

test("today's weekday at 7 after 7 am means tonight", () => {
  assert.deepEqual(p('dinner sat at 7', at(10)).schedule, once('2026-10-10', 1140));
});

test('a bare hour late at night means tomorrow, morning for 7–11 and afternoon for 1–6', () => {
  assert.deepEqual(p('run at 7', at(23)).schedule, once('2026-10-11', 420));
  assert.deepEqual(p('call at 3', at(23)).schedule, once('2026-10-11', 900));
});

// ---- ordinary words stay words
test('"sat" and "sun" as words are not days', () => {
  assert.equal(p('I sat with mom', at(10)).title, 'I sat with mom');
  assert.equal(p('I sat with mom', at(10)).schedule, null);
  assert.equal(p('sun cream', at(10)).schedule, null);
});

test('short day names still count with on, next, or a time', () => {
  assert.deepEqual(p('brunch on sun', at(10)).schedule, once('2026-10-11', null));
  assert.deepEqual(p('market sat 8am', at(9, 30)).schedule, once('2026-10-17', 480));
});

test('fractions with a unit are not dates', () => {
  assert.equal(p('buy 1/2 lb butter', at(10)).title, 'buy 1/2 lb butter');
  assert.equal(p('buy 1/2 lb butter', at(10)).schedule, null);
});

test('an @ inside a word is not a space', () => {
  const r = p('email bob@home.com', at(10), [{ id: 'h', name: 'Home' }]);
  assert.equal(r.title, 'email bob@home.com');
  assert.deepEqual(r.spaceIds, []);
});

test('"at 7.30" is left alone rather than half-read', () => {
  assert.equal(p('call at 7.30', at(10)).title, 'call at 7.30');
});
