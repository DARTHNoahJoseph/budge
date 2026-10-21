import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openNodeSql } from './sqlNode';
import { createStore } from './store';
import type { Row } from './rows';

const tempDb = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'b2-')), 'test.db');

const folder = (id: string): Row => ({
  id, title: 'Imported', color: null, symbol: null, gravity: null, pinned: 0,
  pin_order: null, created_at: 1, touched_at: 1, completed_at: null, deleted_at: null,
});

test('a mutate with kv writes it and undo puts the old value back', () => {
  const s = createStore(openNodeSql(':memory:'));
  s.setKv('k', 'a');
  assert.ok(s.mutate('x', (tx) => tx.put('folders', folder('f1')), { kv: { k: 'b' } }));
  assert.equal(s.getState().kv.k, 'b');
  assert.ok(s.getState().folders.f1);
  assert.equal(s.undo(), 'x');
  assert.equal(s.getState().kv.k, 'a');
  assert.equal(s.getState().folders.f1, undefined);
});

test('undo removes a kv key that wasn\'t there before', () => {
  const s = createStore(openNodeSql(':memory:'));
  s.mutate('x', (tx) => tx.put('folders', folder('f1')), { kv: { k: 'b' } });
  assert.equal(s.getState().kv.k, 'b');
  s.undo();
  assert.equal('k' in s.getState().kv, false);
});

test('kv survives a relaunch and so does its undo', () => {
  const file = tempDb();
  const s = createStore(openNodeSql(file));
  s.mutate('x', (tx) => tx.put('folders', folder('f1')), { kv: { k: 'b' } });
  const again = createStore(openNodeSql(file));
  assert.equal(again.getState().kv.k, 'b');
  assert.equal(again.undo(), 'x');
  assert.equal('k' in again.getState().kv, false);
  assert.equal(again.getState().folders.f1, undefined);
  const third = createStore(openNodeSql(file));
  assert.equal('k' in third.getState().kv, false, 'the undo wrote the key away too');
});

test('old undo entries without kv still undo', () => {
  const file = tempDb();
  const db = openNodeSql(file);
  createStore(db); // migrate
  db.run('insert into folders (id, title, pinned, created_at, touched_at) values (?, ?, ?, ?, ?)', ['f1', 'Old', 0, 1, 1]);
  db.run('insert into undo (op) values (?)', [JSON.stringify({ label: 'Made a folder', snaps: [{ table: 'folders', key: 'f1', before: null }], at: 1 })]);
  const s = createStore(openNodeSql(file));
  s.setKv('k', 'keep');
  assert.ok(s.getState().folders.f1);
  assert.equal(s.undo(), 'Made a folder');
  assert.equal(s.getState().folders.f1, undefined);
  assert.equal(s.getState().kv.k, 'keep');
});

test('a kv-only mutate writes the kv and can be undone', () => {
  const s = createStore(openNodeSql(':memory:'));
  s.setKv('k', 'a');
  assert.ok(s.mutate('x', () => {}, { kv: { k: 'b' } }));
  assert.equal(s.getState().kv.k, 'b');
  assert.equal(s.undo(), 'x');
  assert.equal(s.getState().kv.k, 'a');
});

test('undo restores only the kv keys it recorded', () => {
  const s = createStore(openNodeSql(':memory:'));
  s.mutate('x', (tx) => tx.put('folders', folder('f1')), { kv: { k: 'b' } });
  s.setKv('sync.cursor', '7');
  s.setKv('other', 'z');
  s.undo();
  assert.equal(s.getState().kv['sync.cursor'], '7');
  assert.equal(s.getState().kv.other, 'z');
});

test('coalesced steps keep the first value a kv key had', () => {
  const s = createStore(openNodeSql(':memory:'), { now: () => 1000 });
  s.setKv('k', 'a');
  s.mutate('x', (tx) => tx.put('folders', folder('f1')), { kv: { k: 'b' }, coalesce: 'c' });
  s.mutate('x', (tx) => tx.put('folders', folder('f2')), { kv: { k: 'c', j: '1' }, coalesce: 'c' });
  assert.equal(s.getState().kv.k, 'c');
  s.undo();
  assert.equal(s.getState().kv.k, 'a');
  assert.equal('j' in s.getState().kv, false);
  assert.equal(s.canUndo(), false);
});

// ---- importBudge1 ----
import { planBudge1, type Plan } from '../logic/budge1/plan';
import type { B1Board } from '../logic/budge1/read';
import { CHARACTER } from '../design/palette';
import { syncHook } from '../sync/engine';

const NOW = Date.parse('2026-10-20T12:00:00.000Z');
const planFor = (s: ReturnType<typeof createStore>, board: B1Board, shared: ReadonlySet<string> = new Set()): Plan => {
  const st = s.getState();
  return planBudge1({
    board, today: '2026-10-20', now: NOW,
    spaces: Object.values(st.spaces).map((x) => ({ id: x.id, name: x.name, position: x.position })),
    shared, imported: s.budge1Imported(), existing: new Set(Object.keys(st.folders)),
  });
};
const smallBoard = (): B1Board => ({
  ideas: {
    i1: {
      title: 'Run', color: 'judge', notes: 'a\n\nb', spaces: ['sp1'],
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z',
      schedules: [{ id: 's1', recur: 'weekly', days: [1, 3], time: '07:00', endTime: '08:00' }],
    },
  },
  daylogs: {},
  spaces: { sp1: { name: 'Fitness', color: '#00ff00', order: 0 } },
});

