import test from 'node:test';
import assert from 'node:assert/strict';
import { openNodeSql } from './sqlNode';
import { createStore } from './store';
import { LATEST } from './schema';

function filled() {
  const s = createStore(openNodeSql(':memory:'));
  const f = s.createFolder({ title: 'Gym' })!;
  const sp = s.createSpace('Health', '#3FAE58')!;
  s.setFolderSpaces(f.id, [sp.id]);
  const b = s.addBlock(f.id, 'text')!;
  s.updateBlock(b.id, { body: 'legs' });
  s.setSchedule(f.id, { recur: 'weekly', days: [1], date: null, startMinute: 420, durationMinutes: 60 });
  s.setKv('theme', 'dark');
  s.setDraft('capture', 'half');
  return s;
}

test('export then import round-trips every table', () => {
  const a = filled();
  const file = a.exportAll();
  assert.equal(file.app, 'budge-2');
  assert.equal(file.version, LATEST);
  const b = createStore(openNodeSql(':memory:'));
  b.createFolder({ title: 'will be replaced' });
  assert.deepEqual(b.importAll(JSON.parse(JSON.stringify(file))), { ok: true });
  const sa = a.getState();
  const sb = b.getState();
  for (const k of ['folders', 'blocks', 'spaces', 'folderSpaces', 'schedules', 'occurrences', 'drafts'] as const) {
    assert.deepEqual(sb[k], sa[k], k);
  }
  assert.equal(sb.kv['theme'], 'dark');
  assert.equal(b.canUndo(), false);
});

test('import refuses foreign and newer files', () => {
  const s = filled();
  const before = JSON.stringify(s.getState());
  for (const bad of [null, 'text', { app: 'budge', version: 1, tables: {} }, { app: 'budge-2', version: LATEST + 1, tables: {} }, { app: 'budge-2', version: LATEST }]) {
    const r = s.importAll(bad);
    assert.equal(r.ok, false);
  }
  assert.equal(JSON.stringify(s.getState()), before);
});

test('a failed import changes nothing', () => {
  const s = filled();
  const before = JSON.stringify(s.getState());
  const file = s.exportAll() as { tables: Record<string, Record<string, unknown>[]> };
  // A row that breaks a constraint halfway through the write.
  file.tables.blocks.push({ id: 'bad', folder_id: 'x', kind: 'video', body: '', checked: 0, position: 1 });
  assert.equal(s.importAll(file).ok, false);
  assert.equal(JSON.stringify(s.getState()), before);
});

test('delete everything empties every table and undo, and keeps onboarding done', () => {
  const s = filled();
  s.setKv('onboarded', '1');
  assert.equal(s.deleteEverything(), true);
  const st = s.getState();
  assert.deepEqual([st.folders, st.blocks, st.spaces, st.schedules, st.occurrences, st.drafts], [{}, {}, {}, {}, {}, {}]);
  assert.deepEqual(st.kv, { onboarded: '1' });
  assert.equal(s.canUndo(), false);
});

test('import refuses rows whose column names are not plain names', () => {
  const s = filled();
  const before = JSON.stringify(s.getState());
  const file = s.exportAll() as { tables: Record<string, Record<string, unknown>[]> };
  file.tables.kv.push({ 'key") values (1); --': 'x', value: 'y' } as Record<string, unknown>);
  assert.equal(s.importAll(file).ok, false);
  assert.equal(JSON.stringify(s.getState()), before);
});
