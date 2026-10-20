import test from 'node:test';
import assert from 'node:assert/strict';
import { toEngine } from './adapter';

const now = new Date(2026, 9, 19, 8, 0);
const folder = (id: string) => ({ id, title: id, color: null, gravity: null, completedAt: null, createdAt: 0 });
const sched = (id: string, folderId: string, assignedTo?: string) => ({
  id, folderId, recur: 'weekly' as const, days: [0, 1, 2, 3, 4, 5, 6], date: null, startMinute: 900, durationMinutes: 30, travelMinutes: null, travelSource: null, assignedTo,
});
const s = {
  folders: { kids: folder('kids'), shop: folder('shop'), mine: folder('mine') },
  schedules: { s1: sched('s1', 'kids', 'u-sam'), s2: sched('s2', 'shop'), s3: sched('s3', 'mine', 'u-me') },
  occurrences: {
    'o1': { id: 'o1', goalId: 'kids', scheduleId: 's1', date: '2026-10-18', startMinute: 900, durationMinutes: 30, origin: 'user' as const, status: 'done' as const, completedAt: null },
  },
};

test('a time assigned to someone else isn’t in my day (nor its check-ins); everyone’s and mine are', () => {
  const e = toEngine(s, now, 'u-me');
  assert.deepEqual(e.schedules.map((x) => x.id).sort(), ['s2', 's3']);
  assert.deepEqual(e.stored, []);
});

test('on their phone, it is', () => {
  const e = toEngine(s, now, 'u-sam');
  assert.deepEqual(e.schedules.map((x) => x.id).sort(), ['s1', 's2']);
  assert.equal(e.stored.length, 1);
});

test('signed out (nothing shared): everything shows, as before', () => {
  assert.equal(toEngine(s, now).schedules.length, 3);
});
