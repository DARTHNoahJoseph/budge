/**
 * Budge — the brief engine.
 *
 * Computes what the morning brief actually says. Rule-based and deterministic:
 * no model call anywhere in this file, per the standing engineering discipline.
 * Every number in a brief is real and computed from the user's own commitments.
 *
 * Deliberately imports only pure helpers (./time) rather than the notification
 * service, so this whole file is testable in plain Node without the native
 * Expo module. See brief.test.ts.
 *
 * Voice rules this file has to honour (see the Character Bible):
 *   - Light in delivery, heavy in substance. Real numbers do the work.
 *   - We are not saying they're not great. No line implies doubt.
 *   - No scoring. No counters, no streaks, no "you've missed 3 days".
 *   - No wasted touches. An empty day produces no brief at all.
 */

import type { Goal, ScheduleBlock, UserProfile, ScheduledBrief } from '../types';
import { formatMinute, minutesBetween, localDateAt, localDateKey, HORIZON_DAYS } from './time';

export { localDateKey };

export interface DayPlan {
  date: string;
  blocks: Array<{ block: ScheduleBlock; goal: Goal }>;
}

/**
 * The leave-by time for a block, when getting somewhere is involved.
 *
 * Travel minutes are asked once and stored — not fetched from a maps API.
 * Someone who goes to that gym every week knows their own commute better than
 * an API does, it costs nothing, it works offline, and it can't fail at 3:30pm.
 * Wraps correctly when leaving happens before midnight for a block after it.
 */
export function leaveByMinute(block: ScheduleBlock, goal: Goal): number | null {
  if (goal.travelMinutes == null) return null;
  const leave = block.startMinute - goal.travelMinutes;
  return leave < 0 ? leave + 24 * 60 : leave;
}

/**
 * Compose the morning brief for one day.
 *
 * Returns null when there's nothing worth saying — an empty day gets silence,
 * not a notification announcing that nothing is on. That's the "no wasted
 * touches" principle expressed as a return value rather than an intention.
 */
export function composeMorningBrief(
  plan: DayPlan,
  profile: UserProfile,
): { title: string; body: string } | null {
  const pending = plan.blocks.filter((b) => b.block.status === 'pending');
  if (pending.length === 0) return null;

  const sorted = [...pending].sort((a, b) => a.block.startMinute - b.block.startMinute);
  const title = sorted.length === 1 ? 'Today' : `Today — ${sorted.length} things`;

  const lines: string[] = [];
  for (const { block, goal } of sorted) {
    const at = formatMinute(block.startMinute);
    const leave = leaveByMinute(block, goal);
    lines.push(
      leave != null
        ? `${goal.title} at ${at} — leave by ${formatMinute(leave)}.`
        : `${goal.title} at ${at}.`,
    );
  }

  // One closing line carrying real information rather than encouragement.
  // Free time after the last commitment is a fact someone can act on;
  // "you've got this" is not. Suppressed when the gap is under an hour or
  // implausibly long (which means the day runs past bedtime and saying
  // "12 hours before bed" would be nonsense).
  const last = sorted[sorted.length - 1].block;
  const endsAt = last.startMinute + last.durationMinutes;
  const restMinutes = minutesBetween(endsAt, profile.sleepStartMinute);
  if (restMinutes >= 60 && restMinutes < 12 * 60) {
    const hours = Math.floor(restMinutes / 60);
    lines.push(
      `Done by ${formatMinute(endsAt)}, which leaves about ${hours} ${
        hours === 1 ? 'hour' : 'hours'
      } before bed.`,
    );
  }

  return { title, body: lines.join(' ') };
}

/**
 * Build the full set of briefs to schedule across the horizon.
 *
 * Called on app open and whenever the schedule changes. Days with nothing on
 * produce no entry at all, so they cost no notification slot.
 */
export function buildBriefSchedule(
  goals: Goal[],
  blocks: ScheduleBlock[],
  profile: UserProfile,
  now = new Date(),
): ScheduledBrief[] {
  const goalsById = new Map(goals.map((g) => [g.id, g]));
  const out: ScheduledBrief[] = [];

  for (let offset = 0; offset < HORIZON_DAYS; offset++) {
    const date = localDateKey(offset, now);
    const dayBlocks = blocks
      .filter((b) => b.date === date && b.status === 'pending')
      .map((block) => {
        const goal = goalsById.get(block.goalId);
        return goal ? { block, goal } : null;
      })
      .filter((x): x is { block: ScheduleBlock; goal: Goal } => x !== null);

    if (dayBlocks.length === 0) continue;

    const composed = composeMorningBrief({ date, blocks: dayBlocks }, profile);
    if (!composed) continue;

    out.push({
      systemId: '', // filled in by reschedule()
      kind: 'morning-brief',
      fireAt: localDateAt(offset, profile.briefMinute, now),
      title: composed.title,
      body: composed.body,
    });
  }

  return out;
}

