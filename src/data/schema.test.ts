import test from 'node:test';
import assert from 'node:assert/strict';
import { openNodeSql } from './sqlNode';
import { LATEST, MIGRATIONS, migrate, needsBackup, userVersion } from './schema';
import { CHARACTER } from '../design/palette';

const TABLES = ['spaces', 'folders', 'folder_spaces', 'blocks', 'schedules', 'occurrences', 'drafts', 'kv', 'undo'];

test('a fresh database migrates to LATEST', () => {
  const db = openNodeSql(':memory:');
  assert.deepEqual(migrate(db), { from: 0, to: LATEST });
  assert.equal(userVersion(db), LATEST);
});

test('all spec tables exist', () => {
  const db = openNodeSql(':memory:');
  migrate(db);
  const names = db.all<{ name: string }>("select name from sqlite_master where type = 'table'").map((r) => r.name);
  for (const t of TABLES) assert.ok(names.includes(t), t);
});

test('migrating twice is a no-op', () => {
  const db = openNodeSql(':memory:');
  migrate(db);
  assert.deepEqual(migrate(db), { from: LATEST, to: LATEST });
});

test('block kinds and check-in choices are checked', () => {
  const db = openNodeSql(':memory:');
  migrate(db);
  assert.throws(() => db.run("insert into blocks (id, folder_id, kind, position) values ('b', 'f', 'video', 1)"));
  assert.throws(() => db.run("insert into checkins (id, schedule_id, date, choice, at) values ('c', 's', '2026-10-09', 'skipped', 1)"));
});

test('a failed transaction leaves nothing behind', () => {
  const db = openNodeSql(':memory:');
  migrate(db);
  assert.throws(() =>
    db.transaction(() => {
      db.run("insert into kv (key, value) values ('a', '1')");
      throw new Error('boom');
    }),
  );
  assert.equal(db.get<{ n: number }>('select count(*) as n from kv')?.n, 0);
});

test('needsBackup only for an older, non-empty database', () => {
  assert.equal(needsBackup(0), false);
  assert.equal(needsBackup(LATEST), false);
  assert.equal(needsBackup(LATEST + 1), false);
  assert.equal(needsBackup(LATEST - 1), LATEST > 1);
});

test('6 — Budge 1 folders get the urgency their character color meant, once, and nothing else changes', () => {
  const db = openNodeSql(':memory:');
  for (let v = 1; v <= 5; v++) db.exec(MIGRATIONS[v - 1]);
  db.exec('PRAGMA user_version = 5');
  const put = (id: string, color: string | null, gravity: number | null) =>
    db.run('insert into folders (id, title, color, gravity, pinned, created_at, touched_at) values (?, ?, ?, ?, 0, 1, 1)', [id, id, color, gravity]);
  put('b1:nudge', '#C9962E', null);
  put('b1:mudge', '#3FAE58', null);
  put('b1:budge', '#1E8F76', null);
  put('b1:hudge', '#1FA6C9', null);
  put('b1:judge', '#C9453A', null);
  put('b1:chosen', '#C9453A', 2); // urgency someone set themselves stays
  put('b1:violet', '#8B5FD1', null); // not one of the five
  put('b1:daylogs', null, null);
  put('mine', '#C9453A', null); // made in Budge 2: its color is only a color (until Storage 7's one urgency)
  db.exec(MIGRATIONS[5]);
  const g = Object.fromEntries(db.all<{ id: string; gravity: number | null }>('select id, gravity from folders').map((r) => [r.id, r.gravity]));
  assert.deepEqual(g, {
    'b1:nudge': 1, 'b1:mudge': 2, 'b1:budge': 3, 'b1:hudge': 4, 'b1:judge': 5,
    'b1:chosen': 2, 'b1:violet': null, 'b1:daylogs': null, mine: null,
  });
});

test('6 — its colors are the five characters’ colors, in urgency order', () => {
  const order = [CHARACTER.nudge, CHARACTER.mudge, CHARACTER.budge, CHARACTER.hudge, CHARACTER.judge];
  order.forEach((hex, i) => assert.ok(MIGRATIONS[5].includes(`WHEN '${hex.toUpperCase()}' THEN ${i + 1}`), hex));
});

test('storage 7: urgency and color become one', () => {
  const db = openNodeSql(':memory:');
  for (let v = 1; v <= 6; v++) db.exec(MIGRATIONS[v - 1]);
  db.exec('PRAGMA user_version = 6');
  const put = (id: string, color: string | null, gravity: number | null) =>
    db.run('insert into folders (id, title, color, gravity, pinned, created_at, touched_at) values (?, ?, ?, ?, 0, 1, 1)', [id, id, color, gravity]);
  put('mudge', '#3fae58', null); // a character color, no urgency → that urgency (and its color as written in CHARACTER)
  put('hudge-violet', '#8B5FD1', 4); // an urgency → its character color
  put('judge-none', null, 5);
  put('violet', '#8B5FD1', null); // no urgency, not a character color → no color
  put('plain', null, null);
  db.run("insert into blocks (id, folder_id, kind, body, checked, position) values ('b', 'plain', 'text', 'x', 0, 1)");
  migrate(db);
  const rows = Object.fromEntries(
    db.all<{ id: string; color: string | null; gravity: number | null; kind: string | null; notes_custom: number }>('select * from folders').map((r) => [r.id, r]),
  );
  const cg = (id: string) => [rows[id].color, rows[id].gravity];
  assert.deepEqual(cg('mudge'), [CHARACTER.mudge, 2]);
  assert.deepEqual(cg('hudge-violet'), [CHARACTER.hudge, 4]);
  assert.deepEqual(cg('judge-none'), [CHARACTER.judge, 5]);
  assert.deepEqual(cg('violet'), [null, null]);
  assert.deepEqual(cg('plain'), [null, null]);
  assert.equal(rows.plain.kind, null);
  assert.equal(rows.plain.notes_custom, 0);
  const b = db.get<{ created_at: number | null; edited_at: number | null; pinned: number }>("select * from blocks where id = 'b'")!;
  assert.deepEqual([b.created_at, b.edited_at, b.pinned], [null, null, 0]);
});

test('storage 7 guard: its colors are the five characters’ colors, in urgency order', () => {
  const order = [CHARACTER.nudge, CHARACTER.mudge, CHARACTER.budge, CHARACTER.hudge, CHARACTER.judge];
  order.forEach((hex, i) => {
    assert.ok(MIGRATIONS[6].includes(`WHEN '${hex.toUpperCase()}' THEN ${i + 1}`), hex);
    assert.ok(MIGRATIONS[6].includes(`WHEN ${i + 1} THEN '${hex.toUpperCase()}'`), hex);
  });
});

test('storage 8: schedules get a block_id, empty for the ones already there', () => {
  const db = openNodeSql(':memory:');
  for (let v = 1; v <= 7; v++) db.exec(MIGRATIONS[v - 1]);
  db.exec('PRAGMA user_version = 7');
  db.run("insert into schedules (id, folder_id, recur, days) values ('s', 'f', 'weekly', '1')");
  migrate(db);
  assert.equal(userVersion(db), 8);
  assert.equal(db.get<{ block_id: string | null }>("select block_id from schedules where id = 's'")!.block_id, null);
  db.run("insert into schedules (id, folder_id, recur, date, block_id) values ('t', 'f', 'once', '2026-10-24', 'b')");
  assert.equal(db.get<{ block_id: string | null }>("select block_id from schedules where id = 't'")!.block_id, 'b');
});
