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