/**
 * A missed block's recovery options.
 *
 * A miss is a scheduling and accounting event before it is a motivation event —
 * most misses are a Tuesday that went sideways, not someone struggling. So this
 * returns options *with their consequences attached*, never a verdict, and the
 * user picks. Seeing the options gets someone thinking in the right direction
 * even when they choose none of them.
 *
 * v1 handles the common case: movable work on a rolling date. The full recovery
 * matrix — redistribution against hard dates, per-band catch-up ceilings — is
 * specified in the project doc and deferred.
 */
export interface RecoveryOption {
  id: string;
  label: string;
  /** What this actually produces. Never a bare ask. */
  outcome: string;
}

export function recoveryOptions(
  block: ScheduleBlock,
  goal: Goal,
  /** The expanded view, so "tomorrow" can see tomorrow's generated sessions. */
  occupied: ScheduleBlock[] = [],
  now = new Date(),
): RecoveryOption[] {
  if (goal.recoverability === 'perishable') {
    // Be honest. Faking a makeup plan is worse than saying nothing —
    // false reassurance is how the app loses someone's trust permanently.
    return [
      {
        id: 'acknowledge',
        label: 'Let this one go',
        outcome: `This one doesn't carry over. The rhythm is what matters, and that's still intact.`,
      },
    ];
  }

  // If this goal is already on tomorrow, "same time tomorrow, nothing else
  // shifts" would be false — it would stack a duplicate session. Offer only
  // the options that are true; "this week" already finds an open day.
  const tomorrow = localDateKey(1, now);
  const tomorrowTaken = occupied.some(
    (b) => b.goalId === block.goalId && b.date === tomorrow && b.status === 'pending',
  );

  return [
    ...(tomorrowTaken
      ? []
      : [
          {
            id: 'tomorrow',
            label: 'Move it to tomorrow',
            outcome: 'Same time tomorrow. Nothing else shifts.',
          },
        ]),
    {
      id: 'this-week',
      label: 'Somewhere else this week',
      outcome: `You're aiming for ${goal.cadencePerWeek}× a week — there's still room to hit that.`,
    },
    {
      id: 'skip',
      label: 'Skip it',
      outcome: "Fine. The week's target doesn't move.",
    },
  ];
}

/** "Postpone" in one move: tomorrow when it's free for this goal, otherwise
 *  the next open day this week; null when the work can't be moved. */
export function postponeChoice(options: RecoveryOption[]): 'tomorrow' | 'this-week' | null {
  if (options.some((o) => o.id === 'tomorrow')) return 'tomorrow';
  if (options.some((o) => o.id === 'this-week')) return 'this-week';
  return null;
}

/**
 * The first day in the coming week with nothing already booked for this goal.
 *
 * Rescheduling onto a day that already has the same session isn't a recovery,
 * it's a double-booking — and being handed one is exactly the kind of thing
 * that makes an app feel like it isn't listening. Falls back to tomorrow if the
 * whole week is spoken for, so this never silently does nothing.
 */
export function nextOpenDate(
  block: ScheduleBlock,
  blocks: ScheduleBlock[],
  now = new Date(),
): string {
  const taken = new Set(
    blocks.filter((b) => b.goalId === block.goalId && b.status === 'pending').map((b) => b.date),
  );
  for (let offset = 1; offset <= 7; offset++) {
    const date = localDateKey(offset, now);
    if (!taken.has(date)) return date;
  }
  return localDateKey(1, now);
}

/**
 * Apply a recovery choice, returning the complete new block list.
 *
 * Pure on purpose. The missed-day mechanic is load-bearing — a miss is a
 * scheduling and accounting event before it is a motivation event — so it gets
 * tested rather than trusted. The missed block itself is never rewritten: what
 * happened, happened, and the history stays honest. Recovery adds a new block.
 */
export function applyRecovery(
  optionId: string,
  block: ScheduleBlock,
  blocks: ScheduleBlock[],
  makeId: () => string,
  now = new Date(),
  /** What counts as already booked. Callers pass the expanded view, since
   *  generated occurrences aren't in the stored list. */
  occupied: ScheduleBlock[] = blocks,
): ScheduleBlock[] {
  if (optionId !== 'tomorrow' && optionId !== 'this-week') return blocks;

  const date = optionId === 'tomorrow' ? localDateKey(1, now) : nextOpenDate(block, occupied, now);
  // A moved session is a one-off: tied to its schedule, it would shadow that
  // schedule's own occurrence if it landed on one of its days.
  const { scheduleId: _scheduleId, ...rest } = block;

  return [
    ...blocks,
    {
      ...rest,
      id: makeId(),
      date,
      origin: 'proposed',
      status: 'pending',
      completedAt: null,
    },
  ];
}
