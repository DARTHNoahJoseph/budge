/**
 * Budge — the week behind the day planner.
 *
 * Seven days from a week start, each with its bullet points (each in its
 * item's urgency color from the board) and its timed blocks, plus the Updates
 * folder. Computed here so the page can scrub between days instantly and
 * never computes a time itself ("Budge computes; the page draws").
 */

import type { Goal, ScheduleBlock, UserProfile } from '../types';
import type { Update } from '../updates/types';
import { URGENCY_LABEL, needsRecovery, sortUpdates } from '../updates/fromSchedule';
import {
  leaveByMinute,
  postponeChoice,
  recoveryOptions,
  type RecoveryOption,
} from '../services/brief';
import { formatMinute, localDateKey, minutesBetween } from '../services/time';
import { addDays } from '../services/schedules';
import { MAX_SHEETS, type TodayUpdate } from './payload';

/** A color key the page maps to its CSS variables. */
export type ColorKey = 'nudge' | 'mudge' | 'budge' | 'hudge' | 'judge' | 'ink';
const COLOR_KEYS = new Set(['nudge', 'mudge', 'budge', 'hudge', 'judge']);

export interface Bullet {
  text: string;
  color: ColorKey;
  /** The block this point is about — tap or hold it to check in (today only). */
  blockId?: string;
}

export interface PlannerBlock {
  id: string;
  title: string;
  /** The folder's title, when `title` is a subtask's text. */
  folderTitle?: string;
  startMinute: number;
  endMinute: number;
  time: string;
  leaveBy: string | null;
  status: ScheduleBlock['status'];
  color: ColorKey;
  /** Check-ins only make sense for today. */
  actionable: boolean;
  /** Where "postpone" would put a pending block today, or null if it can't move. */
  postpone: 'tomorrow' | 'this-week' | null;
  recovery: RecoveryOption[];
}

export interface DayPlan {
  ymd: string;
  label: string;
  short: string;
  isToday: boolean;
  bullets: Bullet[];
  blocks: PlannerBlock[];
  emptyLine: string | null;
}

export interface WeekPayload {
  today: string;
  weekStart: string;
  days: DayPlan[];
  updates: TodayUpdate[];
  allUpdates: TodayUpdate[];
  updateCount: number;
}

function dateOf(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function colorFor(goalId: string, colors: Record<string, string>): ColorKey {
  const c = colors[goalId];
  return c && COLOR_KEYS.has(c) ? (c as ColorKey) : 'budge';
}

function bulletFor(b: PlannerBlock, isToday: boolean): string {
  const at = formatMinute(b.startMinute);
  if (b.status === 'done') {
    return b.endMinute - b.startMinute >= 120
      ? `${b.title}, ${b.time}. Done.`
      : `${b.title} at ${at}. Done.`;
  }
  if (b.status === 'missed') {
    return b.recovery.length
      ? `${b.title} at ${at}. Not today — pick what happens next.`
      : `${b.title} at ${at}. Moved on.`;
  }
  return isToday && b.leaveBy
    ? `${b.title} at ${at}. Leave by ${b.leaveBy}.`
    : `${b.title} at ${at}.`;
}

export function buildWeekPayload(input: {
  goals: Goal[];
  /** Expanded occurrences covering at least the week. */
  view: ScheduleBlock[];
  profile: UserProfile;
  now: Date;
  weekStart: string;
  updates: Update[];
  dismissed: string[];
  /** Goal id → urgency color key (from the board's ideas). */
  colors: Record<string, string>;
  /** Schedule id → a subtask's text, for a subtask's time. */
  scheduleTitles?: Record<string, string>;
}): WeekPayload {
  const { goals, view, profile, now, colors } = input;
  const today = localDateKey(0, now);
  const byId = new Map(goals.map((g) => [g.id, g]));

  const days: DayPlan[] = Array.from({ length: 7 }, (_, i) => {
    const ymd = addDays(input.weekStart, i);
    const isToday = ymd === today;
    const date = dateOf(ymd);
    const blocks: PlannerBlock[] = view
      .filter((b) => b.date === ymd && byId.has(b.goalId))
      .sort((a, b) => a.startMinute - b.startMinute)
      .map((b) => {
        const goal = byId.get(b.goalId)!;
        const end = b.startMinute + b.durationMinutes;
        const leave = leaveByMinute(b, goal);
        return {
          id: b.id,
          title: (b.scheduleId && input.scheduleTitles?.[b.scheduleId]) || goal.title,
          ...(b.scheduleId && input.scheduleTitles?.[b.scheduleId] ? { folderTitle: goal.title } : {}),
          startMinute: b.startMinute,
          endMinute: end,
          time: `${formatMinute(b.startMinute)}–${formatMinute(end % 1440)}`,
          leaveBy: leave == null ? null : formatMinute(leave),
          status: b.status,
          color: colorFor(b.goalId, colors),
          actionable: isToday,
          postpone:
            isToday && b.status === 'pending'
              ? postponeChoice(recoveryOptions(b, goal, view, now))
              : null,
          recovery: isToday && needsRecovery(b) ? recoveryOptions(b, goal, view, now) : [],
        };
      });

    const bullets: Bullet[] = blocks.map((b) => ({
      text: bulletFor(b, isToday),
      color: b.color,
      ...(b.actionable ? { blockId: b.id } : {}),
    }));
    // One closing line with a real number, when the day's last pending block
    // leaves a sensible stretch before bed (same rule as the morning brief).
    // Only for today (while that time is still ahead) and future days.
    const pending = blocks.filter((b) => b.status === 'pending');
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const ahead =
      ymd > today ||
      (isToday && pending.length > 0 && pending[pending.length - 1].endMinute > nowMin);
    if (pending.length && ahead) {
      const endsAt = pending[pending.length - 1].endMinute % 1440;
      const rest = minutesBetween(endsAt, profile.sleepStartMinute);
      if (rest >= 60 && rest < 12 * 60) {
        const h = Math.floor(rest / 60);
        bullets.push({
          text: `Done by ${formatMinute(endsAt)}, about ${h} ${h === 1 ? 'hour' : 'hours'} before bed.`,
          color: 'ink',
        });
      }
    }

    return {
      ymd,
      label: date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }),
      short: `${date.toLocaleDateString('en-US', { weekday: 'short' })} ${date.getDate()}`,
      isToday,
      bullets,
      blocks,
      emptyLine: blocks.length
        ? null
        : isToday
          ? "Nothing on today. That's a real answer, not an empty one."
          : 'Nothing on this day.',
    };
  });

  const dismissed = new Set(input.dismissed);
  const all = sortUpdates(
    input.updates.filter((u) => u.status === 'open' && !dismissed.has(u.id)),
  ).map((u) => ({ ...u, urgencyLabel: URGENCY_LABEL[u.urgency] }));

  return {
    today,
    weekStart: input.weekStart,
    days,
    updates: all.slice(0, MAX_SHEETS),
    allUpdates: all,
    updateCount: all.length,
  };
}
