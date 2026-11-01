import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openNodeSql } from './sqlNode';
import { CHARACTER } from '../design/palette';
import { createStore } from './store';
import { LATEST, MIGRATIONS, userVersion } from './schema';
import type { Sql } from './sql';

const tempDb = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'b2-')), 'test.db');
function clock(start = 1000) {
  let t = start;
  return { now: () => t, set: (v: number) => (t = v) };
}

function fullFolder(s: ReturnType<typeof createStore>) {
  const f = s.createFolder({ title: 'Gym' })!;
  const sp = s.createSpace('Health', '#3FAE58')!;
  s.setFolderSpaces(f.id, [sp.id]);
  const b = s.addBlock(f.id, 'text')!;
  s.updateBlock(b.id, { body: 'legs on tuesday' });
  s.setSchedule(f.id, { recur: 'weekly', days: [2], date: null, startMinute: 1080, durationMinutes: 60 });
  return { f, sp, b };
}

test('mutate shows changes at once and persists them', () => {
  const file = tempDb();
  const s = createStore(openNodeSql(file));
  const { f, sp, b } = fullFolder(s);
  const again = createStore(openNodeSql(file)).getState();
  assert.equal(again.folders[f.id].title, 'Gym');
  assert.equal(again.blocks[b.id].body, 'legs on tuesday');
  assert.deepEqual(again.folderSpaces[f.id], [sp.id]);
  const sched = Object.values(again.schedules).find((x) => x.folderId === f.id)!;
  assert.deepEqual(sched.days, [2]);
  assert.equal(sched.startMinute, 1080);
  assert.equal(sched.durationMinutes, 60);
});

test('one mutate is one undo entry', () => {
  const s = createStore(openNodeSql(':memory:'));
  const ids = ['a', 'b', 'c'].map((t) => s.createFolder({ title: t })!.id);
  s.deleteFolders(ids);
  assert.equal(Object.keys(s.getState().folders).length, 0);
  assert.equal(s.undo(), 'Deleted 3 folders');
  assert.equal(Object.keys(s.getState().folders).length, 3);
});

test('undo of deleteFolder restores blocks, schedules and space links', () => {
  const file = tempDb();
  const s = createStore(openNodeSql(file));
  const { f, sp, b } = fullFolder(s);
  s.deleteFolder(f.id);
  const gone = s.getState();
  assert.equal(gone.blocks[b.id], undefined);
  assert.equal(gone.folderSpaces[f.id], undefined);
  assert.equal(Object.values(gone.schedules).length, 0);
  assert.equal(s.undo(), 'Deleted folder');
  const back = createStore(openNodeSql(file)).getState();
  assert.equal(back.folders[f.id].title, 'Gym');
  assert.equal(back.blocks[b.id].body, 'legs on tuesday');
  assert.deepEqual(back.folderSpaces[f.id], [sp.id]);
  assert.equal(Object.values(back.schedules).length, 1);
});

test('deleteSpace keeps its folders', () => {
  const s = createStore(openNodeSql(':memory:'));
  const { f, sp } = fullFolder(s);
  s.deleteSpace(sp.id);
  assert.equal(s.getState().spaces[sp.id], undefined);
  assert.equal(s.getState().folders[f.id].title, 'Gym');
  assert.equal(s.getState().folderSpaces[f.id], undefined);
  s.undo();
  assert.deepEqual(s.getState().folderSpaces[f.id], [sp.id]);
});

test('typing coalesces into one undo entry', () => {
  const c = clock(10_000);
  const s = createStore(openNodeSql(':memory:'), { now: c.now });
  const f = s.createFolder()!;
  const b = s.addBlock(f.id, 'text')!;
  for (let i = 1; i <= 5; i++) {
    c.set(10_000 + i * 300);
    s.updateBlock(b.id, { body: 'abcde'.slice(0, i) });
  }
  c.set(20_000);
  s.updateBlock(b.id, { body: 'abcde!' });
  assert.notEqual(s.undo(), null);
  assert.equal(s.getState().blocks[b.id].body, 'abcde');
  assert.notEqual(s.undo(), null);
  assert.equal(s.getState().blocks[b.id].body, '');
});

test('rolls back every table when the write throws', () => {
  const real = openNodeSql(':memory:');
  let fail = false;
  const flaky: Sql = { ...real, transaction: (fn) => { if (fail) throw new Error('disk full'); real.transaction(fn); } };
  const errors: Error[] = [];
  const s = createStore(flaky, { onError: (e) => errors.push(e) });
  const { f } = fullFolder(s);
  const before = JSON.stringify(s.getState());
  fail = true;
  s.deleteFolder(f.id);
  assert.equal(JSON.stringify(s.getState()), before);
  assert.equal(errors.length, 1);
});

