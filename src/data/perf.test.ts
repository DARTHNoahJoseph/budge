/**
 * Performance budgets (Linear tracks performance and catches regressions): the work behind each page, on a heavy
 * Budge — 500 folders, 3,000 lines, 300 schedules, 30 Spaces — must stay well inside a frame on a laptop
 * (a phone is several times slower; the budgets leave room for that). A change that makes one of them slow fails here.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { openNodeSql } from './sqlNode';
import { createStore } from './store';
import { homeSections } from '../logic/board/order';
import { search } from '../logic/board/search';
import { toEngine, DEFAULT_PROFILE } from '../logic/today/adapter';
import { todayModel } from '../logic/today/model';
import { monthGrid } from '../logic/calendar/geometry';
import { blocksByDay } from '../calendar/data';

function heavy() {
  let t = 1_000;
  const s = createStore(openNodeSql(':memory:'), { now: () => (t += 1000) });
  const spaces = Array.from({ length: 30 }, (_, i) => s.createSpace(`Space ${i}`, '#3FAE58')!);
  for (let i = 0; i < 500; i++) {
    const f = s.createFolder({ title: `Folder ${i} about running and reading` })!;
    for (let j = 0; j < 6; j++) {
      const b = s.addBlock(f.id, j % 3 === 0 ? 'check' : 'text')!;
      s.updateBlock(b.id, { body: `line ${j} of folder ${i}: groceries, gym, calls, notes` });
    }
    s.setFolderSpaces(f.id, [spaces[i % 30].id]);
    if (i < 300) s.setSchedule(f.id, { recur: 'weekly', days: [i % 7, (i + 3) % 7], date: null, startMinute: 360 + (i % 48) * 15, durationMinutes: 45 });
    if (i % 10 === 0) s.setPinned(f.id, true);
  }
  return s.getState();
}

/** The middle of 7 runs after a warm-up, in ms; measured again once if over (a busy machine, other tests running). */
function time(fn: () => unknown, budget = Infinity): number {
  fn();
  const once = () => middle(fn);
  const first = once();
  return first < budget ? first : Math.min(first, once());
}
function middle(fn: () => unknown): number {
  const xs = Array.from({ length: 7 }, () => {
    const a = performance.now();
    fn();
    return performance.now() - a;
  }).sort((a, b) => a - b);
  return xs[3];
}

test('budgets: Home, search, Today and the calendar stay fast on a heavy Budge', () => {
  const st = heavy();
  const now = new Date('2026-10-12T09:00:00');
  const engine = toEngine(st, now);
  const budgets: [string, number, () => unknown][] = [
    ['Home', 3, () => homeSections(st, null)],
    ['search', 25, () => search('gym', st)],
    ['Today (engine + model)', 25, () => todayModel({ engine: toEngine(st, now), profile: DEFAULT_PROFILE, now, dismissed: [] })],
    ['Calendar month', 40, () => blocksByDay(engine, monthGrid('2026-10-12')[0][0], 42)],
  ];
  for (const [name, budget, fn] of budgets) {
    const ms = time(fn, budget);
    if (process.env.B2_PERF) console.log(`${name}: ${ms.toFixed(2)} ms`);
    assert.ok(ms < budget, `${name}: ${ms.toFixed(1)} ms (budget ${budget} ms)`);
  }
});
