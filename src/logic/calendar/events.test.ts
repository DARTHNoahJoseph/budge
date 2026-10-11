import test from 'node:test';
import assert from 'node:assert/strict';
import { eventsByDay } from './events';

const at = (s: string) => new Date(s);

test('calendar events become read-only items per day: timed ones with their minutes, all-day ones apart', () => {
  const out = eventsByDay(
    [
      { id: 'e1', title: 'Dentist', startDate: at('2026-10-12T09:30:00'), endDate: at('2026-10-12T10:15:00'), allDay: false },
      { id: 'e2', title: 'Holiday', startDate: at('2026-10-13T00:00:00'), endDate: at('2026-10-14T00:00:00'), allDay: true },
    ],
    '2026-10-12',
    3,
  );
  assert.deepEqual(out['2026-10-12'], [{ id: 'e1@2026-10-12', title: 'Dentist', startMinute: 570, endMinute: 615, allDay: false }]);
  assert.deepEqual(out['2026-10-13'], [{ id: 'e2@2026-10-13', title: 'Holiday', startMinute: 0, endMinute: 1440, allDay: true }]);
  assert.equal(out['2026-10-14'], undefined);
});

test('an event across midnight shows on each day it covers, clipped to that day; untitled ones get a plain name', () => {
  const out = eventsByDay([{ id: 'e', title: '', startDate: at('2026-10-12T22:00:00'), endDate: at('2026-10-13T01:00:00'), allDay: false }], '2026-10-12', 2);
  assert.deepEqual(out['2026-10-12'].map((x) => [x.startMinute, x.endMinute, x.title]), [[1320, 1440, 'Busy']]);
  assert.deepEqual(out['2026-10-13'].map((x) => [x.startMinute, x.endMinute]), [[0, 60]]);
});

test('timed events sort by start; all-day ones first', () => {
  const out = eventsByDay(
    [
      { id: 'b', title: 'B', startDate: at('2026-10-12T15:00:00'), endDate: at('2026-10-12T16:00:00'), allDay: false },
      { id: 'a', title: 'A', startDate: at('2026-10-12T08:00:00'), endDate: at('2026-10-12T09:00:00'), allDay: false },
      { id: 'c', title: 'C', startDate: at('2026-10-12T00:00:00'), endDate: at('2026-10-13T00:00:00'), allDay: true },
    ],
    '2026-10-12',
    1,
  );
  assert.deepEqual(out['2026-10-12'].map((x) => x.title), ['C', 'A', 'B']);
});
