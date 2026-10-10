import test from 'node:test';
import assert from 'node:assert/strict';
import { backupName, backupsToPrune } from './backups';

test('backup names carry the version and time', () => {
  assert.equal(backupName('budge2.db', 1, 1700000000000), 'budge2.backup-v1-1700000000000.db');
});

test('keeps the three newest backups and nothing else is touched', () => {
  const names = [
    'budge2.db',
    'budge2.db-wal',
    'budge2.backup-v1-100.db',
    'budge2.backup-v1-400.db',
    'budge2.backup-v2-300.db',
    'budge2.backup-v1-200.db',
    'notes.txt',
  ];
  assert.deepEqual(backupsToPrune(names).sort(), ['budge2.backup-v1-100.db']);
  assert.deepEqual(backupsToPrune(names.slice(0, 4)), []);
});
