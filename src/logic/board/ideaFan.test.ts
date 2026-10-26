import test from 'node:test';
import assert from 'node:assert/strict';
import { ideaFanOptions } from './ideaFan';

test('an open idea offers Done in the middle of the fan, Open first, Delete last', () => {
  const keys = ideaFanOptions({ pinned: false, completedAt: null }).map((o) => o.key);
  assert.deepEqual(keys, ['open', 'pin', 'done', 'spaces', 'delete']);
});

test('a pinned idea offers Unpin; a finished one offers Not done instead of Done', () => {
  const keys = ideaFanOptions({ pinned: true, completedAt: 1 }).map((o) => o.key);
  assert.deepEqual(keys, ['open', 'unpin', 'undone', 'spaces', 'delete']);
});

test('only Delete is marked as dangerous, and every option has a name and a symbol', () => {
  const opts = ideaFanOptions({ pinned: false, completedAt: null });
  assert.deepEqual(opts.filter((o) => o.danger).map((o) => o.key), ['delete']);
  assert.ok(opts.every((o) => o.label && o.symbol));
  assert.ok(opts.length <= 5); // the fan holds five
});
