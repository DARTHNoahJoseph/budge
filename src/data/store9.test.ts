import test from 'node:test';
import assert from 'node:assert/strict';
import { openNodeSql } from './sqlNode';
import { createStore } from './store';
import { syncHook } from '../sync/engine';
import { LATEST, MIGRATIONS } from './schema';

/** A store whose shared Spaces are `shared` (sync state lives with the engine; here it's just a set). */
function sharedStore(shared: Map<string, string>, db = openNodeSql(':memory:')) {
  return createStore(db, { outgoing: syncHook(() => shared) });
}

test('editing a shared folder queues it for the server; a private one queues nothing', () => {
  const shared = new Map<string, string>();
  const s = sharedStore(shared);
  const home = s.createSpace('Home', '#111111')!;
  const work = s.createSpace('Work', '#222222')!;
  shared.set(home.id, 'srv-' + home.id);
  const f = s.createFolder({ title: 'Groceries' })!;
  const p = s.createFolder({ title: 'Payroll' })!;
  s.addToSpace([p.id], work.id);
  assert.deepEqual(s.pendingPushes(10), [], 'nothing shared yet');
  s.addToSpace([f.id], home.id);
  const b = s.addBlock(f.id, 'check')!;
  s.updateBlock(b.id, { body: 'Milk' });
  s.addBlock(p.id, 'text');
  const q = s.pendingPushes(20);
  // (A new or edited line also touches its folder, so the folder goes too.)
  assert.ok(q.every((x) => x.spaceId === home.id && (x.id === f.id || x.id === b.id)), 'only the shared folder and its line');
  assert.deepEqual(q.filter((x) => x.table === 'blocks').map((x) => x.row!.body), ['', 'Milk']);
  assert.equal(q[0].table, 'folders');
  assert.equal(q[0].row!.pinned, undefined, 'pins stay on the phone');
});

test('undo is sent too (it is a change like any other)', () => {
  const shared = new Map<string, string>();
  const s = sharedStore(shared);
  const home = s.createSpace('Home', '#111111')!;
  shared.set(home.id, 'srv-' + home.id);
  const f = s.createFolder({ title: 'Groceries' })!;
  s.addToSpace([f.id], home.id);
  const b = s.addBlock(f.id, 'check')!;
  s.donePushes(Number.MAX_SAFE_INTEGER);
  s.undo();
  const q = s.pendingPushes(10);
  assert.deepEqual(q.filter((x) => x.table === 'blocks').map((x) => [x.id, x.row]), [[b.id, null]]);
});

test('Undo leaves no idea in a Space that isn’t there: one it takes away, or one a pull has', () => {
  const db = openNodeSql(':memory:');
  const s = sharedStore(new Map(), db);
  const links = () => [Object.values(s.getState().folderSpaces).flat(), db.all<{ space_id: string }>('select space_id from folder_spaces').map((r) => r.space_id)];
  const x = s.createFolder({ title: 'Trip' })!;
  const made = s.createSpace('New', '#111111')!;
  s.applyRemote([{ table: 'folder_spaces', key: `${x.id}\u0000${made.id}`, row: { folder_id: x.id, space_id: made.id } }]);
  assert.deepEqual(links(), [[made.id], [made.id]]);
  assert.equal(s.undo(), 'Made a space');
  assert.deepEqual([s.getState().spaces, ...links()], [{}, [], []]);
  // Taken out of a Space that then goes; and out of one that stays.
  for (const goes of [true, false]) {
    const home = s.createSpace('Home', '#222222')!;
    s.setFolderSpaces(x.id, [home.id]);
    s.setFolderSpaces(x.id, []);
    if (goes) s.applyRemote([{ table: 'spaces', key: home.id, row: null }]);
    assert.equal(s.undo(), 'Changed spaces');
    assert.deepEqual(links(), goes ? [[], []] : [[home.id], [home.id]]);
  }
  // A Space deleted, and had back, has its ideas.
  const [home] = Object.values(s.getState().spaces);
  s.deleteSpace(home.id);
  s.undo();
  assert.deepEqual(links(), [[home.id], [home.id]]);
});

