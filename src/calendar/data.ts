/** What the calendar draws for a span of days: each day's timed points (from the engines' expansion) and its anytime items. */
import { expandSchedules } from '../logic/services/schedules';
import type { toEngine } from '../logic/today/adapter';
import { isResizable } from '../logic/calendar/geometry';
import { CHARACTER } from '../design/palette';

export type CalBlock = { id: string; folderId: string; title: string; startMinute: number; endMinute: number; color: string; done: boolean;
  /** The folder's title, when `title` is a subtask's text. */ folderTitle?: string; finished?: boolean;
  /** A schedule's own regular point (not a moved one): its length can be dragged. */ resizable?: boolean;
  /** An event from the phone's calendar: shown, never opened or changed. */ external?: boolean;
  /** The schedule it comes from (a folder can hold several). */ scheduleId?: string };

export function blocksByDay(engine: ReturnType<typeof toEngine>, from: string, days: number): Record<string, CalBlock[]> {
  const titles = new Map(engine.goals.map((g) => [g.id, g.title]));
  const view = expandSchedules(engine.schedules, engine.stored, from, days);
  const storedIds = new Set(engine.stored.map((b) => b.id));
  const out: Record<string, CalBlock[]> = {};
  for (const b of view) {
    if (!titles.has(b.goalId) || b.status === 'declined') continue;
    // A decided miss that was moved shows where it went, not where it was.
    if (b.status === 'missed' && b.recoveryChoice && b.recoveryChoice !== 'skip' && b.recoveryChoice !== 'acknowledge') continue;
    const key = engine.colors[b.goalId] as keyof typeof CHARACTER | undefined;
    const own = b.scheduleId ? engine.scheduleTitles[b.scheduleId] : undefined;
    (out[b.date] ??= []).push({
      id: b.id, folderId: b.goalId, title: own || titles.get(b.goalId)!, ...(own ? { folderTitle: titles.get(b.goalId)! } : {}), startMinute: b.startMinute,
      endMinute: b.startMinute + b.durationMinutes, color: key ? CHARACTER[key] : CHARACTER.budge, done: b.status === 'done',
      resizable: isResizable(b, storedIds), scheduleId: b.scheduleId,
    });
  }
  // Finished folders' past days: shown dimmed, as history.
  for (const h of engine.history) {
    const b = h.block;
    if (b.date < from || b.status === 'declined') continue;
    if (b.status === 'missed' && b.recoveryChoice && b.recoveryChoice !== 'skip' && b.recoveryChoice !== 'acknowledge') continue;
    (out[b.date] ??= []).push({
      id: b.id, folderId: b.goalId, title: h.title, startMinute: b.startMinute, endMinute: b.startMinute + b.durationMinutes,
      color: h.color ? CHARACTER[h.color as keyof typeof CHARACTER] : CHARACTER.budge, done: true, finished: true,
    });
  }
  return out;
}

/** The phone's timed events as calendar blocks (read-only, drawn quietly). All-day ones stay out of the hour grid. */
export function eventBlocks(events: { id: string; title: string; startMinute: number; endMinute: number; allDay: boolean }[]): CalBlock[] {
  return events
    .filter((e) => !e.allDay)
    .map((e) => ({ id: `ev:${e.id}`, folderId: '', title: e.title, startMinute: e.startMinute, endMinute: e.endMinute, color: '', done: false, external: true }));
}
