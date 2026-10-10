import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openNodeSql } from './sqlNode';
import { createStore, UNDO_LIMIT } from './store';
import type { Sql } from './sql';

function clock(start = 1000) {
  let t = start;
  return { now: () => t, set: (v: number) => (t = v) };
}

function tempDb(): string {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'b2-')), 'test.db');
}

test('createFolder shows at once', () => {
  const s = createStore(openNodeSql(':memory:'));
  const f = s.createFolder()!;
  assert.equal(s.getState().folders[f.id].title, '');
  assert.equal(s.getState().folders[f.id].pinned, false);
});

test('updateFolder patches and touches', () => {
  const c = clock(1000);
  const s = createStore(openNodeSql(':memory:'), { now: c.now });
  const f = s.createFolder({ title: 'Gym' })!;
  c.set(2000);
  s.updateFolder(f.id, { title: 'Gym, Tuesdays', pinned: true });
  const got = s.getState().folders[f.id];
  assert.equal(got.title, 'Gym, Tuesdays');
  assert.equal(got.pinned, true);
  assert.equal(got.touchedAt, 2000);
  assert.equal(got.createdAt, 1000);
});

test('deleteFolder hides it', () => {
  const s = createStore(openNodeSql(':memory:'));
  const f = s.createFolder({ title: 'x' })!;
  s.deleteFolder(f.id);
  assert.equal(s.getState().folders[f.id], undefined);
});

test('state reloads from the database', () => {
  const file = tempDb();
  const a = createStore(openNodeSql(file));
  const f = a.createFolder({ title: 'Pasta', color: '#C9962E' })!;
  const b = createStore(openNodeSql(file));
  assert.equal(b.getState().folders[f.id].title, 'Pasta');
  assert.equal(b.getState().folders[f.id].color, '#C9962E');
});

test('undo reverses create, update and delete in order', () => {
  const s = createStore(openNodeSql(':memory:'));
  const f = s.createFolder({ title: 'A' })!;
  s.updateFolder(f.id, { title: 'B' });
  s.deleteFolder(f.id);
  assert.notEqual(s.undo(), null);
  assert.equal(s.getState().folders[f.id].title, 'B');
  assert.notEqual(s.undo(), null);
  assert.equal(s.getState().folders[f.id].title, 'A');
  assert.notEqual(s.undo(), null);
  assert.equal(s.getState().folders[f.id], undefined);
  assert.equal(s.undo(), null);
  assert.equal(s.canUndo(), false);
});

test('undo survives a new store on the same file', () => {
  const file = tempDb();
  const a = createStore(openNodeSql(file));
  const f = a.createFolder({ title: 'Before' })!;
  a.updateFolder(f.id, { title: 'After' });
  const b = createStore(openNodeSql(file));
  assert.equal(b.canUndo(), true);
  assert.notEqual(b.undo(), null);
  assert.equal(b.getState().folders[f.id].title, 'Before');
  const c = createStore(openNodeSql(file));
  assert.equal(c.getState().folders[f.id].title, 'Before');
});

test('a draft survives a new store on the same file', () => {
  const file = tempDb();
  const a = createStore(openNodeSql(file));
  a.setDraft('capture', 'call the gym ab');
  const b = createStore(openNodeSql(file));
  assert.equal(b.getState().drafts['capture'], 'call the gym ab');
  b.clearDraft('capture');
  assert.equal(createStore(openNodeSql(file)).getState().drafts['capture'], undefined);
});

test('kv round-trips', () => {
  const file = tempDb();
  createStore(openNodeSql(file)).setKv('theme', 'black');
  assert.equal(createStore(openNodeSql(file)).getState().kv['theme'], 'black');
});

test('drafts and kv are not undoable', () => {
  const s = createStore(openNodeSql(':memory:'));
  s.setDraft('capture', 'x');
  s.setKv('theme', 'dark');
  assert.equal(s.canUndo(), false);
});

test('rolls back state when the write throws', () => {
  const real = openNodeSql(':memory:');
  let calls = 0;
  let failNext = false;
  const flaky: Sql = {
    ...real,
    transaction: (fn) => {
      calls++;
      if (failNext) throw new Error('disk full');
      real.transaction(fn);
    },
  };
  const errors: Error[] = [];
  const s = createStore(flaky, { onError: (e) => errors.push(e) });
  const f = s.createFolder({ title: 'Kept' })!;
  const before = JSON.stringify(s.getState());
  failNext = true;
  s.updateFolder(f.id, { title: 'Lost' });
  failNext = false;
  assert.equal(JSON.stringify(s.getState()), before);
  assert.equal(errors.length, 1);
  assert.ok(calls > 0);
  // Only the create is undoable: the failed update left no undo entry.
  assert.notEqual(s.undo(), null);
  assert.equal(s.getState().folders[f.id], undefined);
  assert.equal(s.undo(), null);
});

