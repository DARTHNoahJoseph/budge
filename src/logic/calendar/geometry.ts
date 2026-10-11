/** Budge 2 — calendar geometry: month grids, weeks (Sun–Sat), the hour planner's scale, overlaps, pinch levels. Pure. */
import { addDays, occurrenceId, weekdayOf } from '../services/schedules';

export const HOUR_PT = 56;
export const DAY_START = 6 * 60;
export const DAY_END = 22 * 60;
const MIN_BLOCK_PT = 22;

export type Level = 'day' | 'week' | 'month';
export type Range = { start: number; end: number };

/** Six weeks, Sunday first, covering the month of `ymd` with neighbours' days around it. */
export function monthGrid(ymd: string): string[][] {
  const first = `${ymd.slice(0, 8)}01`;
  const start = addDays(first, -weekdayOf(first));
  return Array.from({ length: 6 }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(start, w * 7 + d)));
}

export function weekOf(ymd: string): string[] {
  const start = addDays(ymd, -weekdayOf(ymd));
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** 6am–10pm, stretched to the hour to fit anything earlier or later; never past midnight. */
export function dayRange(blocks: { startMinute: number; endMinute: number }[]): Range {
  let start = DAY_START;
  let end = DAY_END;
  for (const b of blocks) {
    start = Math.min(start, Math.floor(b.startMinute / 60) * 60);
    end = Math.max(end, Math.ceil(Math.min(b.endMinute, 1440) / 60) * 60);
  }
  return { start: Math.max(0, start), end: Math.min(1440, end) };
}

export function minuteToY(m: number, r: Range): number {
  return ((m - r.start) / 60) * HOUR_PT;
}

export function yToMinute(y: number, r: Range, snap = 15): number {
  const m = r.start + (y / HOUR_PT) * 60;
  return Math.min(r.end, Math.max(r.start, Math.round(m / snap) * snap));
}

/** Blocks that overlap sit side by side; each knows its column and how many share its cluster. */
export function layoutDay(
  blocks: { id: string; startMinute: number; endMinute: number }[],
  r: Range,
): { id: string; top: number; height: number; column: number; columns: number }[] {
  const sorted = [...blocks]
    .map((b) => ({ ...b, endMinute: Math.min(b.endMinute, 1440) }))
    .sort((a, b) => a.startMinute - b.startMinute || b.endMinute - a.endMinute);
  const out: { id: string; top: number; height: number; column: number; columns: number }[] = [];
  let cluster: typeof out = [];
  let colEnds: number[] = [];
  let clusterEnd = -1;
  const close = () => {
    for (const o of cluster) o.columns = colEnds.length;
    out.push(...cluster);
    cluster = [];
    colEnds = [];
  };
  for (const b of sorted) {
    if (b.startMinute >= clusterEnd) close();
    let col = colEnds.findIndex((end) => end <= b.startMinute);
    if (col < 0) {
      col = colEnds.length;
      colEnds.push(b.endMinute);
    } else colEnds[col] = b.endMinute;
    clusterEnd = Math.max(clusterEnd, b.endMinute);
    const top = minuteToY(b.startMinute, r);
    cluster.push({ id: b.id, top, height: Math.max(MIN_BLOCK_PT, minuteToY(b.endMinute, r) - top), column: col, columns: 1 });
  }
  close();
  return out;
}

const LEVELS: Level[] = ['day', 'week', 'month'];
/** Pinching out zooms out (day → week → month), in zooms back; the ends stay put. */
export function nextLevel(level: Level, pinch: 'in' | 'out'): Level {
  const i = LEVELS.indexOf(level) + (pinch === 'out' ? 1 : -1);
  return LEVELS[Math.max(0, Math.min(LEVELS.length - 1, i))];
}

/**
 * Dragging a block's bottom edge: its new length, snapped to 15 min, never under 15, never past midnight. Under half a
 * step of drag nothing changes (an off-quarter, 5-minute or past-midnight
 * point keeps its length when only touched); a point already past midnight can keep, but not grow, its length.
 */
export function resizedDuration(start: number, duration: number, dy: number, _r: Range): number {
  const oldEnd = start + duration;
  // The drag itself snaps first: under half a step (7.5 min) is a wobble, not a resize.
  const steps = Math.round((dy / HOUR_PT) * 60 / 15);
  if (steps === 0) return duration;
  const snapped = Math.round((oldEnd + steps * 15) / 15) * 15;
  return Math.max(15, Math.min(Math.max(1440 - start, duration), snapped - start));
}

/**
 * Which points can be resized: only a schedule's own regular point (generated, never stored). A moved or
 * postponed point is its own stored row — dragging it must not change the whole schedule.
 */
export function isResizable(
  b: { id: string; scheduleId?: string; date: string; status: string },
  storedIds: Set<string>,
): boolean {
  return !!b.scheduleId && b.status === 'pending' && b.id === occurrenceId(b.scheduleId, b.date) && !storedIds.has(b.id);
}
