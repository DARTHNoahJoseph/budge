import test from 'node:test';
import assert from 'node:assert/strict';
import { toEngine, DEFAULT_PROFILE } from './adapter';
import { todayModel, why } from './model';

const folder = (id: string, over: Record<string, unknown> = {}) => ({
  id, title: id, color: null, symbol: null, gravity: null, pinned: false, pinOrder: null,
  createdAt: 1, touchedAt: 1, completedAt: null, ...over,
});
const at = (id: string, folderId: string, start: number | null, over: Record<string, unknown> = {}) => ({
  id, folderId, recur: 'once' as const, days: [], date: '2026-10-10', startMinute: start, durationMinutes: 60,
  travelMinutes: null, travelSource: null, ...over,
});
const NOW = new Date(2026, 9, 10, 9, 30); // Sat 10 Oct, 09:30

function model(folders: Record<string, ReturnType<typeof folder>>, schedules: Record<string, ReturnType<typeof at>>, occurrences = {}, now = NOW, dismissed: string[] = []) {
  return todayModel({ engine: toEngine({ folders, schedules, occurrences }, now), profile: DEFAULT_PROFILE, now, dismissed });
}

const day = () => ({
  f: {
    run: folder('run', { title: 'Run' }), lunch: folder('lunch', { title: 'Lunch' }), read: folder('read', { title: 'Read' }),
    dentist: folder('dentist', { title: 'Dentist' }), tmrw: folder('tmrw', { title: 'Tmrw' }),
  },
  s: {
    a: at('a', 'run', 7 * 60), b: at('b', 'lunch', 12 * 60 + 30), c: at('c', 'read', 20 * 60),
    d: at('d', 'dentist', null), e: at('e', 'tmrw', 8 * 60, { date: '2026-10-11' }),
  },
});

test('points fall into morning, afternoon and evening; untimed ones are anytime', () => {
  const { f, s } = day();
  const m = model(f, s);
  assert.deepEqual(m.sections.map((x) => [x.id, x.blocks.map((b) => b.title)]), [
    ['morning', ['Run']], ['afternoon', ['Lunch']], ['evening', ['Read']],
  ]);
  assert.deepEqual(m.anytime.map((x) => x.title), ['Dentist']);
});

test('next up is the first pending point not yet over', () => {
  const { f, s } = day();
  assert.equal(model(f, s).nextUp?.title, 'Lunch');
  assert.equal(model(f, s, {}, new Date(2026, 9, 10, 7, 15)).nextUp?.title, 'Run');
});

test('the day ends only when it had something and nothing is left', () => {
  const { f, s } = day();
  const done = (id: string, start: number) => ({
    id: `${id}@2026-10-10`, goalId: id, scheduleId: undefined, date: '2026-10-10', startMinute: start,
    durationMinutes: 60, origin: 'user' as const, status: 'done' as const, completedAt: 'x',
  });
  // Once-schedules generate ids `${scheduleId}@date`; store done occurrences under those ids.
  const occ = {
    'a@2026-10-10': { ...done('run', 420), id: 'a@2026-10-10', scheduleId: 'a' },
    'b@2026-10-10': { ...done('lunch', 750), id: 'b@2026-10-10', scheduleId: 'b' },
  };
  assert.equal(model(f, s, occ).ended, false);
  const occ2 = { ...occ, 'c@2026-10-10': { ...done('read', 1200), id: 'c@2026-10-10', scheduleId: 'c' } };
  assert.equal(model(f, s, occ2).ended, true);
});

test('an empty day says so and does not end', () => {
  const m = model({}, {});
  assert.equal(m.ended, false);
  assert.match(m.summary.note, /Nothing on today/);
  assert.equal(m.nextUp, null);
});

test('tomorrow peek counts tomorrow\'s points', () => {
  const { f, s } = day();
  assert.deepEqual(model(f, s).tomorrow, { count: 1, first: '8am' });
});

test('updates come from the ported rules, dismissed ones hidden', () => {
  const f = { gym: folder('gym', { title: 'Gym' }) };
  const s = { g: at('g', 'gym', 11 * 60, { travelMinutes: 30, travelSource: 'user-stated' }) };
  const m = model(f, s);
  assert.ok(m.updates.length >= 1);
  const id = m.updates[0].id;
  assert.equal(model(f, s, {}, NOW, [id]).updates.some((u) => u.id === id), false);
});

test('why explains a leave-by time in the user\'s own numbers', () => {
  const f = { gym: folder('gym', { title: 'Gym' }) };
  const s = { g: at('g', 'gym', 17 * 60, { travelMinutes: 40, travelSource: 'user-stated' }) };
  const m = model(f, s);
  const b = m.sections.find((x) => x.id === 'evening')!.blocks[0];
  assert.equal(why(b, 40), "Leave by 4:20pm — it's 40 min to get there (you said).");
  assert.equal(why(b, null), null);
});

test('the day does not end while a miss still needs a decision', () => {
  const f = { gym: folder('gym', { title: 'Gym' }) };
  const s = { g: at('g', 'gym', 7 * 60) };
  const missed = { 'g@2026-10-10': { id: 'g@2026-10-10', goalId: 'gym', scheduleId: 'g', date: '2026-10-10', startMinute: 420, durationMinutes: 60, origin: 'user' as const, status: 'missed' as const, completedAt: null } };
  assert.equal(model(f, s, missed).ended, false);
  const decided = { 'g@2026-10-10': { ...missed['g@2026-10-10'], recoveryChoice: 'skip' } };
  assert.equal(model(f, s, decided).ended, true);
});

test('Today titles a subtask time with its text, keeps the folder title beside it, and it checks in like any point', () => {
  const m = todayModel({
    engine: toEngine({
      folders: { trip: folder('trip', { title: 'Trip' }) },
      schedules: { s: at('s', 'trip', 10 * 60, { blockId: 'n1' }), t: at('t', 'trip', 14 * 60, { blockId: 'n2' }) },
      occurrences: {},
      blocks: { n1: { body: 'Book flights\nnotes' }, n2: { body: '' } },
    }, NOW),
    profile: DEFAULT_PROFILE, now: NOW, dismissed: [],
  });
  const blocks = m.sections.flatMap((x) => x.blocks);
  assert.deepEqual(blocks.map((b) => [b.title, b.folderTitle]), [['Book flights', 'Trip'], ['Trip', undefined]]);
  assert.ok(blocks[0].actionable);
  assert.equal(blocks[0].status, 'pending');
});