test('undo stack keeps the newest 50', () => {
  const db = openNodeSql(':memory:');
  const c = clock(0);
  const s = createStore(db, { now: c.now });
  const f = s.createFolder({ title: '0' })!;
  // 3 s apart, so title edits don't coalesce into one entry.
  for (let i = 1; i <= UNDO_LIMIT; i++) {
    c.set(i * 3000);
    s.updateFolder(f.id, { title: String(i) });
  }
  assert.equal(UNDO_LIMIT, 50);
  assert.equal(db.get<{ n: number }>('select count(*) as n from undo')?.n, 50);
  for (let i = 0; i < 50; i++) assert.notEqual(s.undo(), null);
  assert.equal(s.undo(), null);
  // The oldest entry (undo the create) fell off; the folder stays at its first title.
  assert.equal(s.getState().folders[f.id].title, '0');
});

test('subscribers hear every change and can unsubscribe', () => {
  const s = createStore(openNodeSql(':memory:'));
  let heard = 0;
  const off = s.subscribe(() => heard++);
  const f = s.createFolder()!;
  s.updateFolder(f.id, { title: 'x' });
  s.setDraft('capture', 'y');
  assert.equal(heard, 3);
  off();
  s.setKv('a', 'b');
  assert.equal(heard, 3);
});

test('getState is stable between changes', () => {
  const s = createStore(openNodeSql(':memory:'));
  assert.equal(s.getState(), s.getState());
});

test('updating a folder that does not exist does nothing', () => {
  const s = createStore(openNodeSql(':memory:'));
  s.updateFolder('nope', { title: 'x' });
  s.deleteFolder('nope');
  assert.equal(s.canUndo(), false);
});

test('createFolder reports a failed write and keeps the draft it would clear', () => {
  const real = openNodeSql(':memory:');
  let fail = false;
  const flaky: Sql = { ...real, transaction: (fn) => { if (fail) throw new Error('disk full'); real.transaction(fn); } };
  const s = createStore(flaky, { onError: () => {} });
  s.setDraft('capture', 'call the gym');
  fail = true;
  assert.equal(s.createFolder({ title: 'call the gym', clearDraft: 'capture' }), null);
  fail = false;
  assert.equal(s.getState().drafts['capture'], 'call the gym');
  assert.deepEqual(s.getState().folders, {});
});

test('createFolder can clear a draft in the same write', () => {
  const file = tempDb();
  const s = createStore(openNodeSql(file));
  s.setDraft('capture', 'pasta');
  const f = s.createFolder({ title: 'pasta', clearDraft: 'capture' })!;
  assert.ok(f);
  const again = createStore(openNodeSql(file));
  assert.equal(again.getState().drafts['capture'], undefined);
  assert.equal(again.getState().folders[f!.id].title, 'pasta');
  // Undo of that create removes the folder; the draft stays cleared (drafts aren't undoable).
  again.undo();
  assert.equal(again.getState().folders[f!.id], undefined);
});

test('a draft that fails to save stays on screen and saves on the next try', () => {
  const file = tempDb();
  const real = openNodeSql(file);
  let fail = false;
  const flaky: Sql = { ...real, transaction: (fn) => { if (fail) throw new Error('disk full'); real.transaction(fn); } };
  const errors: Error[] = [];
  const s = createStore(flaky, { onError: (e) => errors.push(e) });
  fail = true;
  s.setDraft('capture', 'a');
  s.setDraft('capture', 'ab');
  assert.equal(s.getState().drafts['capture'], 'ab');
  assert.equal(errors.length, 2);
  fail = false;
  s.setDraft('capture', 'abc');
  assert.equal(createStore(openNodeSql(file)).getState().drafts['capture'], 'abc');
});

test('an empty draft is cleared, not stored', () => {
  const file = tempDb();
  const s = createStore(openNodeSql(file));
  s.setDraft('capture', 'x');
  s.setDraft('capture', '');
  assert.equal(s.getState().drafts['capture'], undefined);
  assert.equal(createStore(openNodeSql(file)).getState().drafts['capture'], undefined);
});
