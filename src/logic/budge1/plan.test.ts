import test from 'node:test';
import assert from 'node:assert/strict';
import { planBudge1, type Plan, type PlanInput } from './plan';
import type { B1Board, B1Idea, B1Schedule } from './read';
import type { Row, Table } from '../../data/rows';
import { S } from '../../strings';
import { CHARACTER } from '../../design/palette';

const NOW = Date.parse('2026-10-20T12:00:00.000Z');

const board = (ideas: Record<string, B1Idea> = {}, more: Partial<B1Board> = {}): B1Board => ({
  ideas,
  daylogs: {},
  spaces: {},
  ...more,
});
const input = (b: B1Board, over: Partial<PlanInput> = {}): PlanInput => ({
  board: b,
  today: '2026-10-20',
  now: NOW,
  spaces: [],
  shared: new Set(),
  imported: new Set(),
  existing: new Set(),
  ...over,
});
const rowsOf = (p: Plan, table: Table): Row[] => p.rows.filter((r) => r.table === table).map((r) => r.row);
const folder = (p: Plan, id: string) => rowsOf(p, 'folders').find((r) => r.id === id);
const blocksOf = (p: Plan, folderId: string) => rowsOf(p, 'blocks').filter((r) => r.folder_id === folderId);
const schedulesOf = (p: Plan) => rowsOf(p, 'schedules');
const oneSchedule = (s: B1Schedule, today = '2026-10-20') => {
  const p = planBudge1(input(board({ i1: { title: 'Run', schedules: [s] } }), { today }));
  return { p, rows: schedulesOf(p) };
};

