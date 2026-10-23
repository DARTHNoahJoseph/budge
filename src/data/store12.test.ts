import test from 'node:test';
import assert from 'node:assert/strict';
import { openNodeSql } from './sqlNode';
import { createStore, noteSchedule } from './store';
import type { Row } from './rows';
import { toEngine } from '../logic/today/adapter';

/** A folder with one subtask, on a store whose clock moves only when told. */
function setup() {
  let t = 1_000_000;
  const s = createStore(openNodeSql(':memory:'), { now: () => t });
  const f = s.createFolder({ title: 'Trip' })!;
  const sub = s.addNote(f.id, 'book the train', { subtask: true })!;
  return { s, f, sub, tick: (ms = 10_000) => (t += ms) };
}
const schedulesOf = (s: ReturnType<typeof setup>['s']) => Object.values(s.getState().schedules);

test('setNoteSchedule makes a once schedule of the folder pointing at the subtask: timed is 60 minutes', () => {
  const { s, f, sub } = setup();
  assert.equal(s.setNoteSchedule(sub.id, { date: '2026-10-24', startMinute: 9 * 60 }), true);
  const sc = noteSchedule(s.getState(), sub.id)!;
  assert.deepEqual(
    [sc.folderId, sc.blockId, sc.recur, sc.days, sc.date, sc.startMinute, sc.durationMinutes],
    [f.id, sub.id, 'once', [], '2026-10-24', 540, 60],
  );
  assert.equal(schedulesOf(s).length, 1);
  assert.equal(s.undo(), 'Scheduled');
  assert.equal(noteSchedule(s.getState(), sub.id), null);
  assert.equal(schedulesOf(s).length, 0);
});

test('setNoteSchedule without a time has no duration', () => {
  const { s, sub } = setup();
  assert.equal(s.setNoteSchedule(sub.id, { date: '2026-10-24', startMinute: null }), true);
  const sc = noteSchedule(s.getState(), sub.id)!;
  assert.deepEqual([sc.startMinute, sc.durationMinutes], [null, null]);
});

test('setNoteSchedule replaces the subtask’s schedule in place; one Undo puts the old one back', () => {
  const { s, sub } = setup();
  s.setNoteSchedule(sub.id, { date: '2026-10-24', startMinute: 540 });
  const first = noteSchedule(s.getState(), sub.id)!;
  assert.equal(s.setNoteSchedule(sub.id, { date: '2026-10-24', startMinute: 540 }), false, 'nothing changed');
  assert.equal(s.setNoteSchedule(sub.id, { date: '2026-10-25', startMinute: null }), true);
  const next = noteSchedule(s.getState(), sub.id)!;
  assert.equal(next.id, first.id, 'same schedule, changed');
  assert.deepEqual([next.date, next.startMinute, next.durationMinutes], ['2026-10-25', null, null]);
  assert.equal(schedulesOf(s).length, 1, 'at most one per subtask');
  s.undo();
  assert.deepEqual(noteSchedule(s.getState(), sub.id), first);
});

test('setNoteSchedule(null) clears it; one Undo brings it back', () => {
  const { s, sub } = setup();
  assert.equal(s.setNoteSchedule(sub.id, null), false, 'nothing to clear');
  s.setNoteSchedule(sub.id, { date: '2026-10-24', startMinute: 540 });
  const sc = noteSchedule(s.getState(), sub.id)!;
  assert.equal(s.setNoteSchedule(sub.id, null), true);
  assert.equal(noteSchedule(s.getState(), sub.id), null);
  assert.equal(schedulesOf(s).length, 0);
  assert.equal(s.undo(), 'Removed the time');
  assert.deepEqual(noteSchedule(s.getState(), sub.id), sc);
});

test('setNoteSchedule refuses a missing block, a plain note, and a bad date or minute', () => {
  const { s, f, sub } = setup();
  const note = s.addNote(f.id, 'just a note')!;
  assert.equal(s.setNoteSchedule('nope', { date: '2026-10-24', startMinute: null }), false);
  assert.equal(s.setNoteSchedule(note.id, { date: '2026-10-24', startMinute: null }), false);
  assert.equal(s.setNoteSchedule(sub.id, { date: 'tomorrow', startMinute: null }), false);
  assert.equal(s.setNoteSchedule(sub.id, { date: '2026-10-24', startMinute: 24 * 60 }), false);
  assert.equal(s.setNoteSchedule(sub.id, { date: '2026-10-24', startMinute: -1 }), false);
  assert.equal(schedulesOf(s).length, 0);
});

