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