test('an idea becomes a folder with Budge 2 columns', () => {
  const p = planBudge1(input(board({ i1: { title: 'Run', color: 'hudge', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z' } })));
  assert.deepEqual(folder(p, 'b1:i1'), {
    id: 'b1:i1', title: 'Run', color: CHARACTER.hudge, symbol: null, gravity: 4, pinned: 0, pin_order: null,
    created_at: Date.parse('2026-01-01T00:00:00.000Z'), touched_at: Date.parse('2026-02-01T00:00:00.000Z'),
    completed_at: null, deleted_at: null, kind: null, notes_custom: 0,
  });
  assert.equal(p.summary.folders, 1);
  assert.equal(p.summary.done, 0);
});

test('kind habit or task goes to folders.kind; anything else is null', () => {
  const p = planBudge1(input(board({ a: { kind: 'habit' }, b: { kind: 'task' }, c: { kind: null }, d: { kind: 'chore' }, e: { kind: 3 }, f: {} })));
  assert.deepEqual(['a', 'b', 'c', 'd', 'e', 'f'].map((k) => folder(p, `b1:${k}`)?.kind), ['habit', 'task', null, null, null, null]);
  assert.ok(rowsOf(p, 'folders').every((f) => f.notes_custom === 0));
});

test('notes paragraphs become dated text notes (created_at = the idea’s createdAt)', () => {
  const at = Date.parse('2026-01-01T00:00:00.000Z');
  const p = planBudge1(input(board({ i1: { notes: 'a\n\nb\n\n\nc', createdAt: '2026-01-01T00:00:00.000Z' } })));
  const b = (id: string, body: string, position: number) => ({ id, folder_id: 'b1:i1', kind: 'text', body, checked: 0, position, created_at: at, edited_at: null, pinned: 0 });
  assert.deepEqual(blocksOf(p, 'b1:i1'), [b('b1:i1:n0', 'a', 1024), b('b1:i1:n1', 'b', 2048), b('b1:i1:n2', 'c', 3072)]);
});

test('a hex color with no character name is no color and no urgency', () => {
  const p = planBudge1(input(board({ i1: { color: '#ff0000' }, i2: { color: 'judge' } })));
  assert.equal(folder(p, 'b1:i1')?.color, null);
  assert.equal(folder(p, 'b1:i1')?.gravity, null);
  assert.equal(folder(p, 'b1:i2')?.color, CHARACTER.judge);
});

test('day log entries become notes after the notes, oldest first, dated, with no prefix or heading', () => {
  const noon = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime();
  const p = planBudge1(input(board({ i1: { notes: 'n', createdAt: '2026-01-01T00:00:00.000Z', dayLog: [
    { date: '2026-10-03', text: 'x' },
    { date: '2025-01-02', text: 'y' },
    { date: '2026-10-03', text: '' },
  ] } })));
  assert.deepEqual(blocksOf(p, 'b1:i1').map((b) => [b.id, b.kind, b.body, b.position, b.created_at]), [
    ['b1:i1:n0', 'text', 'n', 1024, Date.parse('2026-01-01T00:00:00.000Z')],
    ['b1:i1:l0', 'text', 'y', 2048, noon(2025, 1, 2)],
    ['b1:i1:l1', 'text', 'x', 3072, noon(2026, 10, 3)],
  ]);
});

test('a day-log entry with createdAt is dated by it', () => {
  const p = planBudge1(input(board({ i1: { dayLog: [{ date: '2026-10-03', text: 'x', createdAt: '2026-10-03T08:15:00.000Z' }] } })));
  assert.equal(blocksOf(p, 'b1:i1')[0].created_at, Date.parse('2026-10-03T08:15:00.000Z'));
});

test('day log entries on the same date keep createdAt order', () => {
  const p = planBudge1(input(board({ i1: { dayLog: [
    { date: '2026-10-03', text: 'later', createdAt: '2026-10-03T10:00:00Z' },
    { date: '2026-10-03', text: 'earlier', createdAt: '2026-10-03T09:00:00Z' },
  ] } })));
  assert.deepEqual(blocksOf(p, 'b1:i1').map((b) => b.body), ['earlier', 'later']);
});

const sched = (r: Row) => ({ recur: r.recur, days: r.days, date: r.date, start: r.start_minute, duration: r.duration_minutes });

test('schedule: daily 09:00–09:30 is every day of the week', () => {
  const { rows } = oneSchedule({ recur: 'daily', time: '09:00', endTime: '09:30' });
  assert.deepEqual(rows.map(sched), [{ recur: 'weekly', days: '0,1,2,3,4,5,6', date: null, start: 540, duration: 30 }]);
});

test('schedule: weekly days are de-duplicated, 0–6 only, sorted', () => {
  const { rows } = oneSchedule({ recur: 'weekly', days: [3, 1, 1, 9, 'x'] });
  assert.equal(rows[0].recur, 'weekly');
  assert.equal(rows[0].days, '1,3');
});

test('schedule: weekly with no days but a date is that weekday', () => {
  const { rows } = oneSchedule({ recur: 'weekly', date: '2026-10-22' });
  assert.deepEqual(rows.map(sched), [{ recur: 'weekly', days: '4', date: null, start: null, duration: null }]);
});

test('schedule: an end time past midnight wraps', () => {
  const { rows } = oneSchedule({ recur: 'once', date: '2026-11-01', time: '22:00', endTime: '01:00' });
  assert.deepEqual(rows.map(sched), [{ recur: 'once', days: '', date: '2026-11-01', start: 1320, duration: 180 }]);
});

test('schedule: no recur with a date and no time is an untimed one-off', () => {
  const { rows } = oneSchedule({ date: '2026-11-01' });
  assert.deepEqual(rows.map(sched), [{ recur: 'once', days: '', date: '2026-11-01', start: null, duration: null }]);
});

test('schedule: a start with no, zero or unreadable end lasts 60 minutes', () => {
  for (const endTime of [undefined, '10:00', '25:00']) {
    const { rows } = oneSchedule({ recur: 'once', date: '2026-11-01', time: '10:00', endTime });
    assert.equal(rows[0].start_minute, 600);
    assert.equal(rows[0].duration_minutes, 60, String(endTime));
  }
});

test('schedule: an unreadable time is untimed', () => {
  const { rows } = oneSchedule({ recur: 'once', date: '2026-11-01', time: '24:00', endTime: '25:00' });
  assert.equal(rows[0].start_minute, null);
  assert.equal(rows[0].duration_minutes, null);
});

test('schedule: monthly on the 31st becomes the next one-off this month', () => {
  const { p, rows } = oneSchedule({ recur: 'monthly', date: '2026-01-31' });
  assert.deepEqual(rows.map(sched), [{ recur: 'once', days: '', date: '2026-10-31', start: null, duration: null }]);
  assert.deepEqual(p.summary.monthly, [{ title: 'Run', date: '2026-10-31' }]);
});

test('schedule: monthly on the 31st after it has passed clamps to next month’s last day', () => {
  const { rows } = oneSchedule({ recur: 'monthly', date: '2026-01-31' }, '2026-11-05');
  assert.equal(rows[0].date, '2026-11-30');
});

test('schedule: monthly earlier in the month than today goes to next month, across a year', () => {
  const { rows } = oneSchedule({ recur: 'monthly', date: '2026-01-02' }, '2026-12-20');
  assert.equal(rows[0].date, '2027-01-02');
});

test('schedule: weekly with no days and no date is dropped and listed', () => {
  const { p, rows } = oneSchedule({ recur: 'weekly' });
  assert.deepEqual(rows, []);
  assert.deepEqual(p.summary.dropped, ['Run']);
  assert.equal(p.summary.schedules, 0);
});

test('schedule: once with no date, unknown recur and a non-object are dropped', () => {
  const p = planBudge1(input(board({ i1: { title: 'Run', schedules: [{ recur: 'once' }, { recur: 'yearly', date: '2026-11-01' }, 'x', { date: '2026-02-30' }] } })));
  assert.deepEqual(schedulesOf(p), []);
  assert.deepEqual(p.summary.dropped, ['Run', 'Run', 'Run', 'Run']);
});

test('schedule rows carry no travel and no assignee', () => {
  const { rows } = oneSchedule({ id: 's', recur: 'once', date: '2026-11-01' });
  assert.deepEqual(rows[0], {
    id: 'b1:i1:s', folder_id: 'b1:i1', recur: 'once', days: '', date: '2026-11-01', start_minute: null,
    duration_minutes: null, travel_minutes: null, travel_source: null, assigned_to: null,
  });
});

test('schedule ids', () => {
  const p = planBudge1(input(board({ i1: { schedules: [{ id: 's', date: '2026-11-01' }, { id: 's', date: '2026-11-02' }] } })));
  assert.deepEqual(schedulesOf(p).map((r) => r.id), ['b1:i1:s', 'b1:i1:1']);
  assert.equal(p.summary.schedules, 2);
});

test('completed idea', () => {
  const p = planBudge1(input(board({
    a: { completed: true, completedAt: '2026-09-01T10:00:00.000Z', updatedAt: '2026-09-05T10:00:00.000Z' },
    b: { completed: true, updatedAt: '2026-09-05T10:00:00.000Z' },
    c: { completed: true },
    d: { completed: false, completedAt: '2026-09-01T10:00:00.000Z' },
  })));
  assert.equal(folder(p, 'b1:a')?.completed_at, Date.parse('2026-09-01T10:00:00.000Z'));
  assert.equal(folder(p, 'b1:b')?.completed_at, Date.parse('2026-09-05T10:00:00.000Z'));
  assert.equal(folder(p, 'b1:c')?.completed_at, NOW);
  assert.equal(folder(p, 'b1:d')?.completed_at, null);
  assert.equal(p.summary.done, 3);
});

test('touched_at from updatedAt, else createdAt, else now', () => {
  const p = planBudge1(input(board({
    a: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z' },
    b: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: 'garbage' },
    c: {},
  })));
  assert.equal(folder(p, 'b1:a')?.touched_at, Date.parse('2026-02-01T00:00:00.000Z'));
  assert.equal(folder(p, 'b1:b')?.touched_at, Date.parse('2026-01-01T00:00:00.000Z'));
  assert.equal(folder(p, 'b1:c')?.touched_at, NOW);
  assert.equal(folder(p, 'b1:c')?.created_at, NOW);
});

test('bad fields are dropped, not fatal', () => {
  const p = planBudge1(input(board({ i1: { title: 5, notes: {}, dayLog: 'x', schedules: null, color: 3 }, i2: { title: '   ' } })));
  assert.equal(folder(p, 'b1:i1')?.title, S.untitled);
  assert.equal(folder(p, 'b1:i1')?.color, null);
  assert.equal(folder(p, 'b1:i2')?.title, S.untitled);
  assert.deepEqual(rowsOf(p, 'blocks'), []);
  assert.deepEqual(rowsOf(p, 'schedules'), []);
});

test('bad day log entries are skipped', () => {
  const p = planBudge1(input(board({ i1: { dayLog: [null, 'x', { date: 'soon', text: 'a' }, { date: '2026-10-01', text: 7 }, { text: 'b' }] } })));
  assert.deepEqual(blocksOf(p, 'b1:i1'), []);
});

test('board daily log', () => {
  const daylogs = { '2026-10-02': { text: 'two' }, '2026-10-01': { text: 'one' }, '2026-10-03': { text: '  ' }, nope: { text: 'z' } };
  const p = planBudge1(input(board({}, { daylogs })));
  const f = folder(p, 'b1:daylogs');
  assert.equal(f?.title, S.budge1.dailyLogTitle);
  const noon = (d: number) => new Date(2026, 9, d, 12).getTime();
  assert.deepEqual(blocksOf(p, 'b1:daylogs'), [
    { id: 'b1:daylogs:2026-10-01', folder_id: 'b1:daylogs', kind: 'text', body: 'one', checked: 0, position: 1024, created_at: noon(1), edited_at: null, pinned: 0 },
    { id: 'b1:daylogs:2026-10-02', folder_id: 'b1:daylogs', kind: 'text', body: 'two', checked: 0, position: 2048, created_at: noon(2), edited_at: null, pinned: 0 },
  ]);
  assert.equal(f?.kind, null);
  assert.equal(f?.notes_custom, 0);
  assert.deepEqual(rowsOf(p, 'folder_spaces'), []);
  assert.equal(p.summary.logDays, 2);
  assert.equal(p.summary.logFolder, true);
  assert.equal(p.summary.folders, 0, 'ideas only; the log folder is counted by logFolder');
  assert.deepEqual(p.imported, ['daylogs']);

  const again = planBudge1(input(board({}, { daylogs }), { imported: new Set(['daylogs']) }));
  assert.equal(folder(again, 'b1:daylogs'), undefined);
  assert.equal(again.summary.logDays, 0);
  assert.equal(again.summary.logFolder, false);
});

test('non-object day log and space entries are ignored', () => {
  const b = board({ i1: { spaces: ['bad', 'ok', 'odd'] } }, {
    daylogs: { '2026-10-01': 'x', '2026-10-02': { text: 'two' }, '2026-10-03': null },
    spaces: { bad: null, ok: { name: 'Gym' }, odd: 5 },
  } as unknown as Partial<B1Board>);
  const p = planBudge1(input(b));
  assert.deepEqual(blocksOf(p, 'b1:daylogs').map((r) => r.id), ['b1:daylogs:2026-10-02']);
  assert.deepEqual(rowsOf(p, 'folder_spaces'), [{ folder_id: 'b1:i1', space_id: 'b1s:ok' }]);
});

test('no board daily log folder when there are no days', () => {
  const p = planBudge1(input(board({}, { daylogs: { '2026-10-01': { text: '' } } })));
  assert.deepEqual(p.rows, []);
  assert.deepEqual(p.imported, []);
});

const W = { id: 'w', name: 'Work', position: 1024 };

test('spaces: matches an unshared space by trimmed, case-insensitive name', () => {
  const p = planBudge1(input(board({ i1: { spaces: ['s1'] } }, { spaces: { s1: { name: ' work ', color: '#123456' } } }), { spaces: [W] }));
  assert.deepEqual(rowsOf(p, 'folder_spaces'), [{ folder_id: 'b1:i1', space_id: 'w' }]);
  assert.deepEqual(rowsOf(p, 'spaces'), []);
  assert.equal(p.summary.spacesMatched, 1);
  assert.equal(p.summary.spacesMade, 0);
});

test('spaces: an unshared match wins over a shared one', () => {
  const p = planBudge1(input(board({ i1: { spaces: ['s1'] } }, { spaces: { s1: { name: 'Work' } } }), {
    spaces: [W, { id: 'w2', name: 'WORK', position: 2048 }], shared: new Set(['w']),
  }));
  assert.deepEqual(rowsOf(p, 'folder_spaces'), [{ folder_id: 'b1:i1', space_id: 'w2' }]);
});

test('spaces: never a shared space', () => {
  const p = planBudge1(input(board({ i1: { spaces: ['s1'] } }, { spaces: { s1: { name: 'Work', color: '#123456' } } }), {
    spaces: [W], shared: new Set(['w']),
  }));
  assert.deepEqual(rowsOf(p, 'spaces'), [{ id: 'b1s:s1', name: 'Work (Budge 1)', color: '#123456', position: 2048, symbol: null }]);
  assert.deepEqual(rowsOf(p, 'folder_spaces'), [{ folder_id: 'b1:i1', space_id: 'b1s:s1' }]);
  assert.equal(p.summary.spacesMade, 1);
  assert.equal(p.summary.spacesMatched, 0);
});

test('colors: Budge 1 stores a character name; it becomes that character’s color here', () => {
  const p = planBudge1(input(board(
    { i1: { color: 'hudge', spaces: ['s1'] }, i2: { color: 'JUDGE' }, i3: { color: 'purple' }, i4: { color: '#ABCDEF' }, i5: { color: 'red; x' } },
    { spaces: { s1: { name: 'Art', color: 'mudge' } } },
  )));
  assert.equal(folder(p, 'b1:i1')?.color, CHARACTER.hudge);
  assert.equal(folder(p, 'b1:i2')?.color, CHARACTER.judge);
  assert.equal(folder(p, 'b1:i3')?.color, null, 'an unknown name is no color');
  assert.equal(folder(p, 'b1:i4')?.color, null, 'a hex color has no urgency, so no color');
  assert.equal(folder(p, 'b1:i5')?.color, null);
  assert.equal(rowsOf(p, 'spaces')[0].color, CHARACTER.mudge);
});

test('urgency: a Budge 1 character name is also its urgency here (Nudge 1 … Judge 5); anything else has none', () => {
  const p = planBudge1(input(board({
    a: { color: 'nudge' }, b: { color: 'mudge' }, c: { color: 'Budge' }, d: { color: 'hudge' }, e: { color: 'judge' }, f: { color: '#ABCDEF' }, g: {},
  })));
  assert.deepEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((k) => folder(p, `b1:${k}`)?.gravity), [1, 2, 3, 4, 5, null, null]);
});

// A newer export of a board already imported: one more idea in the same Budge 1 space.
const newer = () => board({ i1: { title: 'Run', spaces: ['sp1'] }, i2: { title: 'Swim', spaces: ['sp1'] } }, { spaces: { sp1: { name: 'Fitness', color: '#00ff00' } } });

test('spaces: re-import uses the space it made before, even renamed, and leaves it as it is', () => {
  const p = planBudge1(input(newer(), {
    spaces: [{ id: 'b1s:sp1', name: 'Gym', position: 1024 }], imported: new Set(['i1']), existing: new Set(['b1:i1']),
  }));
  assert.deepEqual(rowsOf(p, 'spaces'), []);
  assert.deepEqual(rowsOf(p, 'folder_spaces'), [{ folder_id: 'b1:i2', space_id: 'b1s:sp1' }]);
  assert.equal(p.summary.spacesMatched, 1);
  assert.equal(p.summary.spacesMade, 0);
});

test('spaces: re-import after the space it made was shared makes a fresh one with a new id', () => {
  const p = planBudge1(input(newer(), {
    spaces: [{ id: 'b1s:sp1', name: 'Fitness', position: 1024 }], shared: new Set(['b1s:sp1']), imported: new Set(['i1']), existing: new Set(['b1:i1']),
  }));
  assert.deepEqual(rowsOf(p, 'spaces'), [{ id: 'b1s:sp1~2', name: 'Fitness (Budge 1)', color: '#00ff00', position: 2048, symbol: null }]);
  assert.deepEqual(rowsOf(p, 'folder_spaces'), [{ folder_id: 'b1:i2', space_id: 'b1s:sp1~2' }]);
  assert.equal(p.summary.spacesMade, 1);
  assert.equal(p.rows.some((r) => r.row.id === 'b1s:sp1' || r.row.space_id === 'b1s:sp1'), false);
});

test('spaces: the fresh id skips ids already taken by shared spaces, and reuses an unshared one', () => {
  const taken = [{ id: 'b1s:sp1', name: 'Gym', position: 1024 }, { id: 'b1s:sp1~2', name: 'Pool', position: 2048 }];
  const fresh = planBudge1(input(newer(), { spaces: taken, shared: new Set(['b1s:sp1', 'b1s:sp1~2']), imported: new Set(['i1']) }));
  assert.deepEqual(rowsOf(fresh, 'spaces').map((s) => [s.id, s.name]), [['b1s:sp1~3', 'Fitness']]);
  const reuse = planBudge1(input(newer(), { spaces: taken, shared: new Set(['b1s:sp1']), imported: new Set(['i1']) }));
  assert.deepEqual(rowsOf(reuse, 'spaces'), []);
  assert.deepEqual(rowsOf(reuse, 'folder_spaces'), [{ folder_id: 'b1:i2', space_id: 'b1s:sp1~2' }]);
});

test('spaces: a shared id with no row here (import, share, Undo the import) is still passed over', () => {
  const p = planBudge1(input(newer(), { spaces: [], shared: new Set(['b1s:sp1']) }));
  assert.deepEqual(rowsOf(p, 'spaces').map((s) => s.id), ['b1s:sp1~2']);
  assert.equal(p.rows.some((r) => r.row.id === 'b1s:sp1' || r.row.space_id === 'b1s:sp1'), false);
});

test('spaces: no match makes new spaces after Budge 2’s, in Budge 1 order', () => {
  const p = planBudge1(input(board(
    { i1: { spaces: ['a', 'b'] }, i2: { spaces: ['c'] } },
    { spaces: { a: { name: 'Gym', color: '#aaaaaa', order: 2 }, b: { name: 'Home', color: '#bbbbbb', order: 0 }, c: { name: 'Read', color: 5, order: 1 } } },
  ), { spaces: [W, { id: 'x', name: 'Other', position: 5000 }] }));
  const made = rowsOf(p, 'spaces');
  assert.deepEqual(made.map((s) => [s.id, s.name, s.position]), [['b1s:b', 'Home', 6024], ['b1s:c', 'Read', 7048], ['b1s:a', 'Gym', 8072]]);
  assert.equal(made[0].color, '#bbbbbb');
  assert.equal(typeof made[1].color, 'string');
  assert.deepEqual(rowsOf(p, 'folder_spaces'), [
    { folder_id: 'b1:i1', space_id: 'b1s:a' },
    { folder_id: 'b1:i1', space_id: 'b1s:b' },
    { folder_id: 'b1:i2', space_id: 'b1s:c' },
  ]);
  assert.equal(p.summary.spacesMade, 3);
});

test('spaces: with no Budge 2 spaces the first new one is at 1024', () => {
  const p = planBudge1(input(board({ i1: { spaces: ['a'] } }, { spaces: { a: { name: 'Gym' } } })));
  assert.equal(rowsOf(p, 'spaces')[0].position, 1024);
});

test('unused Budge 1 space isn’t made', () => {
  const p = planBudge1(input(board({ i1: {} }, { spaces: { a: { name: 'Gym' } } })));
  assert.deepEqual(rowsOf(p, 'spaces'), []);
  assert.equal(p.summary.spacesMade, 0);
});

test('a space used only by an already-imported idea isn’t made', () => {
  const p = planBudge1(input(board({ i1: { spaces: ['a'] } }, { spaces: { a: { name: 'Gym' } } }), { imported: new Set(['i1']) }));
  assert.deepEqual(p.rows, []);
});

test('unknown or nameless space id on an idea is ignored', () => {
  const p = planBudge1(input(board({ i1: { spaces: ['nope', 'blank', 7] } }, { spaces: { blank: { name: '  ' } } })));
  assert.deepEqual(rowsOf(p, 'spaces'), []);
  assert.deepEqual(rowsOf(p, 'folder_spaces'), []);
  assert.ok(folder(p, 'b1:i1'));
});

test('idea with no spaces has no folder_spaces', () => {
  const p = planBudge1(input(board({ i1: {} }, { spaces: { a: { name: 'Gym' } } }), { spaces: [W] }));
  assert.deepEqual(rowsOf(p, 'folder_spaces'), []);
});

test('re-import: an imported idea is skipped', () => {
  const p = planBudge1(input(board({ i1: { title: 'A', notes: 'n', schedules: [{ date: '2026-11-01' }] } }), { imported: new Set(['i1']) }));
  assert.deepEqual(p.rows, []);
  assert.equal(p.summary.skipped, 1);
  assert.equal(p.summary.folders, 0);
});

test('re-import: an idea whose folder is already here is skipped', () => {
  const p = planBudge1(input(board({ i1: {} }), { existing: new Set(['b1:i1']) }));
  assert.deepEqual(p.rows, []);
  assert.equal(p.summary.skipped, 1);
});

test('re-import: plan.imported is old ∪ new ids, sorted', () => {
  const p = planBudge1(input(board({ z: {}, b: {}, a: {} }), { imported: new Set(['b', 'old']) }));
  assert.deepEqual(p.imported, ['a', 'old', 'b', 'z'].sort());
  assert.deepEqual(rowsOf(p, 'folders').map((f) => f.id).sort(), ['b1:a', 'b1:z']);
});

test('an empty board plans nothing', () => {
  const p = planBudge1(input(board()));
  assert.deepEqual(p, {
    rows: [], imported: [],
    summary: { folders: 0, done: 0, spacesMatched: 0, spacesMade: 0, schedules: 0, logDays: 0, logFolder: false, skipped: 0, monthly: [], dropped: [] },
  });
});
