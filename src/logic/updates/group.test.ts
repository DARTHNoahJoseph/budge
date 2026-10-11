import test from 'node:test';
import assert from 'node:assert/strict';
import { groupByFolder } from './group';

const u = (id: string, folder?: string) => ({ id, ...(folder ? { about: { id: folder, title: folder.toUpperCase() } } : {}) });

test('a folder’s updates sit together, where its first (most urgent) one was; the order is otherwise kept', () => {
  const out = groupByFolder([u('1', 'gym'), u('2', 'work'), u('3'), u('4', 'gym')]);
  assert.deepEqual(out.map((x) => x.id), ['1', '4', '2', '3']);
});

test('each says how many its folder has, and which of them it is', () => {
  const out = groupByFolder([u('1', 'gym'), u('2', 'work'), u('4', 'gym')]);
  assert.deepEqual(out.map((x) => x.group ?? null), [
    { title: 'GYM', count: 2, index: 0 },
    { title: 'GYM', count: 2, index: 1 },
    null, // alone: nothing to say
  ]);
});
