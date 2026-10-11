import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openNodeSql } from './sqlNode';
import { createStore } from './store';
import { LATEST, MIGRATIONS, userVersion } from './schema';
import type { ScheduleBlock } from '../logic/types';

const tempDb = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'b2-')), 'test.db');
const NOW = new Date(2026, 9, 10, 9, 30); // Sat 10 Oct 2026

function setup(file = ':memory:') {
  const s = createStore(openNodeSql(file), { now: () => NOW.getTime() });
  const f = s.createFolder({ title: 'Gym' })!;
  s.setSchedule(f.id, { recur: 'weekly', days: [6], date: null, startMinute: 1080, durationMinutes: 60 });
  const sched = Object.values(s.getState().schedules)[0];
  // The generated occurrence for today, as expandSchedules would produce it.
  const block: ScheduleBlock = {
    id: `${sched.id}@2026-10-10`, goalId: f.id, scheduleId: sched.id, date: '2026-10-10',
    startMinute: 1080, durationMinutes: 60, origin: 'user', status: 'pending', completedAt: null,
  };
  return { s, f, block };
}

test('checking in done stores the occurrence', () => {
  const { s, block } = setup();
  assert.equal(s.checkIn(block, 'done', NOW), true);
  const o = s.getState().occurrences[block.id];
  assert.equal(o.status, 'done');
  assert.ok(o.completedAt);
});

test('postpone stores the miss and the moved block in one undo entry', () => {
  const { s, block } = setup();
  assert.equal(s.checkIn(block, 'postpone', NOW, 'tomorrow'), true);
  const all = Object.values(s.getState().occurrences);
  assert.equal(all.length, 2);
  const miss = s.getState().occurrences[block.id];
  assert.equal(miss.status, 'missed');
  assert.equal(miss.recoveryChoice, 'tomorrow');
  const moved = all.find((o) => o.id !== block.id)!;
  assert.equal(moved.date, '2026-10-11');
  assert.equal(moved.status, 'pending');
  assert.equal(moved.scheduleId, undefined);
  assert.equal(s.undo(), 'Moved');
  assert.equal(Object.values(s.getState().occurrences).length, 0);
});

test('undo of a recovery removes the moved block and the decision', () => {
  const { s, block } = setup();
  s.checkIn(block, 'missed', NOW);
  const missed = s.getState().occurrences[block.id];
  assert.equal(s.recover(missed, 'this-week', NOW), true);
  assert.equal(Object.values(s.getState().occurrences).length, 2);
  assert.equal(s.undo(), 'Moved');
  assert.equal(Object.values(s.getState().occurrences).length, 1);
  assert.equal(s.getState().occurrences[block.id].recoveryChoice, undefined);
  assert.equal(s.getState().occurrences[block.id].status, 'missed');
});

test('skip records the decision and adds nothing', () => {
  const { s, block } = setup();
  s.checkIn(block, 'missed', NOW);
  s.recover(s.getState().occurrences[block.id], 'skip', NOW);
  assert.equal(Object.values(s.getState().occurrences).length, 1);
  assert.equal(s.getState().occurrences[block.id].recoveryChoice, 'skip');
});

test('deleting a folder takes its occurrences, undo brings them back', () => {
  const { s, f, block } = setup();
  s.checkIn(block, 'done', NOW);
  s.deleteFolder(f.id);
  assert.equal(Object.values(s.getState().occurrences).length, 0);
  s.undo();
  assert.equal(s.getState().occurrences[block.id].status, 'done');
});

test('setTravel stores user-stated minutes on the schedule', () => {
  const { s, f } = setup();
  assert.equal(s.setTravel(f.id, 25), true);
  const sched = Object.values(s.getState().schedules)[0];
  assert.equal(sched.travelMinutes, 25);
  assert.equal(s.setTravel(f.id, null), true);
  assert.equal(Object.values(s.getState().schedules)[0].travelMinutes, null);
});

test('a v2 database migrates to the latest with everything intact', () => {
  const file = tempDb();
  const v = openNodeSql(file);
  v.exec(MIGRATIONS[0]);
  v.exec(MIGRATIONS[1]);
  v.exec('PRAGMA user_version = 2');
  v.run("insert into folders (id, title, created_at, touched_at) values ('k', 'Kept', 1, 1)");
  v.run("insert into schedules (id, folder_id, recur, days, start_minute, duration_minutes) values ('s', 'k', 'weekly', '1,3', 420, 60)");
  const db = openNodeSql(file);
  const s = createStore(db);
  assert.equal(userVersion(db), LATEST);
  assert.equal(s.getState().folders['k'].title, 'Kept');
  assert.deepEqual(s.getState().schedules['s'].days, [1, 3]);
  assert.deepEqual(s.getState().occurrences, {});
});

test('a moved session starts fresh: Not today on it asks again what happens', () => {
  const { s, block } = setup();
  s.checkIn(block, 'postpone', NOW, 'tomorrow');
  const moved = Object.values(s.getState().occurrences).find((o) => o.id !== block.id)!;
  assert.equal(moved.recoveryChoice, undefined);
  const SUN = new Date(2026, 9, 11, 9, 30);
  s.checkIn(moved, 'missed', SUN);
  const after = s.getState().occurrences[moved.id];
  assert.equal(after.status, 'missed');
  assert.equal(after.recoveryChoice, undefined);
});

test('the store refuses check-ins on a point that has already moved on', () => {
  const { s, block } = setup();
  s.checkIn(block, 'done', NOW);
  const done = s.getState().occurrences[block.id];
  assert.equal(s.checkIn(block, 'postpone', NOW, 'tomorrow'), false);
  assert.equal(s.getState().occurrences[block.id], done);
  assert.equal(s.recover(done, 'tomorrow', NOW), false);
});

test('a recovery decision can only be made once', () => {
  const { s, block } = setup();
  s.checkIn(block, 'missed', NOW);
  const missed = s.getState().occurrences[block.id];
  assert.equal(s.recover(missed, 'tomorrow', NOW), true);
  assert.equal(s.recover(missed, 'tomorrow', NOW), false);
  assert.equal(Object.values(s.getState().occurrences).length, 2);
});
