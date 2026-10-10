import test from 'node:test';
import assert from 'node:assert/strict';
import { restoreTarget, tabOf } from './restore';

test('reopens the last tab and the open folder', () => {
  assert.deepEqual(restoreTarget({ 'nav.tab': '/today', 'folder.open': 'f1' }, (id) => id === 'f1'), { tab: '/today', folder: 'f1' });
});

test('a folder that is gone is not reopened', () => {
  assert.deepEqual(restoreTarget({ 'nav.tab': '/', 'folder.open': 'gone' }, () => false), { tab: '/', folder: null });
});

test('nothing saved or something odd means Home', () => {
  assert.deepEqual(restoreTarget({}, () => true), { tab: '/', folder: null });
  assert.deepEqual(restoreTarget({ 'nav.tab': '/settings' }, () => true), { tab: '/', folder: null });
});

test('tabOf knows only the three tabs', () => {
  assert.equal(tabOf('/calendar'), '/calendar');
  assert.equal(tabOf('/folder/x'), null);
});