test('importBudge1 writes every row in one undo step and loads as domain objects', () => {
  const s = createStore(openNodeSql(':memory:'));
  const p = planFor(s, smallBoard());
  assert.ok(p.rows.length > 0);
  assert.equal(s.importBudge1(p), true);
  const st = s.getState();
  assert.equal(st.folders['b1:i1'].title, 'Run');
  assert.equal(st.folders['b1:i1'].color, CHARACTER.judge);
  assert.equal(st.folders['b1:i1'].createdAt, Date.parse('2026-01-01T00:00:00.000Z'));
  assert.equal(st.folders['b1:i1'].pinned, false);
  assert.deepEqual(
    Object.values(st.blocks).filter((b) => b.folderId === 'b1:i1').sort((a, b) => a.position - b.position)
      .map((b) => [b.id, b.kind, b.body, b.checked, b.position]),
    [['b1:i1:n0', 'text', 'a', false, 1024], ['b1:i1:n1', 'text', 'b', false, 2048]],
  );
  const sch = st.schedules['b1:i1:s1'];
  assert.equal(sch.folderId, 'b1:i1');
  assert.equal(sch.recur, 'weekly');
  assert.deepEqual(sch.days, [1, 3]);
  assert.equal(sch.startMinute, 420);
  assert.equal(sch.durationMinutes, 60);
  assert.equal(st.spaces['b1s:sp1'].name, 'Fitness');
  assert.deepEqual(st.folderSpaces['b1:i1'], ['b1s:sp1']);
  assert.deepEqual([...s.budge1Imported()], ['i1']);
  assert.equal(s.undoLabel(), 'Import from Budge 1');
  assert.equal(s.undo(), 'Import from Budge 1');
  const after = s.getState();
  assert.deepEqual([Object.keys(after.folders), Object.keys(after.blocks), Object.keys(after.schedules), Object.keys(after.spaces)], [[], [], [], []]);
  assert.deepEqual(after.folderSpaces, {});
  assert.equal(s.budge1Imported().size, 0);
});

test('a daily schedule loads as weekly on all seven days', () => {
  const s = createStore(openNodeSql(':memory:'));
  const b: B1Board = { ideas: { i1: { title: 'Walk', schedules: [{ id: 's1', recur: 'daily', time: '09:00', endTime: '09:30' }] } }, daylogs: {}, spaces: {} };
  assert.ok(s.importBudge1(planFor(s, b)));
  const sch = Object.values(s.getState().schedules)[0];
  assert.equal(sch.recur, 'weekly');
  assert.deepEqual(sch.days, [0, 1, 2, 3, 4, 5, 6]);
});

test('re-importing the same board adds nothing', () => {
  const s = createStore(openNodeSql(':memory:'));
  assert.ok(s.importBudge1(planFor(s, smallBoard())));
  const again = planFor(s, smallBoard());
  assert.equal(again.rows.length, 0);
  assert.equal(s.importBudge1(again), false);
  assert.equal(s.undoLabel(), 'Import from Budge 1');
});

test('a deleted imported folder doesn\'t come back', () => {
  const s = createStore(openNodeSql(':memory:'));
  assert.ok(s.importBudge1(planFor(s, smallBoard())));
  s.deleteFolder('b1:i1');
  assert.equal(s.getState().folders['b1:i1'], undefined);
  const again = planFor(s, smallBoard());
  assert.equal(again.rows.filter((r) => r.table === 'folders').length, 0);
  assert.equal(again.summary.skipped, 1);
});

test('nothing imported is queued for the server', () => {
  const shared = new Map<string, string>();
  const s = createStore(openNodeSql(':memory:'), { outgoing: syncHook(() => shared) });
  const home = s.createSpace('Home', '#111111')!;
  shared.set(home.id, 'srv-' + home.id);
  s.donePushes(Number.MAX_SAFE_INTEGER);
  assert.ok(s.importBudge1(planFor(s, smallBoard())));
  assert.deepEqual(s.pendingPushes(100), []);
  // Control: the hook is live — the same folder put into the shared space is queued.
  assert.ok(s.addToSpace(['b1:i1'], home.id));
  assert.ok(s.pendingPushes(100).length > 0);
});

// A newer export of the same board: one more idea in the same Budge 1 space.
const newerBoard = (): B1Board => {
  const b = smallBoard();
  b.ideas.i2 = { title: 'Swim', spaces: ['sp1'] };
  return b;
};

