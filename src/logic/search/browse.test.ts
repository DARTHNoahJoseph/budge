import test from 'node:test';
import assert from 'node:assert/strict';
import { browseTiles } from './browse';

const f = (id: string, completedAt: number | null = null) => ({ id, completedAt });

test('a tile per Space, in the bar’s order, with how many open folders it holds; then Today and Calendar', () => {
  const tiles = browseTiles({
    spaces: { w: { id: 'w', name: 'Work', color: '#111111', position: 2 }, h: { id: 'h', name: 'Health', color: '#222222', position: 1 } },
    folders: { a: f('a'), b: f('b'), c: f('c', 5) },
    folderSpaces: { a: ['h', 'w'], b: ['h'], c: ['h'], gone: ['w'] },
  });
  assert.deepEqual(
    tiles.map((t) => [t.kind, t.id, t.title, t.count ?? null]),
    [
      ['space', 'h', 'Health', 2],
      ['space', 'w', 'Work', 1],
      ['page', 'today', 'Today', null],
      ['page', 'calendar', 'Calendar', null],
    ],
  );
});

test('no Spaces: just the pages', () => {
  assert.deepEqual(browseTiles({ spaces: {}, folders: {}, folderSpaces: {} }).map((t) => t.id), ['today', 'calendar']);
});