test('pins: setPinned puts it on top, movePin reorders', () => {
  const s = createStore(openNodeSql(':memory:'));
  const a = s.createFolder({ title: 'a' })!;
  const b = s.createFolder({ title: 'b' })!;
  s.setPinned(a.id, true);
  s.setPinned(b.id, true);
  const order = () =>
    Object.values(s.getState().folders)
      .filter((f) => f.pinned)
      .sort((x, y) => x.pinOrder! - y.pinOrder!)
      .map((f) => f.title);
  assert.deepEqual(order(), ['b', 'a']);
  s.movePin(b.id, null);
  assert.deepEqual(order(), ['a', 'b']);
  s.setPinned(a.id, false);
  assert.deepEqual(order(), ['b']);
});

test('blocks keep their order through add and move', () => {
  const s = createStore(openNodeSql(':memory:'));
  const f = s.createFolder()!;
  const one = s.addBlock(f.id, 'text')!;
  const three = s.addBlock(f.id, 'text', one.id)!;
  const two = s.addBlock(f.id, 'check', one.id)!;
  const titles = () =>
    Object.values(s.getState().blocks).sort((x, y) => x.position - y.position).map((b) => b.id);
  assert.deepEqual(titles(), [one.id, two.id, three.id]);
  s.moveBlock(three.id, one.id);
  assert.deepEqual(titles(), [three.id, one.id, two.id]);
});

test('captureFolder makes the folder, its spaces and schedule in one undo entry and clears the draft', () => {
  const s = createStore(openNodeSql(':memory:'));
  const sp = s.createSpace('Gym', '#1FA6C9')!;
  s.setDraft('capture', 'lift @Gym tomorrow 6pm');
  const f = s.captureFolder({
    title: 'lift',
    spaceIds: [sp.id],
    schedule: { recur: 'once', days: [], date: '2026-10-11', startMinute: 1080, durationMinutes: null },
    clearDraft: 'capture',
  })!;
  assert.deepEqual(s.getState().folderSpaces[f.id], [sp.id]);
  assert.equal(s.getState().drafts['capture'], undefined);
  assert.equal(s.undo(), 'Caught a thought');
  assert.equal(s.getState().folders[f.id], undefined);
  assert.equal(Object.values(s.getState().schedules).length, 0);
});

test('captureFolder with everything from the full sheet: urgency, habit or task, notes, Spaces — one Undo, both drafts cleared', () => {
  const s = createStore(openNodeSql(':memory:'));
  const sp = s.createSpace('Work', '#1FA6C9')!;
  s.setDraft('capture', 'Quarterly plan');
  s.setDraft('capture.notes', 'goals\n\n  budget  ');
  const f = s.captureFolder({
    title: 'Quarterly plan', spaceIds: [sp.id, sp.id, 'gone'], schedule: null, clearDraft: ['capture', 'capture.notes'],
    gravity: 4, kind: 'task', notes: ['goals', '', '  budget  '],
  })!;
  const st = s.getState();
  assert.equal(st.folders[f.id].gravity, 4);
  assert.equal(st.folders[f.id].color, CHARACTER.hudge);
  assert.equal(st.folders[f.id].kind, 'task');
  assert.deepEqual(st.folderSpaces[f.id], [sp.id], 'once, and never a Space that is gone');
  assert.deepEqual(Object.values(st.blocks).filter((b) => b.folderId === f.id).sort((a, b) => a.position - b.position).map((b) => b.body), ['goals', 'budget']);
  assert.equal(st.drafts['capture'], undefined);
  assert.equal(st.drafts['capture.notes'], undefined);
  assert.equal(s.undo(), 'Caught a thought');
  assert.equal(s.getState().folders[f.id], undefined);
  assert.equal(Object.values(s.getState().blocks).filter((b) => b.folderId === f.id).length, 0);
});

test('captureFolder leaves out an urgency or kind it does not know', () => {
  const s = createStore(openNodeSql(':memory:'));
  const f = s.captureFolder({ title: 'x', spaceIds: [], schedule: null, gravity: 9, kind: 'chore' as never })!;
  assert.equal(s.getState().folders[f.id].gravity, null);
  assert.equal(s.getState().folders[f.id].kind, null);
});

test('a Phase 1 database migrates to the latest with everything intact', () => {
  const file = tempDb();
  const v1 = openNodeSql(file);
  v1.exec(MIGRATIONS[0]);
  v1.exec('PRAGMA user_version = 1');
  v1.run("insert into folders (id, title, pinned, created_at, touched_at) values ('p', 'Pinned', 1, 1, 5)");
  v1.run("insert into folders (id, title, created_at, touched_at, deleted_at) values ('d', 'Gone', 1, 1, 9)");
  v1.run("insert into drafts (key, body, updated_at) values ('capture', 'half a thought', 1)");
  v1.run("insert into kv (key, value) values ('theme', 'black')");
  v1.run(`insert into undo (op) values ('{"t":"delete","id":"p"}')`);
  const db = openNodeSql(file);
  const s = createStore(db);
  assert.equal(userVersion(db), LATEST);
  assert.equal(s.getState().folders['p'].pinned, true);
  assert.equal(s.getState().folders['d'], undefined);
  assert.equal(s.getState().drafts['capture'], 'half a thought');
  assert.equal(s.getState().kv['theme'], 'black');
  assert.equal(s.canUndo(), false);
});