test('the folder’s own schedules leave the subtask’s alone, and it leaves theirs', () => {
  const { s, f, sub } = setup();
  s.setSchedule(f.id, { recur: 'weekly', days: [1], date: null, startMinute: 600, durationMinutes: 30 });
  const own = schedulesOf(s).find((x) => x.blockId === null)!;
  s.setNoteSchedule(sub.id, { date: '2026-10-24', startMinute: 540 });
  s.setNoteSchedule(sub.id, null);
  assert.deepEqual(schedulesOf(s), [own]);
  s.setNoteSchedule(sub.id, { date: '2026-10-24', startMinute: 540 });
  const mine = noteSchedule(s.getState(), sub.id)!;
  s.setSchedule(f.id, { recur: 'once', days: [], date: '2026-10-30', startMinute: 600, durationMinutes: 30 });
  assert.deepEqual(noteSchedule(s.getState(), sub.id), mine, 'replacing the folder’s time keeps the subtask’s');
  s.setSchedule(f.id, null);
  assert.deepEqual(schedulesOf(s), [mine], 'and so does removing it');
});

test('making the subtask a plain note removes its schedule in the same Undo', () => {
  const { s, sub } = setup();
  s.setNoteSchedule(sub.id, { date: '2026-10-24', startMinute: 540 });
  const sc = noteSchedule(s.getState(), sub.id)!;
  assert.equal(s.setNoteKind(sub.id, 'text'), true);
  assert.equal(noteSchedule(s.getState(), sub.id), null);
  assert.equal(s.undo(), 'Made it a note');
  assert.equal(s.getState().blocks[sub.id].kind, 'check');
  assert.deepEqual(noteSchedule(s.getState(), sub.id), sc);
});

test('ticking the subtask done keeps its schedule', () => {
  const { s, sub } = setup();
  s.setNoteSchedule(sub.id, { date: '2026-10-24', startMinute: 540 });
  s.updateBlock(sub.id, { checked: true });
  assert.ok(noteSchedule(s.getState(), sub.id));
});

test('deleting the subtask removes its schedule in the same Undo', () => {
  const { s, sub } = setup();
  s.setNoteSchedule(sub.id, { date: '2026-10-24', startMinute: null });
  const sc = noteSchedule(s.getState(), sub.id)!;
  assert.equal(s.deleteBlock(sub.id), true);
  assert.equal(noteSchedule(s.getState(), sub.id), null);
  assert.equal(s.undo(), 'Deleted a line');
  assert.ok(s.getState().blocks[sub.id]);
  assert.deepEqual(noteSchedule(s.getState(), sub.id), sc);
});

test('a block_id survives export and import; a version-7 export (no block_id) still imports', () => {
  const { s, f, sub } = setup();
  s.setSchedule(f.id, { recur: 'weekly', days: [1], date: null, startMinute: 600, durationMinutes: 30 });
  s.setNoteSchedule(sub.id, { date: '2026-10-24', startMinute: 540 });
  const file = JSON.parse(JSON.stringify(s.exportAll())) as { version: number; tables: Record<string, Row[]> };
  const b = createStore(openNodeSql(':memory:'));
  assert.deepEqual(b.importAll(file), { ok: true });
  assert.equal(noteSchedule(b.getState(), sub.id)?.date, '2026-10-24');

  file.version = 7;
  file.tables.schedules = file.tables.schedules.filter((r) => r.block_id === null);
  file.tables.schedules.forEach((r) => delete r.block_id);
  const c = createStore(openNodeSql(':memory:'));
  assert.deepEqual(c.importAll(file), { ok: true });
  const [only] = Object.values(c.getState().schedules);
  assert.deepEqual([only.folderId, only.blockId], [f.id, null]);
});

test('a subtask’s time takes the folder’s travel; the goal keeps the folder’s travel and length', () => {
  const { s, f, sub } = setup();
  s.setSchedule(f.id, { recur: 'weekly', days: [1], date: null, startMinute: 600, durationMinutes: 30 });
  s.setTravel(f.id, 20);
  s.setNoteSchedule(sub.id, { date: '2026-10-24', startMinute: 540 });
  const sc = noteSchedule(s.getState(), sub.id)!;
  assert.deepEqual([sc.travelMinutes, sc.travelSource], [20, 'user-stated']);
  const g = toEngine(s.getState(), new Date(2026, 9, 23, 9)).goals.find((x) => x.id === f.id)!;
  assert.deepEqual([g.travelMinutes, g.sessionMinutes], [20, 30]);
});

test('updateSchedule without an id, and Tell Budge’s duplicate check, mean the folder’s own times', () => {
  const { s, f, sub } = setup();
  s.setNoteSchedule(sub.id, { date: '2026-10-24', startMinute: 540 });
  const mine = noteSchedule(s.getState(), sub.id)!;
  assert.equal(s.updateSchedule(f.id, { startMinute: 600 }), false, 'no time of its own to change');
  assert.deepEqual(noteSchedule(s.getState(), sub.id), mine);
  const r = s.applyPlan({ folder: { id: f.id }, schedules: [{ recur: 'once', days: [], date: '2026-10-24', startMinute: 540, durationMinutes: 60 }], lines: [] }, 'Told Budge');
  assert.ok(r, 'the same time as the subtask’s is still a new time for the folder');
  assert.equal(Object.values(s.getState().schedules).filter((x) => x.blockId === null).length, 1);
});
