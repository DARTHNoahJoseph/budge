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

test('pins: moving among the pins one Space shows keeps the others in place; one undo puts it back', () => {
  const s = createStore(openNodeSql(':memory:'));
  const mk = (t: string) => s.createFolder({ title: t })!;
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(mk);
  for (const f of [d, c, b, a]) s.setPinned(f.id, true); // order: a b c d
  const order = () =>
    Object.values(s.getState().folders)
      .filter((f) => f.pinned)
      .sort((x, y) => x.pinOrder! - y.pinOrder!)
      .map((f) => f.title)
      .join('');
  assert.equal(order(), 'abcd');
  // A Space shows a, c, d: drag d before a.
  s.movePin(d.id, a.id);
  assert.equal(order(), 'dabc');
  // Drag a to the end of what's shown (null): after c and d both.
  s.movePin(a.id, null);
  assert.equal(order(), 'dbca');
  assert.equal(s.undoLabel(), 'Moved a pin');
  s.undo();
  assert.equal(order(), 'dabc');
});

test('pinAt pins a folder right where it was dropped among the pins; one undo unpins it; a pinned one is just moved', () => {
  const s = createStore(openNodeSql(':memory:'));
  const mk = (t: string) => s.createFolder({ title: t })!;
  const [a, b, c, x] = ['a', 'b', 'c', 'x'].map(mk);
  for (const f of [c, b, a]) s.setPinned(f.id, true); // a b c
  const order = () =>
    Object.values(s.getState().folders)
      .filter((f) => f.pinned)
      .sort((p, q) => p.pinOrder! - q.pinOrder!)
      .map((f) => f.title)
      .join('');
  assert.equal(s.pinAt(x.id, c.id), true);
  assert.equal(order(), 'abxc');
  assert.equal(s.undoLabel(), 'Pinned');
  s.undo();
  assert.equal(order(), 'abc');
  assert.equal(s.getState().folders[x.id].pinned, false);
  s.pinAt(x.id, null);
  assert.equal(order(), 'abcx');
  // Already pinned: moves (as movePin), labelled as a move.
  assert.equal(s.pinAt(x.id, a.id), true);
  assert.equal(order(), 'xabc');
  assert.equal(s.undoLabel(), 'Moved a pin');
  // Nowhere to go / no such folder: nothing happens.
  assert.equal(s.pinAt(x.id, a.id), false);
  assert.equal(s.pinAt('nope', null), false);
});