test('a read-only store refuses every mutation and keeps state', () => {
  const file = tempDb();
  const v1 = openNodeSql(file);
  v1.exec(MIGRATIONS[0]);
  v1.exec('PRAGMA user_version = 1');
  v1.run("insert into folders (id, title, created_at, touched_at) values ('k', 'Kept', 1, 1)");
  const real = openNodeSql(file);
  const broken: Sql = { ...real, exec: (sql) => { if (/ALTER TABLE/i.test(sql)) throw new Error('no space'); real.exec(sql); } };
  let readOnly = 0;
  const s = createStore(broken, { onReadOnly: () => readOnly++ });
  assert.equal(readOnly, 1);
  assert.equal(s.isReadOnly(), true);
  assert.equal(userVersion(real), 1);
  assert.equal(s.getState().folders['k'].title, 'Kept');
  assert.equal(s.createFolder({ title: 'x' }), null);
  s.deleteFolder('k');
  assert.equal(s.getState().folders['k'].title, 'Kept');
});

test('undo survives a new store on the same file (Phase 2 entries)', () => {
  const file = tempDb();
  const s = createStore(openNodeSql(file));
  const { f } = fullFolder(s);
  s.deleteFolder(f.id);
  const again = createStore(openNodeSql(file));
  assert.equal(again.undo(), 'Deleted folder');
  assert.equal(again.getState().folders[f.id].title, 'Gym');
});

test('pinning several folders is one undo entry', () => {
  const s = createStore(openNodeSql(':memory:'));
  const a = s.createFolder({ title: 'a' })!;
  const b = s.createFolder({ title: 'b' })!;
  s.pinFolders([a.id, b.id]);
  assert.equal(s.getState().folders[a.id].pinned && s.getState().folders[b.id].pinned, true);
  assert.equal(s.undo(), 'Pinned');
  assert.equal(s.getState().folders[a.id].pinned || s.getState().folders[b.id].pinned, false);
});

test('discarding a blank folder leaves no undo entry', () => {
  const s = createStore(openNodeSql(':memory:'));
  const kept = s.createFolder({ title: 'kept' })!;
  s.updateFolder(kept.id, { symbol: 'star' });
  const blank = s.createFolder()!;
  s.discardFolder(blank.id);
  assert.equal(s.getState().folders[blank.id], undefined);
  // The newest undo is the blank folder's own creation… which is now gone, so undo skips straight past it.
  assert.equal(s.undo(), 'Edited a folder');
  assert.equal(s.getState().folders[blank.id], undefined);
});

test('a toast undoes only the action it announced', () => {
  const s = createStore(openNodeSql(':memory:'));
  const a = s.createFolder({ title: 'a' })!;
  s.deleteFolder(a.id);
  const mark = s.undoMark();
  const b = s.createFolder({ title: 'b' })!;
  assert.equal(s.undo(mark), null);
  assert.equal(s.getState().folders[b.id].title, 'b');
  assert.equal(s.getState().folders[a.id], undefined);
  s.undo();
  assert.equal(s.undo(mark), 'Deleted folder');
  assert.equal(s.getState().folders[a.id].title, 'a');
});

test('discarding a folder that had lines leaves nothing undo can bring back', () => {
  const s = createStore(openNodeSql(':memory:'));
  const keep = s.createFolder({ title: 'keep' })!;
  s.updateFolder(keep.id, { symbol: 'star' });
  const f = s.createFolder()!;
  const b = s.addBlock(f.id, 'text')!;
  s.updateBlock(b.id, { body: 'x' });
  s.updateBlock(b.id, { body: '' });
  s.deleteBlock(b.id);
  s.discardFolder(f.id);
  assert.equal(s.undo(), 'Edited a folder');
  assert.equal(s.getState().folders[f.id], undefined);
  assert.equal(Object.values(s.getState().blocks).length, 0);
});

test('actions report whether they happened', () => {
  const real = openNodeSql(':memory:');
  let fail = false;
  const flaky: Sql = { ...real, transaction: (fn) => { if (fail) throw new Error('disk'); real.transaction(fn); } };
  const s = createStore(flaky, { onError: () => {} });
  const f = s.createFolder({ title: 'a' })!;
  assert.equal(s.deleteFolder('nope'), false);
  fail = true;
  assert.equal(s.deleteFolder(f.id), false);
  fail = false;
  assert.equal(s.deleteFolder(f.id), true);
});

test('a change keeps the identity of everything it did not touch', () => {
  const s = createStore(openNodeSql(':memory:'));
  const a = s.createFolder({ title: 'a' })!;
  const b = s.createFolder({ title: 'b' })!;
  const line = s.addBlock(a.id, 'text')!;
  s.createSpace('Gym', '#1FA6C9');
  const before = s.getState();
  s.updateBlock(line.id, { body: 'hello' });
  const after = s.getState();
  assert.equal(after.folders[b.id], before.folders[b.id]);
  assert.equal(after.spaces, before.spaces);
  assert.equal(after.schedules, before.schedules);
  assert.equal(after.folderSpaces, before.folderSpaces);
  assert.notEqual(after.blocks[line.id], before.blocks[line.id]);
});
