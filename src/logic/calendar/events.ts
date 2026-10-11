/**
 * Events from the phone's own calendars, shown read-only beside Budge's points (Today, Day view). Budge never writes
 * to them. Each day an event covers gets its own item, clipped to that day. Pure.
 */
import { S } from '../../strings';
import { addDays } from '../services/schedules';

export type PhoneEvent = { id: string; title: string; startDate: Date; endDate: Date; allDay: boolean };
export type DayEvent = { id: string; title: string; startMinute: number; endMinute: number; allDay: boolean };

const minuteOf = (d: Date) => d.getHours() * 60 + d.getMinutes();

export function eventsByDay(events: PhoneEvent[], from: string, days: number): Record<string, DayEvent[]> {
  const out: Record<string, DayEvent[]> = {};
  const keys = Array.from({ length: days }, (_, i) => addDays(from, i));
  for (const e of events) {
    const start = new Date(e.startDate);
    const end = new Date(e.endDate);
    if (!(end > start)) continue;
    for (const day of keys) {
      const dayStart = new Date(`${day}T00:00:00`);
      const dayEnd = new Date(`${addDays(day, 1)}T00:00:00`);
      if (!(start < dayEnd && end > dayStart)) continue;
      const s = start > dayStart ? minuteOf(start) : 0;
      const en = end < dayEnd ? minuteOf(end) : 1440;
      (out[day] ??= []).push({ id: `${e.id}@${day}`, title: e.title.trim() || S.busy, startMinute: e.allDay ? 0 : s, endMinute: e.allDay ? 1440 : Math.max(en, s + 1), allDay: e.allDay });
    }
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.startMinute - b.startMinute);
  return out;
}

/** The range to ask the phone for: from the start of `from` for `days` days. */
export function eventRange(from: string, days: number): { start: Date; end: Date } {
  return { start: new Date(`${from}T00:00:00`), end: new Date(`${addDays(from, days)}T00:00:00`) };
}

