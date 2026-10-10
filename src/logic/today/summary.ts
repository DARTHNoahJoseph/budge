/**
 * Budge — the Today page's summary: what's planned, and a light word on the
 * shape of the day.
 *
 * Rule-written, like the brief ("Budge computes; the model talks"). Every
 * number is computed from the day's own blocks. Voice rules: no scoring, no
 * doubt, no "push through" — the note describes the day, never the person.
 */

import { formatMinute } from '../services/time';
import type { DayPlan } from './week';

export interface DaySummary {
  /** "3 things today · first at 9:00am · wraps up at 2:30pm", or null. */
  facts: string | null;
  note: string;
}

type Part = 'morning' | 'afternoon' | 'evening';
function partOf(minute: number): Part {
  return minute < 12 * 60 ? 'morning' : minute < 17 * 60 ? 'afternoon' : 'evening';
}

export function summarizeDay(day: DayPlan, nowMinute: number): DaySummary {
  const blocks = day.blocks;
  if (blocks.length === 0) {
    return { facts: null, note: "Nothing on today. That's a real answer, not an empty one." };
  }
  const pending = blocks.filter((b) => b.status === 'pending');
  if (pending.length === 0) {
    const allDone = blocks.every((b) => b.status === 'done');
    return { facts: null, note: allDone ? 'All done for today.' : 'Nothing else on today.' };
  }

  const n = pending.length;
  const first = pending[0];
  const last = pending[n - 1];
  // "first" until the day has started; after that, what's next.
  const started = pending.length < blocks.length || first.startMinute <= nowMinute;
  const facts =
    n === 1
      ? `1 thing ${started ? 'left ' : ''}today · ${formatMinute(first.startMinute)}–${formatMinute(first.endMinute % 1440)}`
      : `${n} things ${started ? 'left ' : ''}today · ${started ? 'next' : 'first'} at ${formatMinute(first.startMinute)} · wraps up at ${formatMinute(last.endMinute % 1440)}`;

  return { facts, note: shapeNote(pending) };
}

function shapeNote(pending: DayPlan['blocks']): string {
  if (pending.length === 1) return 'One thing today, plenty of room around it.';
  const minutes = pending.reduce((sum, b) => sum + (b.endMinute - b.startMinute), 0);
  if (minutes >= 6 * 60) return 'A full day. One thing at a time.';
  const parts = new Set(pending.map((b) => partOf(b.startMinute)));
  if (parts.size === 1) {
    const only = [...parts][0];
    return only === 'morning'
      ? 'Busy morning, open afternoon.'
      : only === 'afternoon'
        ? 'A quiet morning, then a busy afternoon.'
        : 'Clear until the evening.';
  }
  if (parts.has('morning') && parts.has('evening') && !parts.has('afternoon'))
    return 'Morning and evening, open in the middle.';
  return 'Spread across the day, with room in between.';
}
