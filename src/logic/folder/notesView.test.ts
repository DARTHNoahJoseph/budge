import test from 'node:test';
import assert from 'node:assert/strict';
import { noteTime, notesView } from './notesView';
import type { Block } from '../../data/store';

const at = (y: number, mo: number, d: number, h = 12, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const blk = (id: string, p: Partial<Block> = {}): Block => ({
  id, folderId: 'f', kind: 'text', body: id, checked: false, position: 0,
  createdAt: null, editedAt: null, pinned: false, ...p,
});
const ids = (rows: ReturnType<typeof notesView>['rest']) =>
  rows.map((r) => (r.kind === 'header' ? `# ${r.label}` : r.block.id));

test('newest first under day headers: Today, Yesterday, a weekday date, another year; undated last, no header', () => {
  const blocks = [
    blk('old', { createdAt: at(2025, 10, 14) }),
    blk('undated', { position: 1 }),
    blk('a', { createdAt: at(2026, 10, 20, 9) }),
    blk('b', { createdAt: at(2026, 10, 20, 15) }),
    blk('y', { createdAt: at(2026, 10, 19) }),
    blk('t', { createdAt: at(2026, 10, 14) }),
  ];
  const v = notesView(blocks, false, '2026-10-20');
  assert.equal(v.ordered, false);
  assert.deepEqual(ids(v.rest), ['# Today', 'b', 'a', '# Yesterday', 'y', '# Wed 14 Oct', 't', '# Tue 14 Oct 2025', 'old', 'undated']);
});

test('headers across a year boundary', () => {
  const v = notesView([blk('n', { createdAt: at(2026, 1, 2) }), blk('o', { createdAt: at(2025, 12, 31) })], false, '2026-01-02');
  assert.deepEqual(ids(v.rest), ['# Today', 'n', '# Wed 31 Dec 2025', 'o']);
});

test('pinned come first, newest first, undated last; they are not repeated in the rest', () => {
  const v = notesView(
    [blk('u', { pinned: true }), blk('p1', { pinned: true, createdAt: at(2026, 10, 1) }), blk('p2', { pinned: true, createdAt: at(2026, 10, 2) }), blk('r', { createdAt: at(2026, 10, 3) })],
    false, '2026-10-20');
  assert.deepEqual(v.pinned.map((b) => b.id), ['p2', 'p1', 'u']);
  assert.deepEqual(ids(v.rest), ['# Sat 3 Oct', 'r']);
});

test('your order: by position, no headers, dates ignored', () => {
  const blocks = [
    blk('c', { position: 3, createdAt: at(2026, 10, 20) }),
    blk('a', { position: 1, createdAt: at(2025, 1, 1) }),
    blk('b', { position: 2 }),
    blk('pb', { position: 6, pinned: true }),
    blk('pa', { position: 5, pinned: true, createdAt: at(2026, 10, 20) }),
  ];
  const v = notesView(blocks, true, '2026-10-20');
  assert.equal(v.ordered, true);
  assert.deepEqual(ids(v.rest), ['a', 'b', 'c']);
  assert.deepEqual(v.pinned.map((b) => b.id), ['pa', 'pb']);
});

test('headings count as notes', () => {
  const v = notesView([blk('h', { kind: 'heading', createdAt: at(2026, 10, 20) })], false, '2026-10-20');
  assert.deepEqual(ids(v.rest), ['# Today', 'h']);
});

test('noteTime: date, 12-hour clock, edited only past a minute', () => {
  const c = at(2026, 10, 14, 15, 42);
  assert.equal(noteTime(blk('a', { createdAt: c })), 'Wed 14 Oct · 3:42 PM');
  assert.equal(noteTime(blk('a', { createdAt: at(2026, 10, 14, 0, 5) })), 'Wed 14 Oct · 12:05 AM');
  assert.equal(noteTime(blk('a', { createdAt: at(2026, 10, 14, 12, 0) })), 'Wed 14 Oct · 12:00 PM');
  assert.equal(noteTime(blk('a', { createdAt: c, editedAt: c + 2000 })), 'Wed 14 Oct · 3:42 PM');
  assert.equal(noteTime(blk('a', { createdAt: c, editedAt: c + 60_000 })), 'Wed 14 Oct · 3:42 PM');
  assert.equal(noteTime(blk('a', { createdAt: c, editedAt: c + 60_001 })), 'Wed 14 Oct · 3:42 PM · edited');
  assert.equal(noteTime(blk('a')), null);
});
