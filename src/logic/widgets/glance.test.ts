import test from 'node:test';
import assert from 'node:assert/strict';
import { hiddenToday, hideLive, liveActivityFor, nextUpProps, removedByPerson, widgetTimeline } from './glance';

const b = (id: string, start: number, end: number, over: Record<string, unknown> = {}) => ({
  id, title: id.toUpperCase(), startMinute: start, endMinute: end, time: `${start}-${end}`, leaveBy: null as string | null, status: 'pending' as const, ...over,
});
const day = [b('gym', 420, 480), b('work', 540, 1020, { leaveBy: '8:30am' }), b('call', 1080, 1110), b('old', 300, 330, { status: 'done' as const })];
const tmr = { count: 2, first: '7am' };

test('the widget: what’s next, then the one after, how many are left — from now', () => {
  assert.deepEqual(nextUpProps(day, 400, tmr), { title: 'GYM', time: '420-480', leaveBy: null, then: 'WORK · 540-1020', left: 3, empty: null });
  // In the middle of work: work is still next (it hasn't ended).
  assert.deepEqual(nextUpProps(day, 600, tmr), { title: 'WORK', time: '540-1020', leaveBy: '8:30am', then: 'CALL · 1080-1110', left: 2, empty: null });
});

test('nothing left: tomorrow’s first, or a clear day', () => {
  assert.equal(nextUpProps(day, 1200, tmr).empty, 'Tomorrow: 2 things, from 7am');
  assert.equal(nextUpProps([], 600, { count: 0, first: null }).empty, 'Nothing on. A clear day.');
  assert.equal(nextUpProps(day, 1200, tmr).title, null);
});

test('the widget changes on its own as each point ends', () => {
  const now = new Date(2026, 9, 12, 6, 40); // 400
  const t = widgetTimeline(day, now, tmr);
  assert.deepEqual(t.map((e) => [e.date.getHours() * 60 + e.date.getMinutes(), e.props.title]), [[400, 'GYM'], [480, 'WORK'], [1020, 'CALL'], [1110, null]]);
});

test('a Live Activity while a point is on, or within an hour of leaving for one; none otherwise', () => {
  assert.deepEqual(liveActivityFor(day, 430), { id: 'gym', title: 'GYM', startMinute: 420, endMinute: 480, phase: 'now', leaveBy: null });
  assert.deepEqual(liveActivityFor(day, 500), { id: 'work', title: 'WORK', startMinute: 540, endMinute: 1020, phase: 'leave', leaveBy: '8:30am' });
  assert.equal(liveActivityFor(day, 1030), null); // call is 50 min away but has no leave-by
  assert.equal(liveActivityFor(day, 1200), null);
});

test('a hidden point gets no Live Activity for the rest of the day; the next point still does', () => {
  assert.equal(liveActivityFor(day, 430, ['gym']), null);
  // Hiding gym doesn't hide work: within an hour of leaving for work, it shows.
  assert.equal(liveActivityFor(day, 500, ['gym'])?.id, 'work');
  assert.equal(liveActivityFor(day, 500, ['work']), null);
});

test('hidden points are remembered for today only; a bad or old note is ignored', () => {
  const raw = hideLive(undefined, '2026-12-19', 'gym');
  assert.deepEqual(hiddenToday(raw, '2026-12-19'), ['gym']);
  assert.deepEqual(hiddenToday(hideLive(raw, '2026-12-19', 'work'), '2026-12-19'), ['gym', 'work']);
  assert.deepEqual(hiddenToday(hideLive(raw, '2026-12-19', 'gym'), '2026-12-19'), ['gym']); // once
  assert.deepEqual(hiddenToday(raw, '2026-12-20'), []); // a new day starts clear
  assert.deepEqual(hiddenToday(hideLive(raw, '2026-12-20', 'call'), '2026-12-20'), ['call']); // and yesterday's go
  assert.deepEqual(hiddenToday('not json', '2026-12-19'), []);
  assert.deepEqual(hiddenToday('{"day":"2026-12-19","ids":"gym"}', '2026-12-19'), []);
});

test('a Live Activity Budge started that is gone while its point is still on was removed by the person', () => {
  assert.equal(removedByPerson('gym', 'gym', 0), true); // swiped away
  assert.equal(removedByPerson('gym', 'gym', 1), false); // still there
  assert.equal(removedByPerson('gym', 'work', 0), false); // the point changed: start the new one
  assert.equal(removedByPerson(undefined, 'gym', 0), false); // never started
});
