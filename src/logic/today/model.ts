/**
 * Budge 2 — Today, computed. Budge's own engines do the work (expandSchedules, buildWeekPayload,
 * summarizeDay, updatesFromSchedule); this only arranges the result for the page: Morning / Afternoon /
 * Evening / Anytime, what's next, the Updates that need you, and whether the day is done.
 */
import type { UserProfile } from '../types';
import { expandSchedules } from '../services/schedules';
import { formatMinute, localDateKey } from '../services/time';
import { updatesFromSchedule } from '../updates/fromSchedule';
import { groupByFolder, type Grouped } from '../updates/group';
import { MAX_SHEETS } from './payload';
import { buildWeekPayload, type PlannerBlock } from './week';
import { summarizeDay, type DaySummary } from './summary';
import type { TodayUpdate } from './payload';
import type { toEngine } from './adapter';

export type SectionId = 'morning' | 'afternoon' | 'evening';

export interface TodayModel {
  summary: DaySummary;
  sections: { id: SectionId; blocks: PlannerBlock[] }[];
  anytime: { folderId: string; title: string }[];
  nextUp: PlannerBlock | null;
  /** A folder's updates sit together ("2 for Gym"). */
  updates: Grouped<TodayUpdate>[];
  /** Today had points and none is left: "That's the day." */
  ended: boolean;
  tomorrow: { count: number; first: string | null };
  /** The expanded view, for check-ins that need to see what's booked ("later this week"). */
  view: ReturnType<typeof expandSchedules>;
}

const sectionOf = (m: number): SectionId => (m < 12 * 60 ? 'morning' : m < 17 * 60 ? 'afternoon' : 'evening');

export function todayModel(input: {
  engine: ReturnType<typeof toEngine>;
  profile: UserProfile;
  now: Date;
  dismissed: string[];
}): TodayModel {
  const { engine, profile, now, dismissed } = input;
  const today = localDateKey(0, now);
  const dow = now.getDay();
  // The "week" starts today, so day 0 is today and day 1 is tomorrow.
  const view = expandSchedules(engine.schedules, engine.stored, today, 8);
  const payload = buildWeekPayload({
    goals: engine.goals,
    view,
    profile,
    now,
    weekStart: today,
    updates: updatesFromSchedule(engine.goals, view, now),
    dismissed,
    colors: engine.colors,
    scheduleTitles: engine.scheduleTitles,
  });
  const day = payload.days[0];
  const nowMin = now.getHours() * 60 + now.getMinutes();

  const sections = (['morning', 'afternoon', 'evening'] as SectionId[])
    .map((id) => ({ id, blocks: day.blocks.filter((b) => sectionOf(b.startMinute) === id) }))
    .filter((s) => s.blocks.length);
  const pending = day.blocks.filter((b) => b.status === 'pending');
  const tomorrowPending = payload.days[1].blocks.filter((b) => b.status === 'pending');

  return {
    summary: summarizeDay(day, nowMin),
    sections,
    anytime: engine.anytime
      .filter((a) => a.date === today || (a.date === null && (a.days.length === 0 || a.days.includes(dow))))
      .map(({ folderId, title }) => ({ folderId, title })),
    nextUp: pending.find((b) => b.endMinute > nowMin) ?? null,
    // The most urgent first (as ranked), then grouped among those shown — a group is never cut, nothing urgent pushed out.
    updates: groupByFolder(payload.allUpdates.slice(0, MAX_SHEETS)),
    // A miss that still needs a decision keeps the day open.
    ended: day.blocks.length > 0 && pending.length === 0 && !day.blocks.some((b) => b.status === 'missed' && b.recovery.length > 0),
    tomorrow: { count: tomorrowPending.length, first: tomorrowPending[0] ? formatMinute(tomorrowPending[0].startMinute) : null },
    view,
  };
}

/** Why a leave-by time is what it is — in the user's own numbers. Null when nothing needs explaining. */
export function why(block: PlannerBlock, travelMinutes: number | null): string | null {
  if (!block.leaveBy || travelMinutes == null) return null;
  return `Leave by ${block.leaveBy} — it's ${travelMinutes} min to get there (you said).`;
}
