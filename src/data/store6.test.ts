import test from 'node:test';
import assert from 'node:assert/strict';
import { openNodeSql } from './sqlNode';
import { createStore } from './store';

test('changing a schedule keeps its id, so check-ins stay attached; one Undo', () => {
  const s = createStore(openNodeSql(':memory:'));
  const f = s.createFolder({ title: 'Gym' })!;
  s.setSchedule(f.id, { recur: 'weekly', days: [1], date: null, startMinute: 420, durationMinutes: 60 });
  const before = Object.values(s.getState().schedules)[0];
  assert.equal(s.updateSchedule(f.id, { durationMinutes: 90 }), true);
  const after = Object.values(s.getState().schedules)[0];
  assert.equal(after.id, before.id);
  assert.equal(after.durationMinutes, 90);
  assert.equal(s.undo(), 'Changed the time');
  assert.equal(Object.values(s.getState().schedules)[0].durationMinutes, 60);
});

test('updateSchedule refuses a folder without one, and nonsense durations', () => {
  const s = createStore(openNodeSql(':memory:'));
  const f = s.createFolder({ title: 'x' })!;
  assert.equal(s.updateSchedule(f.id, { durationMinutes: 30 }), false);
  s.setSchedule(f.id, { recur: 'once', days: [], date: '2026-10-10', startMinute: 600, durationMinutes: 60 });
  assert.equal(s.updateSchedule(f.id, { durationMinutes: 0 }), false);
  assert.equal(s.updateSchedule(f.id, { durationMinutes: 60 }), false); // nothing changes
});
