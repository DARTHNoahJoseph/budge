import test from 'node:test';
import assert from 'node:assert/strict';
import { openNodeSql } from './sqlNode';
import { LATEST, migrate, needsBackup, userVersion } from './schema';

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
