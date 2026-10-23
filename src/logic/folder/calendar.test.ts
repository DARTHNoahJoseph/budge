import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarModel, monthOf, shift, weekOf } from './calendar';
import type { ScheduleRow } from '../../data/store';

const sched = (p: Partial<ScheduleRow>): ScheduleRow => ({
  id: 's', folderId: 'f', recur: 'weekly', days: [], date: null,
  startMinute: null, durationMinutes: null, travelMinutes: null, travelSource: null, blockId: null, ...p,
});

test('weekOf starts on Sunday', () => {
  // 2026-10-21 is a Wednesday
  assert.deepEqual(weekOf('2026-10-21'), ['2026-10-18', '2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24']);
  assert.equal(weekOf('2026-10-18')[0], '2026-10-18');
  assert.equal(weekOf('2026-10-24')[0], '2026-10-18');
});

test('monthOf is 42 days from the Sunday on or before the 1st', () => {
  const m = monthOf('2026-10-21');
  assert.equal(m.length, 42);
  assert.equal(m[0], '2026-09-27');
  assert.equal(m[41], '2026-11-07');
});

test('shift moves a week or a month, clamping the day', () => {
  assert.equal(shift('week', '2026-10-21', 1), '2026-10-28');
  assert.equal(shift('week', '2026-01-02', -1), '2025-12-26');
  assert.equal(shift('month', '2026-10-21', 1), '2026-11-21');
  assert.equal(shift('month', '2026-01-31', 1), '2026-02-28');
  assert.equal(shift('month', '2026-01-15', -1), '2025-12-15');
  assert.equal(shift('month', '2026-12-15', 1), '2027-01-15');
});

test('titles: week in one month, across months, across years; month with year', () => {
  assert.equal(calendarModel('week', '2026-10-21', [], '2026-10-20').title, 'Oct 18 – 24');
  assert.equal(calendarModel('week', '2026-10-28', [], '2026-10-20').title, 'Oct 25 – 31');
  assert.equal(calendarModel('week', '2026-10-27', [], '2026-10-20').title, 'Oct 25 – 31');
  assert.equal(calendarModel('week', '2026-10-26', [], '2026-10-20').title, 'Oct 25 – 31');
  assert.equal(calendarModel('week', '2026-10-30', [], '2026-10-20').title, 'Oct 25 – 31');
  assert.equal(calendarModel('week', '2025-10-29', [], '2026-10-20').title, 'Oct 26 – Nov 1');
  assert.equal(calendarModel('week', '2026-12-30', [], '2026-10-20').title, 'Dec 27 – Jan 2');
  assert.equal(calendarModel('month', '2026-10-21', [], '2026-10-20').title, 'October 2026');
});

test('days: today, inMonth fading, and on from weekly days and once dates', () => {
  const m = calendarModel('month', '2026-10-21', [sched({ days: [3] }), sched({ recur: 'once', date: '2026-10-05' })], '2026-10-20');
  assert.equal(m.days.length, 42);
  const by = (d: string) => m.days.find((x) => x.date === d)!;
  assert.equal(by('2026-10-20').today, true);
  assert.equal(by('2026-10-21').today, false);
  assert.equal(by('2026-09-30').inMonth, false);
  assert.equal(by('2026-10-01').inMonth, true);
  assert.equal(by('2026-10-21').on, true); // Wednesday
  assert.equal(by('2026-10-22').on, false);
  assert.equal(by('2026-10-05').on, true); // the once date, a Monday
  assert.equal(by('2026-10-12').on, false);
  assert.equal(by('2026-10-21').day, 21);
});

test('week view: every day is in month, a once date marks only that day', () => {
  const w = calendarModel('week', '2026-10-28', [sched({ recur: 'once', date: '2026-11-01' })], '2026-10-20');
  assert.ok(w.days.every((d) => d.inMonth));
  assert.deepEqual(w.days.filter((d) => d.on).map((d) => d.date), []);
  const w2 = calendarModel('week', '2026-10-29', [sched({ recur: 'once', date: '2026-11-01' })], '2026-10-20');
  assert.equal(w2.title, 'Oct 25 – 31');
});
