import test from 'node:test';
import assert from 'node:assert/strict';
import { completedFolders, homeSections, parseHomeView, tuckedFolders } from './order';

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

type G = F & { title: string; createdAt: number; color: string | null };
const g = (id: string, title: string, touchedAt: number, createdAt: number, color: string | null = null, pinOrder: number | null = null): G => ({
  id, title, touchedAt, createdAt, color, pinOrder, completedAt: null,
});

test('Home can be ordered by most urgent (default), newest made, or A–Z; pins keep their own order', () => {
  const st = state([g('a', 'banana', 30, 1), g('b', 'Apple', 10, 3), g('c', 'cherry', 20, 2), g('p', 'pin', 1, 1, null, 5)] as never) as never;
  assert.deepEqual(ids(homeSections(st, null).rest), ['a', 'c', 'b']);
  assert.deepEqual(ids(homeSections(st, null, { sort: 'created', color: null }).rest), ['b', 'c', 'a']);
  assert.deepEqual(ids(homeSections(st, null, { sort: 'title', color: null }).rest), ['b', 'a', 'c']);
  assert.deepEqual(ids(homeSections(st, null, { sort: 'title', color: null }).pinned), ['p']);
});

test('an urgency filters Home (pins, the rest and Completed) by gravity, together with the Space', () => {
  const NUDGE = '#C9962E';
  const MUDGE = '#3FAE58';
  // Filtering is by gravity: a folder's stored color doesn't matter (an old violet, or a lower-case hex).
  const st = state(
    [
      { ...g('a', 'a', 3, 1, '#8B5FD1'), gravity: 1 },
      { ...g('b', 'b', 2, 1, MUDGE), gravity: 2 },
      { ...g('c', 'c', 1, 1, NUDGE.toLowerCase(), 1), gravity: 1 },
      { ...g('d', 'd', 1, 1, NUDGE), gravity: 1, completedAt: 9 },
      { ...g('e', 'e', 1, 1, NUDGE), gravity: null },
    ] as never,
    { a: ['s'], c: ['s'], d: ['s'] },
  ) as never;
  const r = homeSections(st, null, { sort: 'recent', color: NUDGE });
  assert.deepEqual([ids(r.pinned), ids(r.rest)], [['c'], ['a']]);
  const both = homeSections(st, 's', { sort: 'recent', color: MUDGE });
  assert.deepEqual([ids(both.pinned), ids(both.rest)], [[], []]);
  assert.deepEqual(ids(completedFolders(st, 's', NUDGE)), ['d']);
  assert.deepEqual(ids(completedFolders(st, 's', MUDGE)), []);
  // A filter that isn't one of the five urgencies matches nothing (never the folders with no urgency).
  assert.deepEqual(ids(homeSections(st, null, { sort: 'recent', color: '#F00' }).rest), []);
});

test('Home view prefs: read safely, defaults when missing or odd', () => {
  assert.deepEqual(parseHomeView(undefined), { sort: 'urgent', color: null });
  assert.deepEqual(parseHomeView('{"sort":"title","color":"#F00"}'), { sort: 'title', color: '#F00' });
  assert.deepEqual(parseHomeView('{"sort":"nope","color":5}'), { sort: 'urgent', color: null });
  assert.deepEqual(parseHomeView('garbage'), { sort: 'urgent', color: null });
});

test('Home is ordered most urgent first by default: Judge to Nudge, unset last, ties by last touched; pins keep their order', () => {
  const u = (id: string, gravity: number | null, touchedAt: number, pinOrder: number | null = null) =>
    ({ ...f(id, touchedAt, pinOrder), gravity });
  const st = state([u('nudge', 1, 50), u('none', null, 99), u('judge', 5, 1), u('hudge-old', 4, 2), u('hudge-new', 4, 9), u('pin', 1, 1, 5)] as never) as never;
  assert.deepEqual(ids(homeSections(st, null).rest), ['judge', 'hudge-new', 'hudge-old', 'nudge', 'none']);
  assert.deepEqual(ids(homeSections(st, null).pinned), ['pin']);
  assert.deepEqual(ids(homeSections(st, null, { sort: 'recent', color: null }).rest), ['none', 'nudge', 'hudge-new', 'hudge-old', 'judge']);
});

test('the Home view defaults to most urgent, and keeps an order someone chose', () => {
  assert.equal(parseHomeView(undefined).sort, 'urgent');
  assert.equal(parseHomeView('{"sort":"recent"}').sort, 'recent');
  assert.equal(parseHomeView('{"sort":"urgent"}').sort, 'urgent');
  assert.equal(parseHomeView('not json').sort, 'urgent');
});

test('tucked-away ideas leave the board (pinned or not) and are listed on their own, scoped like the board', () => {
  const s = state([f('a', 1, 10), f('b', 2), f('c', 3), f('d', 4, null, 9)], { b: ['s'] });
  const tucked = new Set(['a', 'b', 'd']);
  const r = homeSections(s, null, undefined, tucked);
  assert.deepEqual(ids(r.pinned), []);
  assert.deepEqual(ids(r.rest), ['c']);
  assert.deepEqual(ids(tuckedFolders(s, null, tucked, { sort: 'recent', color: null })), ['b', 'a'], 'a finished idea stays in Completed');
  assert.deepEqual(ids(tuckedFolders(s, 's', tucked)), ['b']);
});

test('in Urgency order, your own order decides within an urgency (unplaced first), never across urgencies', () => {
  const g = (id: string, gravity: number, touchedAt: number) => ({ id, touchedAt, pinOrder: null, completedAt: null, gravity });
  const s = { folders: Object.fromEntries([g('a', 3, 1), g('b', 3, 2), g('c', 3, 3), g('n', 1, 9), g('j', 5, 0)].map((x) => [x.id, x])), folderSpaces: {}, spaces: {} };
  const rank = new Map([['a', 0], ['c', 1], ['n', 2]]);
  assert.deepEqual(homeSections(s, null, undefined, undefined, rank).rest.map((x) => x.id), ['j', 'b', 'a', 'c', 'n']);
  assert.deepEqual(homeSections(s, null, { sort: 'recent', color: null }, undefined, rank).rest.map((x) => x.id), ['n', 'c', 'b', 'a', 'j']);
});
