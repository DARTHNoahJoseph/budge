/**
 * Budge 2 — which touches to schedule (spec §4.5, the anchor model). A morning brief on days with
 * something on (Budge's own composeMorningBrief, via buildBriefSchedule), a heads-up 30 minutes before
 * you need to leave, and a Sunday-evening look at the week ahead (Spotify's one personal thing a week). Never on an empty day, never for a point already checked in, never in the past,
 * never at night, never more than iOS can hold. Pure; src/touches/scheduler.ts hands the result to the OS.
 */
import type { UserProfile } from '../types';
import { buildBriefSchedule, leaveByMinute } from '../services/brief';
import { addDays, expandSchedules, weekdayOf } from '../services/schedules';
import { HORIZON_DAYS, formatMinute, localDateKey } from '../services/time';
import type { toEngine } from '../today/adapter';

export type TouchPrefs = { brief: boolean; departure: boolean; weekly: boolean };
export const DEFAULT_TOUCH_PREFS: TouchPrefs = { brief: true, departure: true, weekly: true };
/** Sunday's look at the week ahead goes out at 6pm. */
const WEEKLY_MINUTE = 18 * 60;
/** iOS keeps 64 pending; leave room. */
export const MAX_TOUCHES = 60;
const HEADS_UP_MIN = 30;

export type Touch = { id: string; kind: 'morning-brief' | 'pre-departure' | 'weekly'; fireAt: Date; title: string; body: string };

export function parseTouchPrefs(raw: string | undefined): TouchPrefs {
  try {
    const v = JSON.parse(raw ?? '{}');
    return {
      brief: typeof v?.brief === 'boolean' ? v.brief : DEFAULT_TOUCH_PREFS.brief,
      departure: typeof v?.departure === 'boolean' ? v.departure : DEFAULT_TOUCH_PREFS.departure,
      weekly: typeof v?.weekly === 'boolean' ? v.weekly : DEFAULT_TOUCH_PREFS.weekly,
    };
  } catch {
    return DEFAULT_TOUCH_PREFS;
  }
}

function at(date: string, minute: number): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, Math.floor(minute / 60), minute % 60);
}

export function planTouches(input: { engine: ReturnType<typeof toEngine>; profile: UserProfile; prefs: TouchPrefs; now: Date }): Touch[] {
  const { engine, profile, prefs, now } = input;
  const view = expandSchedules(engine.schedules, engine.stored, localDateKey(0, now), HORIZON_DAYS);
  const goals = new Map(engine.goals.map((g) => [g.id, g]));
  const out: Touch[] = [];

  if (prefs.brief) {
    // Never before you wake: a brief time earlier than wake moves to wake time.
    const awakeBrief = profile.wakeMinute < profile.sleepStartMinute && profile.briefMinute < profile.wakeMinute
      ? { ...profile, briefMinute: profile.wakeMinute }
      : profile;
    for (const b of buildBriefSchedule(engine.goals, view, awakeBrief, now)) {
      out.push({ id: `brief:${localDateKey(0, b.fireAt)}`, kind: 'morning-brief', fireAt: b.fireAt, title: b.title, body: b.body });
    }
  }

  if (prefs.departure) {
    for (const b of view) {
      const g = goals.get(b.goalId);
      if (!g || b.status !== 'pending' || g.travelMinutes == null) continue;
      const leave = leaveByMinute(b, g);
      if (leave == null || leave > b.startMinute) continue; // leaving the evening before: not handled as a heads-up
      const fire = leave - HEADS_UP_MIN;
      if (fire < 0) continue;
      out.push({
        id: `depart:${b.id}`,
        kind: 'pre-departure',
        fireAt: at(b.date, fire),
        title: `Leave by ${formatMinute(leave)} for ${g.title}`,
        body: `It's ${g.travelMinutes} min to get there — ${g.title} starts at ${formatMinute(b.startMinute)}.`,
      });
    }
  }

  if (prefs.weekly) {
    // The next Sunday (today, if it's Sunday): a look at Monday–Sunday after it. Only when something is on.
    const today = localDateKey(0, now);
    const thisSunday = addDays(today, (7 - weekdayOf(today)) % 7);
    // Sunday evening already past: next Sunday's (planning only runs when the app does — never skip a week).
    const sunday = at(thisSunday, WEEKLY_MINUTE).getTime() <= now.getTime() ? addDays(thisSunday, 7) : thisSunday;
    const week = Array.from({ length: 7 }, (_, i) => addDays(sunday, i + 1));
    const ahead = expandSchedules(engine.schedules, engine.stored, week[0], 7).filter((b) => b.status === 'pending' && goals.has(b.goalId));
    if (ahead.length) {
      const per = week.map((d) => ahead.filter((b) => b.date === d).length);
      const most = per.indexOf(Math.max(...per));
      const first = [...ahead].sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute)[0];
      const dayName = (d: string) => at(d, 12 * 60).toLocaleDateString('en-US', { weekday: 'long' });
      const busiest = per[most] > 1 ? ` — ${dayName(week[most])} has the most (${per[most]})` : '';
      out.push({
        id: `weekly:${sunday}`,
        kind: 'weekly',
        fireAt: at(sunday, WEEKLY_MINUTE),
        title: 'Your week ahead',
        body: `${ahead.length === 1 ? '1 thing' : `${ahead.length} things`} this week${busiest}. First up: ${goals.get(first.goalId)!.title}, ${dayName(first.date)} ${formatMinute(first.startMinute)}.`,
      });
    }
  }

  const awake = (d: Date) => {
    const m = d.getHours() * 60 + d.getMinutes();
    return profile.wakeMinute <= profile.sleepStartMinute
      ? m >= profile.wakeMinute && m < profile.sleepStartMinute
      : m >= profile.wakeMinute || m < profile.sleepStartMinute;
  };
  return out
    .filter((t) => t.fireAt.getTime() > now.getTime() && awake(t.fireAt))
    .sort((a, b) => a.fireAt.getTime() - b.fireAt.getTime() || a.id.localeCompare(b.id))
    .slice(0, MAX_TOUCHES);
}

/**
 * How a touch reaches you (iOS): a leave-by heads-up is time-sensitive — it matters now, so it may come through a
 * Focus — while the brief is an ordinary notification (summaries and Focus hold it as they like). Always silent:
 * a banner, never a sound. (Time-sensitive needs Apple's entitlement in a real build; without it iOS treats it as ordinary.)
 */
export function delivery(kind: Touch['kind']): { interruptionLevel: 'active' | 'timeSensitive'; sound: false } {
  return { interruptionLevel: kind === 'pre-departure' ? 'timeSensitive' : 'active', sound: false };
}
