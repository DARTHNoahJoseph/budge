/**
 * Budge at a glance, outside the app (Apple: widgets and Live Activities show the app at a glance): what's next on
 * Today, worked out here and handed to iOS — the widget can't run Budge's engines itself. Calm: a Live Activity only
 * while a point is on, or in the hour before you need to leave for one. Pure.
 */
type Block = { id: string; title: string; startMinute: number; endMinute: number; time: string; leaveBy: string | null; status: string };

export type NextUpProps = { title: string | null; time: string | null; leaveBy: string | null; then: string | null; left: number; empty: string | null };

const pendingFrom = (blocks: Block[], nowMin: number) =>
  blocks.filter((b) => b.status === 'pending' && b.endMinute > nowMin).sort((a, b) => a.startMinute - b.startMinute);

export function nextUpProps(blocks: Block[], nowMin: number, tomorrow: { count: number; first: string | null }): NextUpProps {
  const ahead = pendingFrom(blocks, nowMin);
  const [next, after] = ahead;
  if (!next) {
    const empty = tomorrow.count
      ? `Tomorrow: ${tomorrow.count === 1 ? '1 thing' : `${tomorrow.count} things`}${tomorrow.first ? `, from ${tomorrow.first}` : ''}`
      : 'Nothing on. A clear day.';
    return { title: null, time: null, leaveBy: null, then: null, left: 0, empty };
  }
  return { title: next.title, time: next.time, leaveBy: next.leaveBy, then: after ? `${after.title} · ${after.time}` : null, left: ahead.length, empty: null };
}

/** Entries for the rest of today: now, then each moment a point ends — so the widget moves on without the app. */
export function widgetTimeline(blocks: Block[], now: Date, tomorrow: { count: number; first: string | null }): { date: Date; props: NextUpProps }[] {
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const at = (m: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), Math.floor(m / 60), m % 60);
  const moments = [...new Set(pendingFrom(blocks, nowMin).map((b) => b.endMinute))].filter((m) => m > nowMin && m < 1440).sort((a, b) => a - b);
  return [{ date: now, props: nextUpProps(blocks, nowMin, tomorrow) }, ...moments.map((m) => ({ date: at(m), props: nextUpProps(blocks, m, tomorrow) }))];
}

export type LiveActivityPlan = { id: string; title: string; startMinute: number; endMinute: number; phase: 'now' | 'leave'; leaveBy: string | null };

const LEAVE_WINDOW_MIN = 60;

/** `hidden`: points the person removed today (Hide, or swiped away): they stay gone; the next point still shows. */
export function liveActivityFor(blocks: Block[], nowMin: number, hidden: string[] = []): LiveActivityPlan | null {
  const ahead = pendingFrom(blocks, nowMin).filter((b) => !hidden.includes(b.id));
  const on = ahead.find((b) => b.startMinute <= nowMin);
  if (on) return { id: on.id, title: on.title, startMinute: on.startMinute, endMinute: on.endMinute, phase: 'now', leaveBy: null };
  const soon = ahead.find((b) => b.leaveBy && b.startMinute - nowMin <= LEAVE_WINDOW_MIN);
  if (soon) return { id: soon.id, title: soon.title, startMinute: soon.startMinute, endMinute: soon.endMinute, phase: 'leave', leaveBy: soon.leaveBy };
  return null;
}

/** The points hidden today, from the kv note (`{day, ids}`); another day's note, or a bad one, hides nothing. */
export function hiddenToday(raw: string | undefined, day: string): string[] {
  try {
    const v = JSON.parse(raw ?? '') as { day?: unknown; ids?: unknown };
    return v.day === day && Array.isArray(v.ids) ? v.ids.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** The kv note with one more point hidden today. */
export function hideLive(raw: string | undefined, day: string, id: string): string {
  const ids = hiddenToday(raw, day);
  return JSON.stringify({ day, ids: ids.includes(id) ? ids : [...ids, id] });
}

/** Budge started one for this point and iOS has none running: the person removed it, so don't bring it back. */
export function removedByPerson(started: string | undefined, planId: string, running: number): boolean {
  return started === planId && running === 0;
}
