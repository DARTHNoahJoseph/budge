import test from 'node:test';
import assert from 'node:assert/strict';
import { completedFolders, homeSections } from './order';

type F = { id: string; pinOrder: number | null; touchedAt: number; completedAt: number | null };
const f = (id: string, touchedAt: number, pinOrder: number | null = null, completedAt: number | null = null): F => ({
  id, touchedAt, pinOrder, completedAt,
});
const state = (folders: F[], folderSpaces: Record<string, string[]> = {}, spaces: Record<string, unknown> = { s: {} }) => ({
  folders: Object.fromEntries(folders.map((x) => [x.id, x])),
  folderSpaces,
  spaces,
});
const ids = (xs: F[]) => xs.map((x) => x.id);

test('homeSections pins first in pin order', () => {
  const r = homeSections(state([f('a', 1, 20), f('b', 2, 10), f('c', 3)]), null);
  assert.deepEqual(ids(r.pinned), ['b', 'a']);
  assert.deepEqual(ids(r.rest), ['c']);
});

test('homeSections rest by last touched', () => {
  const r = homeSections(state([f('a', 1), f('b', 3), f('c', 2)]), null);
  assert.deepEqual(ids(r.rest), ['b', 'c', 'a']);
});

test('homeSections hides completed', () => {
  const r = homeSections(state([f('a', 1, null, 5), f('b', 2)]), null);
  assert.deepEqual(ids(r.rest), ['b']);
});

test('homeSections scopes to a space', () => {
  const r = homeSections(state([f('a', 1), f('b', 2)], { a: ['s'] }), 's');
  assert.deepEqual(ids(r.rest), ['a']);
  assert.equal(r.spaceId, 's');
});

test('homeSections falls back to all when the space is gone', () => {
  const r = homeSections(state([f('a', 1), f('b', 2)], { a: ['gone'] }, {}), 'gone');
  assert.deepEqual(ids(r.rest), ['b', 'a']);
  assert.equal(r.spaceId, null);
});

test('completed folders are listed newest first, scoped like the board', () => {
  const s = state([f('a', 1, null, 10), f('b', 2, null, 30), f('c', 3)], { a: ['s'] });
  assert.deepEqual(ids(completedFolders(s, null)), ['b', 'a']);
  assert.deepEqual(ids(completedFolders(s, 's')), ['a']);
});
