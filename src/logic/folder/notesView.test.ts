import test from 'node:test';
import assert from 'node:assert/strict';
import { FAN, noteFanSpots, noteMeta, noteTime, notesView, scheduleLabel } from './notesView';
import type { Block } from '../../data/store';

const at = (y: number, mo: number, d: number, h = 12, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const blk = (id: string, p: Partial<Block> = {}): Block => ({
  id, folderId: 'f', kind: 'text', body: id, checked: false, position: 0,
  createdAt: null, editedAt: null, pinned: false, ...p,
});
const idsOf = (bs: Block[]) => bs.map((b) => b.id);

test('the rest: newest first, across years, undated last (by position); no headers', () => {
  const blocks = [
    blk('old', { createdAt: at(2025, 10, 14) }),
    blk('undated2', { position: 2 }),
    blk('undated1', { position: 1 }),
    blk('a', { createdAt: at(2026, 10, 20, 9) }),
    blk('b', { createdAt: at(2026, 10, 20, 15) }),
    blk('y', { createdAt: at(2026, 10, 19) }),
  ];
  const v = notesView(blocks);
  assert.deepEqual(idsOf(v.rest), ['b', 'a', 'y', 'old', 'undated1', 'undated2']);
  assert.deepEqual(v.pinned, []);
});

test('the same time keeps position order', () => {
  const t = at(2026, 10, 20);
  assert.deepEqual(idsOf(notesView([blk('z', { createdAt: t, position: 2 }), blk('x', { createdAt: t, position: 1 })]).rest), ['x', 'z']);
});

test('pinned come first in the order set (by position), dates ignored; not repeated in the rest', () => {
  const v = notesView([
    blk('p2', { pinned: true, position: 5, createdAt: at(2026, 10, 2) }),
    blk('r', { createdAt: at(2026, 10, 3) }),
    blk('pu', { pinned: true, position: 9 }),
    blk('p1', { pinned: true, position: 1, createdAt: at(2026, 10, 1) }),
  ]);
  assert.deepEqual(idsOf(v.pinned), ['p1', 'p2', 'pu']);
  assert.deepEqual(idsOf(v.rest), ['r']);
});

test('headings count as notes', () => {
  assert.deepEqual(idsOf(notesView([blk('h', { kind: 'heading', createdAt: at(2026, 10, 20) })]).rest), ['h']);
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

test('noteMeta: the time it was written, or that it is from before notes were dated', () => {
  const c = at(2026, 10, 22, 15, 42);
  assert.equal(noteMeta(blk('a', { createdAt: c })), 'Thu 22 Oct · 3:42 PM');
  assert.equal(noteMeta(blk('a', { createdAt: c, editedAt: c + 120_000 })), 'Thu 22 Oct · 3:42 PM · edited');
  assert.equal(noteMeta(blk('a')), 'Before notes were dated');
});

test('scheduleLabel: day and time, or the day alone', () => {
  assert.equal(scheduleLabel('2026-10-24', 600), 'Sat 24 Oct · 10:00 AM');
  assert.equal(scheduleLabel('2026-10-24', 13 * 60 + 5), 'Sat 24 Oct · 1:05 PM');
  assert.equal(scheduleLabel('2026-10-24', null), 'Sat 24 Oct');
});

const card = { x: 0, y: 300, width: 390, height: 590 };
const inside = (spots: { x: number; y: number }[], c = card) =>
  spots.every(
    (s) =>
      s.x - FAN.itemW / 2 >= c.x && s.x + FAN.itemW / 2 <= c.x + c.width &&
      s.y - FAN.itemH / 2 >= c.y && s.y + FAN.itemH / 2 <= c.y + c.height,
  );

test('noteFanSpots: from 9 o\'clock over the top to 3 o\'clock around the touch, when there is room', () => {
  const { origin, spots } = noteFanSpots({ x: 195, y: 600 }, card, 5);
  assert.deepEqual(origin, { x: 195, y: 600 });
  assert.equal(spots.length, 5);
  assert.deepEqual(spots[0], { x: 195 - FAN.radius, y: 600 });
  assert.deepEqual(spots[2], { x: 195, y: 600 - FAN.radius });
  assert.deepEqual(spots[4], { x: 195 + FAN.radius, y: 600 });
  assert.ok(inside(spots));
});

test('noteFanSpots: kept inside the card for touches near each edge and corner', () => {
  const touches = [
    { x: 2, y: 600 }, { x: 388, y: 600 }, { x: 195, y: 302 }, { x: 195, y: 888 },
    { x: 2, y: 302 }, { x: 388, y: 888 }, { x: -50, y: 1000 },
  ];
  for (const n of [4, 5]) for (const t of touches) assert.ok(inside(noteFanSpots(t, card, n).spots), `${n} at ${t.x},${t.y}`);
});

test('noteFanSpots: a card too small to hold it centres it', () => {
  const tiny = { x: 10, y: 20, width: 100, height: 60 };
  const { origin } = noteFanSpots({ x: 0, y: 0 }, tiny, 4);
  assert.deepEqual(origin, { x: 60, y: 50 });
});

test('noteFanSpots: six options sit farther out, so neighbours never overlap', () => {
  const { spots } = noteFanSpots({ x: 195, y: 600 }, card, 6);
  assert.equal(spots.length, 6);
  for (let i = 1; i < spots.length; i++) {
    assert.ok(Math.hypot(spots[i].x - spots[i - 1].x, spots[i].y - spots[i - 1].y) >= 56, `options ${i - 1} and ${i} are apart`);
  }
});
