import test from 'node:test';
import assert from 'node:assert/strict';
import { S } from '../../strings';
import type { Summary } from './plan';

const zero: Summary = { folders: 0, done: 0, spacesMatched: 0, spacesMade: 0, schedules: 0, logDays: 0, logFolder: false, skipped: 0, monthly: [], dropped: [] };

test('summary omits zero counts', () => {
  assert.equal(S.budge1.summary({ ...zero, folders: 42, done: 5, schedules: 30 }), '42 folders (5 done)\n30 schedules');
  assert.equal(S.budge1.summary({ ...zero, folders: 3, spacesMatched: 2, spacesMade: 1, logDays: 12, skipped: 3 }), '3 folders\n2 spaces matched, 1 new\n12 days of daily log\n3 already here, skipped');
});

test('summary lists monthly schedules with their next date', () => {
  const out = S.budge1.summary({ ...zero, folders: 1, monthly: [{ title: 'Rent', date: '2026-10-31' }, { title: 'Gym', date: '2026-11-03' }] });
  assert.equal(out, `1 folder\n\n${S.budge1.monthlyNote}\n• Rent — Oct 31\n• Gym — Nov 3`);
});

test('summary lists folders whose schedule could not be read', () => {
  const out = S.budge1.summary({ ...zero, folders: 2, dropped: ['A', 'B'] });
  assert.equal(out, "2 folders\n\nCouldn't read a schedule for: A, B");
});

test('the done toast counts every folder made, the daily log one too, singular or plural', () => {
  assert.equal(S.budge1.done({ ...zero, folders: 1 }), 'Imported 1 folder from Budge 1.');
  assert.equal(S.budge1.done({ ...zero, folders: 2 }), 'Imported 2 folders from Budge 1.');
  assert.equal(S.budge1.done({ ...zero, folders: 2, logDays: 5, logFolder: true }), 'Imported 3 folders from Budge 1.');
  assert.equal(S.budge1.done({ ...zero, logDays: 5, logFolder: true }), 'Imported 1 folder from Budge 1.');
});
