/** What the calendar draws for a span of days: each day's timed points (from the engines' expansion) and its anytime items. */
import { expandSchedules } from '../logic/services/schedules';
import type { toEngine } from '../logic/today/adapter';
import { CHARACTER } from '../design/palette';

export type CalBlock = { id: string; folderId: string; title: string; startMinute: number; endMinute: number; color: string; done: boolean };

export function blocksByDay(engine: ReturnType<typeof toEngine>, from: string, days: number): Record<string, CalBlock[]> {
  const titles = new Map(engine.goals.map((g) => [g.id, g.title]));
  const view = expandSchedules(engine.schedules, engine.stored, from, days);
  const out: Record<string, CalBlock[]> = {};
  for (const b of view) {
    if (!titles.has(b.goalId) || b.status === 'declined') continue;
    // A decided miss that was moved shows where it went, not where it was.
    if (b.status === 'missed' && b.recoveryChoice && b.recoveryChoice !== 'skip' && b.recoveryChoice !== 'acknowledge') continue;
    const key = engine.colors[b.goalId] as keyof typeof CHARACTER | undefined;
    (out[b.date] ??= []).push({
      id: b.id, folderId: b.goalId, title: titles.get(b.goalId)!, startMinute: b.startMinute,
      endMinute: b.startMinute + b.durationMinutes, color: key ? CHARACTER[key] : CHARACTER.budge, done: b.status === 'done',
    });
  }
  return out;
}