test('the server’s changes show at once, aren’t undoable, and aren’t sent back', () => {
  const s = sharedStore(new Map([['home', 'srv-home']]));
  const ok = s.applyRemote(
    [
      { table: 'spaces', key: 'home', row: { id: 'home', name: 'Home', color: '#111111', position: 1, symbol: null } },
      { table: 'folders', key: 'f1', row: { id: 'f1', title: 'From Sam', color: null, symbol: null, gravity: null, pinned: 0, pin_order: null, created_at: 1, touched_at: 1, completed_at: null, deleted_at: null } },
      { table: 'folder_spaces', key: 'f1\u0000home', row: { folder_id: 'f1', space_id: 'home' } },
    ],
    { 'sync.v1': '{"cursor":"7"}' },
  );
  assert.equal(ok, true);
  const st = s.getState();
  assert.equal(st.folders.f1.title, 'From Sam');
  assert.deepEqual(st.folderSpaces.f1, ['home']);
  assert.equal(st.kv['sync.v1'], '{"cursor":"7"}');
  assert.equal(s.canUndo(), false);
  assert.deepEqual(s.pendingPushes(10), []);
});

test('an idea whose id shows another copy after a pull: Undo keeps nothing of it, what was for the old one isn’t sent, and a note half written goes along', () => {
  const shared = new Map<string, string>();
  const db = openNodeSql(':memory:');
  const s = sharedStore(shared, db);
  const home = s.createSpace('Home', '#111111')!;
  const attic = s.createSpace('Attic', '#222222')!;
  shared.set(home.id, 'srv-home');
  const [swap, other] = ['Trip', 'Car'].map((title) => s.createFolder({ title })!.id);
  s.addToSpace([swap, other], home.id);
  const [line, his] = [swap, other].map((f) => s.addBlock(f, 'text')!.id);
  s.setSchedule(swap, { recur: 'weekly', days: [1], date: null, startMinute: 900, durationMinutes: 30 });
  db.run('delete from undo');
  const fresh = createStore(db, { outgoing: syncHook(() => shared) });
  // One step on each kind of thing in the idea, and two on the other one.
  fresh.updateFolder(other, { title: 'Our car' });
  fresh.updateFolder(swap, { title: 'Trip to Rome' });
  fresh.updateBlock(line, { body: 'book' });
  fresh.updateSchedule(swap, { startMinute: 930 }, Object.keys(fresh.getState().schedules)[0]);
  fresh.addToSpace([swap], attic.id);
  fresh.deleteBlock(line);
  fresh.updateBlock(his, { body: 'wash it' });
  fresh.setDraft(`note:${swap}`, 'half a note');
  fresh.setDraft(`note:${other}`, 'and another');
  const queued = fresh.pendingPushes(100);
  const drop = queued.filter((p) => p.id === swap || p.id === line).map((p) => p.seq);
  assert.ok(drop.length > 1 && drop.length < queued.length);
  assert.ok(fresh.applyRemote([], undefined, undefined, [], { drop, swapped: new Set([swap]), became: new Map([[swap, 'mine']]), lines: new Map() }));
  for (const st of [fresh, createStore(db, { outgoing: syncHook(() => shared) })]) {
    assert.deepEqual(st.pendingPushes(100).map((p) => p.seq), queued.map((p) => p.seq).filter((q) => !drop.includes(q)));
    assert.deepEqual(st.getState().drafts, { 'note:mine': 'half a note', [`note:${other}`]: 'and another' });
  }
  // Only the other idea's two steps are left to take back.
  while (fresh.canUndo()) fresh.undo();
  const st = fresh.getState();
  assert.deepEqual([st.folders[other].title, st.blocks[his].body], ['Car', '']);
  assert.deepEqual([st.folders[swap].title, st.blocks[line], st.folderSpaces[swap].includes(attic.id), Object.values(st.schedules)[0].startMinute], ['Trip to Rome', undefined, true, 930]);
});

test('what’s held on screen when an idea’s id comes to show another copy goes on being the one it was, under its new ids', () => {
  const db = openNodeSql(':memory:');
  const s = createStore(db, {});
  const trip = s.createFolder({ title: 'Trip' })!.id;
  const [a, b] = [s.addBlock(trip, 'text')!.id, s.addBlock(trip, 'text')!.id];
  const early = s.follow();
  let told = 0;
  s.subscribe(() => told++);
  const swap = (became: [string, string][], lines: [string, string][]) => ({ drop: [], swapped: new Set([trip]), became: new Map(became), lines: new Map(lines) });
  assert.ok(s.applyRemote([], undefined, undefined, [], swap([[trip, 'trip2']], [[a, 'a2'], [b, 'b2']])));
  assert.deepEqual([trip, a, b].map(early.now), ['trip2', 'a2', 'b2']);
  // With no new ids, it’s gone, and so are its lines; the screen hears of it though nothing else has changed.
  const later = s.follow();
  const before = told;
  assert.ok(s.applyRemote([], undefined, undefined, [], swap([], [])));
  assert.deepEqual([[trip, a].map(later.now), early.now(trip), told > before], [[null, null], 'trip2', true]);
  // A pull that couldn't be saved changed nothing.
  const kept = s.follow();
  db.run('create trigger full before insert on kv begin select raise(abort, \'full\'); end');
  let last = '';
  s.subscribe(() => (last = String(kept.now(trip))));
  assert.equal(s.applyRemote([], { x: '1' }, undefined, [], swap([], [])), false);
  assert.deepEqual([kept.now(trip), last], [trip, trip]); // (and the screen's been told so)
});