test('re-import after the imported space was renamed adds to it and leaves it as it is', () => {
  const s = createStore(openNodeSql(':memory:'));
  assert.ok(s.importBudge1(planFor(s, smallBoard())));
  const sp = s.getState().spaces['b1s:sp1'];
  assert.ok(s.mutate('rename', (tx) => tx.put('spaces', { id: sp.id, name: 'Gym', color: '#123456', position: sp.position, symbol: null })));
  assert.ok(s.importBudge1(planFor(s, newerBoard())));
  const st = s.getState();
  assert.deepEqual([st.spaces['b1s:sp1'].name, st.spaces['b1s:sp1'].color, st.spaces['b1s:sp1'].position], ['Gym', '#123456', sp.position]);
  assert.deepEqual(Object.keys(st.spaces), ['b1s:sp1']);
  assert.deepEqual(st.folderSpaces['b1:i2'], ['b1s:sp1']);
});

test('re-import after the imported space was shared never touches it and queues nothing', () => {
  const shared = new Map<string, string>();
  const s = createStore(openNodeSql(':memory:'), { outgoing: syncHook(() => shared) });
  assert.ok(s.importBudge1(planFor(s, smallBoard())));
  shared.set('b1s:sp1', 'srv-1');
  s.donePushes(Number.MAX_SAFE_INTEGER);
  const before = s.getState().spaces['b1s:sp1'];
  assert.ok(s.importBudge1(planFor(s, newerBoard(), new Set(shared.keys()))));
  const st = s.getState();
  assert.deepEqual(st.spaces['b1s:sp1'], before);
  assert.deepEqual(st.folderSpaces['b1:i2'], ['b1s:sp1~2']);
  assert.equal(st.spaces['b1s:sp1~2'].name, 'Fitness (Budge 1)');
  assert.deepEqual(s.pendingPushes(100), []);
  // Control: a normal edit into that shared space is queued.
  assert.ok(s.addToSpace(['b1:i2'], 'b1s:sp1'));
  assert.ok(s.pendingPushes(100).some((p) => p.spaceId === 'b1s:sp1' && p.id === 'b1:i2'));
});

test('importBudge1 only inserts: a plan with a row already here changes nothing', () => {
  const s = createStore(openNodeSql(':memory:'));
  const sp = s.createSpace('Fitness', '#111111')!;
  const label = s.undoLabel();
  const p = planFor(s, newerBoard());
  p.rows.push({ table: 'spaces', row: { id: sp.id, name: 'Overwritten', color: '#000000', position: 1, symbol: null } });
  assert.equal(s.importBudge1(p), false);
  const st = s.getState();
  assert.equal(st.spaces[sp.id].name, 'Fitness');
  assert.deepEqual(Object.keys(st.folders), []);
  assert.equal(s.budge1Imported().size, 0);
  assert.equal(s.undoLabel(), label);
});

test('a failed write changes nothing', () => {
  const s = createStore(openNodeSql(':memory:'));
  const p = planFor(s, smallBoard());
  p.rows.push({ table: 'blocks', row: { id: 'bad', folder_id: 'b1:i1', kind: 'bogus', body: '', checked: 0, position: 1 } });
  assert.equal(s.importBudge1(p), false);
  const st = s.getState();
  assert.deepEqual([Object.keys(st.folders), Object.keys(st.blocks), Object.keys(st.spaces)], [[], [], []]);
  assert.equal(s.budge1Imported().size, 0);
  assert.equal(s.undoLabel(), null);
});

test('500 ideas import in one step', () => {
  const s = createStore(openNodeSql(':memory:'));
  const ideas: B1Board['ideas'] = {};
  for (let i = 0; i < 500; i++) ideas['i' + i] = { title: 'Idea ' + i, notes: 'a\n\nb\n\nc' };
  assert.equal(s.importBudge1(planFor(s, { ideas, daylogs: {}, spaces: {} })), true);
  const st = s.getState();
  assert.equal(Object.keys(st.folders).length, 500);
  assert.equal(Object.keys(st.blocks).length, 1500);
  assert.equal(s.undo(), 'Import from Budge 1');
  assert.equal(Object.keys(s.getState().folders).length, 0);
  assert.equal(s.undoLabel(), null);
});

test('budge1Imported reads bad JSON as empty', () => {
  const s = createStore(openNodeSql(':memory:'));
  s.setKv('import.budge1.ids', 'not json');
  assert.equal(s.budge1Imported().size, 0);
});

test('an import step rebased by the server\'s change still undoes its kv after a relaunch', () => {
  const file = tempDb();
  const s = createStore(openNodeSql(file));
  assert.ok(s.importBudge1(planFor(s, smallBoard())));
  // The server removes one of the imported rows: the import's undo step is rebased and written again.
  assert.ok(s.applyRemote([{ table: 'blocks', key: 'b1:i1:n1', row: null }]));
  assert.equal(s.undoLabel(), 'Import from Budge 1');
  const again = createStore(openNodeSql(file));
  assert.deepEqual([...again.budge1Imported()], ['i1']);
  assert.equal(again.undo(), 'Import from Budge 1');
  const st = again.getState();
  assert.deepEqual([Object.keys(st.folders), Object.keys(st.blocks), Object.keys(st.spaces)], [[], [], []]);
  assert.equal('import.budge1.ids' in st.kv, false);
  assert.equal(again.budge1Imported().size, 0);
});
