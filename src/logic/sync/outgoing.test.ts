import test from 'node:test';
import assert from 'node:assert/strict';
import { homeSpace, outgoing, serverRow, type View } from './outgoing';
import type { Row, Table } from '../../data/rows';

/** A tiny phone: rows by table, and folder → Spaces. */
function view(rows: Partial<Record<Table, Row[]>>, folderSpaces: Record<string, string[]>): View {
  return {
    get: (t, id) => rows[t]?.find((r) => r.id === id) ?? null,
    spacesOf: (f) => folderSpaces[f] ?? [],
    childrenOf: (f) =>
      (['blocks', 'schedules', 'occurrences'] as const).flatMap((t) => (rows[t] ?? []).filter((r) => r.folder_id === f).map((row) => ({ table: t, row }))),
  };
}
const folder = (id: string, title = id): Row => ({ id, title, pinned: 1, pin_order: 3, created_at: 1, touched_at: 1 });
const block = (id: string, folder_id: string, body = id): Row => ({ id, folder_id, kind: 'check', body, checked: 0, position: 1 });
const shared = new Set(['home', 'trip']);

test('a folder lives in the first of its shared Spaces; private Spaces don’t count', () => {
  assert.equal(homeSpace(['work', 'trip', 'home'], shared), 'home');
  assert.equal(homeSpace(['work'], shared), null);
  assert.equal(homeSpace([], shared), null);
});

test('pins and a Space’s place in the bar never leave the phone', () => {
  assert.deepEqual(serverRow('folders', folder('f1'), 'home'), { id: 'f1', title: 'f1', created_at: 1, touched_at: 1, space_id: 'home' });
  assert.deepEqual(serverRow('spaces', { id: 'home', name: 'Home', color: 'teal', position: 2, symbol: null }, 'home'), { id: 'home', name: 'Home', color: 'teal', symbol: null });
});

test('editing a line in a shared folder sends that line; in a private folder, nothing', () => {
  const before = view({ folders: [folder('f1'), folder('p1')], blocks: [block('b1', 'f1'), block('b2', 'p1')] }, { f1: ['home'], p1: ['work'] });
  const after = view({ folders: [folder('f1'), folder('p1')], blocks: [block('b1', 'f1', 'Oat milk'), block('b2', 'p1', 'secret')] }, { f1: ['home'], p1: ['work'] });
  const out = outgoing([{ table: 'blocks', key: 'b1' }, { table: 'blocks', key: 'b2' }], before, after, shared);
  assert.deepEqual(out, [{ table: 'blocks', id: 'b1', spaceId: 'home', row: { ...block('b1', 'f1', 'Oat milk'), space_id: 'home' } }]);
});

test('deleting a shared line sends a tombstone', () => {
  const before = view({ folders: [folder('f1')], blocks: [block('b1', 'f1')] }, { f1: ['home'] });
  const after = view({ folders: [folder('f1')], blocks: [] }, { f1: ['home'] });
  assert.deepEqual(outgoing([{ table: 'blocks', key: 'b1' }], before, after, shared), [{ table: 'blocks', id: 'b1', spaceId: 'home', row: null }]);
});

test('deleting a shared folder with its lines tombstones each in the Space it was in', () => {
  const before = view({ folders: [folder('f1')], blocks: [block('b1', 'f1')] }, { f1: ['home'] });
  const after = view({}, {});
  const out = outgoing([{ table: 'folders', key: 'f1' }, { table: 'blocks', key: 'b1' }, { table: 'folder_spaces', key: 'f1\u0000home' }], before, after, shared);
  assert.deepEqual(out.map((p) => [p.table, p.id, p.spaceId, p.row]), [['folders', 'f1', 'home', null], ['blocks', 'b1', 'home', null]]);
});

test('putting a folder into a shared Space sends it with everything in it', () => {
  const rows = { folders: [folder('f1')], blocks: [block('b1', 'f1')], schedules: [{ id: 's1', folder_id: 'f1', recur: 'weekly' }] };
  const out = outgoing([{ table: 'folder_spaces', key: 'f1\u0000home' }], view(rows, { f1: ['work'] }), view(rows, { f1: ['work', 'home'] }), shared);
  assert.deepEqual(out.map((p) => [p.table, p.id, p.spaceId, p.row === null]), [['folders', 'f1', 'home', false], ['blocks', 'b1', 'home', false], ['schedules', 's1', 'home', false]]);
});

test('taking a folder out of its only shared Space removes it for everyone else', () => {
  const rows = { folders: [folder('f1')], blocks: [block('b1', 'f1')] };
  const out = outgoing([{ table: 'folder_spaces', key: 'f1\u0000home' }], view(rows, { f1: ['home', 'work'] }), view(rows, { f1: ['work'] }), shared);
  assert.deepEqual(out, [{ table: 'folders', id: 'f1', spaceId: 'home', row: null }]);
});

test('adding a folder to a second shared Space doesn’t move it (its home stays first)', () => {
  const rows = { folders: [folder('f1')] };
  assert.deepEqual(outgoing([{ table: 'folder_spaces', key: 'f1\u0000trip' }], view(rows, { f1: ['home'] }), view(rows, { f1: ['home', 'trip'] }), shared), []);
});

test('a private Space’s rename stays here; a shared one’s is sent', () => {
  const sp = (id: string, name: string): Row => ({ id, name, color: 'teal', position: 1, symbol: null });
  const before = view({ spaces: [sp('home', 'Home'), sp('work', 'Work')] }, {});
  const after = view({ spaces: [sp('home', 'Our home'), sp('work', 'Job')] }, {});
  const out = outgoing([{ table: 'spaces', key: 'home' }, { table: 'spaces', key: 'work' }], before, after, shared);
  assert.deepEqual(out, [{ table: 'spaces', id: 'home', spaceId: 'home', row: { id: 'home', name: 'Our home', color: 'teal', symbol: null } }]);
});

test('drafts, settings and pins-only changes outside shared folders send nothing', () => {
  const v = view({ folders: [folder('p1')] }, { p1: ['work'] });
  assert.deepEqual(outgoing([{ table: 'folders', key: 'p1' }], v, v, shared), []);
});
