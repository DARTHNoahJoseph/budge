import test from 'node:test';
import assert from 'node:assert/strict';
import { openNodeSql } from './sqlNode';
import { createStore } from './store';

const shift = (date: string, start: number, end: number) => ({ recur: 'once' as const, days: [], date, startMinute: start, durationMinutes: end - start });

test('a plan makes the Space, the folder, its times and lines — one undo takes all of it back', () => {
  const s = createStore(openNodeSql(':memory:'));
  const r = s.applyPlan(
    {
      space: { name: 'Work', color: '#111111' },
      folder: { title: 'Work' },
      schedules: [shift('2026-10-13', 540, 1020), shift('2026-10-15', 540, 1020)],
      lines: [{ kind: 'text', body: 'Badge at the front desk' }],
    },
    'Told Budge',
  )!;
  const st = s.getState();
  assert.equal(st.spaces[r.spaceId!].name, 'Work');
  assert.equal(st.folders[r.folderId].title, 'Work');
  assert.deepEqual(st.folderSpaces[r.folderId], [r.spaceId]);
  const mine = Object.values(st.schedules).filter((x) => x.folderId === r.folderId);
  assert.deepEqual(mine.map((x) => x.date).sort(), ['2026-10-13', '2026-10-15']);
  assert.equal(Object.values(st.blocks).filter((b) => b.folderId === r.folderId).length, 1);
  assert.equal(s.undoLabel(), 'Told Budge');
  s.undo();
  const after = s.getState();
  assert.deepEqual([Object.keys(after.spaces), Object.keys(after.folders), Object.keys(after.schedules), Object.keys(after.blocks)], [[], [], [], []]);
});

test('a plan can add to what exists: an existing Space and folder keep everything they had', () => {
  const s = createStore(openNodeSql(':memory:'));
  const sp = s.createSpace('Work', '#111111')!;
  const f = s.createFolder({ title: 'Work' })!;
  s.setSchedule(f.id, { recur: 'weekly', days: [1], date: null, startMinute: 540, durationMinutes: 60 });
  s.addBlock(f.id, 'text');
  const r = s.applyPlan({ space: { id: sp.id }, folder: { id: f.id }, schedules: [shift('2026-10-16', 600, 840)], lines: [{ kind: 'check', body: 'laptop' }] }, 'Told Budge')!;
  assert.equal(r.folderId, f.id);
  const st = s.getState();
  assert.equal(Object.values(st.schedules).filter((x) => x.folderId === f.id).length, 2);
  assert.equal(Object.values(st.blocks).filter((b) => b.folderId === f.id).length, 2);
  assert.deepEqual(st.folderSpaces[f.id], [sp.id]);
});

test('a plan that would do nothing, or points at something gone, does nothing', () => {
  const s = createStore(openNodeSql(':memory:'));
  assert.equal(s.applyPlan({ folder: { title: '' }, schedules: [], lines: [] }, 'x'), null);
  assert.equal(s.applyPlan({ folder: { id: 'gone' }, schedules: [shift('2026-10-13', 540, 600)], lines: [] }, 'x'), null);
  assert.equal(s.applyPlan({ space: { id: 'gone' }, folder: { title: 'A' }, schedules: [], lines: [] }, 'x'), null);
});

test('a folder can hold several times: remove one, resize one, travel time for all', () => {
  const s = createStore(openNodeSql(':memory:'));
  const f = s.createFolder({ title: 'Work' })!;
  s.applyPlan({ folder: { id: f.id }, schedules: [shift('2026-10-13', 540, 1020), shift('2026-10-15', 540, 1020)], lines: [] }, 'Told Budge');
  const [a, b] = Object.values(s.getState().schedules).sort((x, y) => x.date!.localeCompare(y.date!));
  assert.equal(s.updateSchedule(f.id, { durationMinutes: 300 }, b.id), true);
  assert.equal(s.getState().schedules[a.id].durationMinutes, 480);
  assert.equal(s.getState().schedules[b.id].durationMinutes, 300);
  assert.equal(s.setTravel(f.id, 20), true);
  assert.deepEqual(Object.values(s.getState().schedules).map((x) => x.travelMinutes), [20, 20]);
  assert.equal(s.removeSchedule(a.id), true);
  assert.deepEqual(Object.keys(s.getState().schedules), [b.id]);
  assert.equal(s.undoLabel(), 'Removed a time');
  s.undo();
  assert.equal(Object.keys(s.getState().schedules).length, 2);
  assert.equal(s.removeSchedule('gone'), false);
});

test('a plan never adds a time the folder already has (saying the rota again), nor the same one twice', () => {
  const s = createStore(openNodeSql(':memory:'));
  const f = s.createFolder({ title: 'Work' })!;
  s.applyPlan({ folder: { id: f.id }, schedules: [shift('2026-10-13', 540, 1020)], lines: [] }, 'Told Budge');
  const r = s.applyPlan({ folder: { id: f.id }, schedules: [shift('2026-10-13', 540, 1020), shift('2026-10-15', 540, 1020), shift('2026-10-15', 540, 1020)], lines: [] }, 'Told Budge');
  assert.ok(r);
  assert.deepEqual(Object.values(s.getState().schedules).map((x) => x.date).sort(), ['2026-10-13', '2026-10-15']);
  // Nothing new at all: nothing done.
  assert.equal(s.applyPlan({ folder: { id: f.id }, schedules: [shift('2026-10-13', 540, 1020)], lines: [] }, 'Told Budge'), null);
});