test('done pushes leave the queue; the rest wait, in order', () => {
  const shared = new Map<string, string>();
  const s = sharedStore(shared);
  const home = s.createSpace('Home', '#111111')!;
  shared.set(home.id, 'srv-' + home.id);
  const f = s.createFolder({ title: 'A' })!;
  s.addToSpace([f.id], home.id);
  s.addBlock(f.id, 'text');
  s.addBlock(f.id, 'text');
  const [first, ...rest] = s.pendingPushes(10);
  s.donePushes(first.seq);
  assert.deepEqual(s.pendingPushes(10).map((x) => x.seq), rest.map((x) => x.seq));
});

test('sync state is never exported; an import empties the queue and pulls shared Spaces again from the start', () => {
  const shared = new Map<string, string>();
  const s = sharedStore(shared);
  const home = s.createSpace('Home', '#111111')!;
  shared.set(home.id, 'srv-' + home.id);
  const f = s.createFolder({ title: 'A' })!;
  s.addToSpace([f.id], home.id);
  s.applyRemote([], { 'sync.v1': '{"cursor":"9"}' });
  const file = s.exportAll();
  assert.equal(file.tables.kv.some((r) => String(r.key).startsWith('sync.')), false);
  // A file that somehow carries sync state doesn't bring it in.
  file.tables.kv.push({ key: 'sync.v1', value: '{"cursor":"999"}' });
  assert.deepEqual(s.importAll(file), { ok: true });
  assert.deepEqual(s.pendingPushes(10), []);
  // Shared Spaces stay linked through an import; the next pull starts over and brings them back whole.
  assert.equal(s.getState().kv['sync.v1'], '{"cursor":"0"}');
  s.addBlock(f.id, 'text');
  assert.ok(s.pendingPushes(10).length > 0);
  s.deleteEverything();
  assert.deepEqual(s.pendingPushes(10), []);
});

test('a version-4 phone migrates to 5 keeping everything; points can carry who they’re assigned to', () => {
  const db = openNodeSql(':memory:');
  db.transaction(() => {
    for (let v = 1; v <= 4; v++) db.exec(MIGRATIONS[v - 1]);
    db.exec('PRAGMA user_version = 4');
  });
  db.run("insert into folders (id, title, created_at, touched_at) values ('f1', 'Kept', 1, 1)");
  db.run("insert into schedules (id, folder_id, recur) values ('s1', 'f1', 'weekly')");
  const s = createStore(db);
  assert.ok(LATEST >= 5);
  assert.equal(s.getState().folders.f1.title, 'Kept');
  db.run("update schedules set assigned_to = 'u1' where id = 's1'");
  assert.equal(db.get<{ a: string }>("select assigned_to as a from schedules where id = 's1'")!.a, 'u1');
});

test('changing a point’s time keeps who it’s assigned to (nothing sends “unassigned” by accident)', () => {
  const shared = new Map<string, string>();
  const s = sharedStore(shared);
  const home = s.createSpace('Home', '#111111')!;
  shared.set(home.id, 'srv-home');
  const f = s.createFolder({ title: 'Pick up the kids' })!;
  s.addToSpace([f.id], home.id);
  s.setSchedule(f.id, { recur: 'weekly', days: [1], date: null, startMinute: 900, durationMinutes: 30 });
  const sid = Object.keys(s.getState().schedules)[0];
  const row = s.syncView().get('schedules', sid)!;
  s.applyRemote([{ table: 'schedules', key: sid, row: { ...row, assigned_to: 'u-sam' } }]);
  assert.equal(s.getState().schedules[sid].assignedTo, 'u-sam');
  s.donePushes(Number.MAX_SAFE_INTEGER);
  s.updateSchedule(f.id, { startMinute: 930 }, sid);
  assert.equal(s.syncView().get('schedules', sid)!.assigned_to, 'u-sam');
  assert.deepEqual(s.pendingPushes(10).filter((p) => p.table === 'schedules').map((p) => p.row), [{ start_minute: 930 }]);
});
