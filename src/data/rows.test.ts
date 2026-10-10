import test from 'node:test';
import assert from 'node:assert/strict';
import { KEYS, rowKey } from './rows';

test('rowKey for composite and single keys', () => {
  assert.deepEqual(KEYS.folder_spaces, ['folder_id', 'space_id']);
  assert.equal(rowKey('folders', { id: 'a', title: 'x' }), 'a');
  assert.equal(rowKey('folder_spaces', { folder_id: 'f', space_id: 's' }), 'f\u0000s');
});
