import test from 'node:test';
import assert from 'node:assert/strict';
import { liveActivityFor, nextUpProps, widgetTimeline } from './glance';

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
