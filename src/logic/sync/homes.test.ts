import test from 'node:test';
import assert from 'node:assert/strict';
import { nextHomes } from './homes';
import type { SyncState } from './incoming';
import type { Row } from '../../data/rows';

const spA: SyncState['spaces'] = { spA: { server: 'srvA', owner: true, personal: true } };
const link = (folder: string, space: string, live: boolean) => ({
  table: 'folder_spaces',
  key: `${folder}\u0000${space}`,
  row: live ? ({ folder_id: folder, space_id: space } as Row) : null,
});
const homes = (h: Record<string, string>) => new Map(Object.entries(h));
const none = { folders: [], changes: [], departed: [], spaces: {} };

test('a live pulled row in a personal Space sets its home (byRows)', () => {
  const out = nextHomes({ ...none, homes: homes({}), folders: [{ id: 'folder001', space_id: 'srvA' }], spaces: spA, byRows: true });
  assert.deepEqual([...out], [['folder001', 'spA']]);
});

test('an applied folder tombstone removes the home (byRows)', () => {
  const out = nextHomes({ ...none, homes: homes({ folder001: 'spA' }), changes: [{ table: 'folders', key: 'folder001', row: null }], spaces: spA, byRows: true });
  assert.equal(out.has('folder001'), false);
});

test('a tombstone incoming skipped keeps the home', () => {
  // Pulled, but skipped for work still waiting here: incoming makes no change for it, so the home stays.
  const out = nextHomes({
    ...none,
    homes: homes({ folder001: 'spA' }),
    folders: [{ id: 'folder001', space_id: 'srvA', deleted_at: 'x' }],
    spaces: spA,
    byRows: true,
  });
  assert.deepEqual([...out], [['folder001', 'spA']]);
});

test('with it off, a link added sets the home and one taken away clears it', () => {
  const added = nextHomes({ ...none, homes: homes({}), changes: [link('folder001', 'spB', true)], byRows: false });
  assert.deepEqual([...added], [['folder001', 'spB']]);
  const taken = nextHomes({ ...none, homes: homes({ folder001: 'spB' }), changes: [link('folder001', 'spB', false)], byRows: false });
  assert.equal(taken.has('folder001'), false);
});

test('with it on, your own placement taken away leaves the home where the row is', () => {
  const out = nextHomes({ ...none, homes: homes({ folder001: 'spA' }), changes: [link('folder001', 'spA', false)], spaces: spA, byRows: true });
  assert.deepEqual([...out], [['folder001', 'spA']]);
});

test('with it on, a link taken away moves nothing unless the row left or the Space went', () => {
  const left = nextHomes({
    ...none,
    homes: homes({ folder001: 'spA' }),
    changes: [link('folder001', 'spA', false)],
    departed: [{ folder: 'folder001', space: 'spA' }],
    spaces: spA,
    byRows: true,
  });
  assert.equal(left.has('folder001'), false);
  const spaceGone = nextHomes({ ...none, homes: homes({ folder001: 'spA' }), changes: [link('folder001', 'spA', false)], spaces: {}, byRows: true });
  assert.equal(spaceGone.has('folder001'), false);
});

test('the homes passed in are never changed', () => {
  const before = homes({ folder001: 'spA' });
  nextHomes({ ...none, homes: before, changes: [{ table: 'folders', key: 'folder001', row: null }], spaces: spA, byRows: true });
  assert.deepEqual([...before], [['folder001', 'spA']]);
});
