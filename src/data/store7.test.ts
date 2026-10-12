import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openNodeSql } from './sqlNode';
import { createStore } from './store';
import { LATEST, MIGRATIONS, userVersion } from './schema';
import { OLDEST_IMPORT } from './transfer';

const tempDb = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'b2-')), 'test.db');

test('a version-3 database gains Space symbols with its Spaces intact (none has a symbol yet)', () => {
  const file = tempDb();
  const v3 = openNodeSql(file);
  for (const m of MIGRATIONS.slice(0, 3)) v3.exec(m);
  v3.exec('PRAGMA user_version = 3');
  v3.run("insert into spaces (id, name, color, position) values ('s', 'Health', '#3FAE58', 1)");
  const db = openNodeSql(file);
  const s = createStore(db);
  assert.equal(userVersion(db), LATEST);
  assert.deepEqual(s.getState().spaces['s'], { id: 's', name: 'Health', color: '#3FAE58', position: 1, symbol: null });
});

test('a Space can have a symbol; one undo takes it back; it survives a reopen and an export', () => {
  const file = tempDb();
  const s = createStore(openNodeSql(file));
  const sp = s.createSpace('Health', '#3FAE58')!;
  assert.equal(sp.symbol, null);
  s.updateSpace(sp.id, { symbol: 'heart.fill' });
  assert.equal(s.getState().spaces[sp.id].symbol, 'heart.fill');
  s.undo();
  assert.equal(s.getState().spaces[sp.id].symbol, null);
  s.updateSpace(sp.id, { symbol: 'figure.run' });
  assert.equal(createStore(openNodeSql(file)).getState().spaces[sp.id].symbol, 'figure.run');
  const b = createStore(openNodeSql(':memory:'));
  assert.deepEqual(b.importAll(JSON.parse(JSON.stringify(s.exportAll()))), { ok: true });
  assert.equal(b.getState().spaces[sp.id].symbol, 'figure.run');
});

test('an export from the version before (no symbol column) still imports: its Spaces just have none', () => {
  assert.equal(OLDEST_IMPORT, 3);
  const a = createStore(openNodeSql(':memory:'));
  const sp = a.createSpace('Work', '#111111')!;
  const file = JSON.parse(JSON.stringify(a.exportAll()));
  file.version = 3;
  for (const r of file.tables.spaces) delete r.symbol;
  const b = createStore(openNodeSql(':memory:'));
  assert.deepEqual(b.importAll(file), { ok: true });
  assert.deepEqual(b.getState().spaces[sp.id], { ...sp, symbol: null });
});

test('a folder made with its lines (a template, a Reminders list) is one undo entry; the lines keep their order and kind', () => {
  const s = createStore(openNodeSql(':memory:'));
  const f = s.createFolderWith({
    title: 'Packing',
    symbol: 'airplane',
    lines: [
      { kind: 'heading', body: 'Clothes' },
      { kind: 'check', body: 'socks' },
      { kind: 'check', body: 'shirts', checked: true },
      { kind: 'text', body: 'ask about the weather' },
    ],
  }, 'From a template')!;
  const st = s.getState();
  assert.equal(st.folders[f.id].title, 'Packing');
  assert.equal(st.folders[f.id].symbol, 'airplane');
  const lines = Object.values(st.blocks).filter((b) => b.folderId === f.id).sort((a, b) => a.position - b.position);
  assert.deepEqual(lines.map((b) => [b.kind, b.body, b.checked]), [['heading', 'Clothes', false], ['check', 'socks', false], ['check', 'shirts', true], ['text', 'ask about the weather', false]]);
  assert.equal(new Set(lines.map((b) => b.id)).size, 4);
  assert.equal(s.undoLabel(), 'From a template');
  s.undo();
  assert.equal(s.getState().folders[f.id], undefined);
  assert.equal(Object.keys(s.getState().blocks).length, 0);
});

test('a folder with no title and no lines is not made', () => {
  const s = createStore(openNodeSql(':memory:'));
  assert.equal(s.createFolderWith({ title: '  ', lines: [] }, 'x'), null);
});

test('a folder made with its lines can go straight into Spaces (ones that exist), in the same undo entry', () => {
  const s = createStore(openNodeSql(':memory:'));
  const sp = s.createSpace('Trips', '#111111')!;
  const f = s.createFolderWith({ title: 'Packing', spaceIds: [sp.id, 'gone'], lines: [{ kind: 'check', body: 'socks' }] }, 'From a template')!;
  assert.deepEqual(s.getState().folderSpaces[f.id], [sp.id]);
  s.undo();
  assert.equal(s.getState().folderSpaces[f.id], undefined);
});

test('an export says the version its rows really have', () => {
  const s = createStore(openNodeSql(':memory:'));
  assert.equal(s.exportAll().version, LATEST);
});
