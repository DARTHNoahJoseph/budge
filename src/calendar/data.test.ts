import test from 'node:test';
import assert from 'node:assert/strict';
import { toEngine } from '../logic/today/adapter';
import { blocksByDay } from './data';
import { CHARACTER } from '../design/palette';

const NOW = new Date(2026, 9, 10, 9, 30);
const folder = { id: 'trip', title: 'Trip', color: '#C9453A', symbol: null, gravity: null, pinned: false, pinOrder: null, createdAt: 1, touchedAt: 1, completedAt: null };
const at = (id: string, start: number, blockId: string | null) => ({
  id, folderId: 'trip', recur: 'once' as const, days: [], date: '2026-10-12', startMinute: start, durationMinutes: 60,
  travelMinutes: null, travelSource: null, blockId,
});

test('the calendar titles a subtask time with its text, in the folder color, opening the folder', () => {
  const engine = toEngine({
    folders: { trip: folder },
    schedules: { a: at('a', 600, 'n1'), b: at('b', 700, 'n2'), c: at('c', 800, null) },
    occurrences: {},
    blocks: { n1: { body: '  Book flights\nmore' }, n2: { body: '' } },
  }, NOW);
  const day = blocksByDay(engine, '2026-10-12', 1)['2026-10-12'];
  assert.deepEqual(day.map((b) => [b.title, b.folderTitle, b.folderId, b.color]), [
    ['Book flights', 'Trip', 'trip', CHARACTER.judge],
    ['Trip', undefined, 'trip', CHARACTER.judge],
    ['Trip', undefined, 'trip', CHARACTER.judge],
  ]);
});
