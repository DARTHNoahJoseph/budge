/**
 * Budge — updates that come from the user's own schedule.
 *
 * Only things that genuinely need the user (no wasted touches): a miss that
 * still needs a decision, a leave-by time coming up, an early start tomorrow.
 * Pure, so every rule is tested; the board only renders what this returns.
 */

import type { Goal, ScheduleBlock } from '../types';
import type { Update, Urgency } from './types';
import { leaveByMinute } from '../services/brief';
import { formatMinute, localDateKey } from '../services/time';

export const URGENCY_LABEL: Record<Urgency, string> = {
  today: 'Needs you today',
  soon: 'When you have a minute',
  fyi: 'FYI',
};

const LEAVE_BY_WINDOW_MIN = 120;
const EARLY_START_BEFORE_MIN = 8 * 60;
const RANK: Record<Urgency, number> = { today: 0, soon: 1, fyi: 2 };

function sheet(
  id: string,
  urgency: Urgency,
  title: string,
  description: string,
  now: Date,
  actions: Update['actions'] = [],
  about?: { id: string; title: string },
): Update {
  return {
    v: 1,
    id,
    ...(about ? { about } : {}),
    source: { kind: 'schedule', name: 'Your schedule' },
    title,
    description,
    urgency,
    createdAt: now.toISOString(),
    actions,
    status: 'open',
  };
}

export function updatesFromSchedule(goals: Goal[], view: ScheduleBlock[], now: Date): Update[] {
  const byId = new Map(goals.map((g) => [g.id, g]));
  const today = localDateKey(0, now);
  const tomorrow = localDateKey(1, now);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const out: Update[] = [];

  for (const b of view) {
    const g = byId.get(b.goalId);
    if (!g) continue;

    // A miss today that hasn't been decided yet.
    if (b.date === today && needsRecovery(b)) {
      out.push(
        sheet(
          `sched:missed:${b.id}`,
          'soon',
          `Pick what happens with ${g.title}`,
          `Today's ${g.title} didn't happen. Move it, or let it go — your call.`,
          now,
          [],
          { id: g.id, title: g.title },
        ),
      );
    }

    // A leave-by time in the next two hours.
    if (b.date === today && b.status === 'pending') {
      const leave = leaveByMinute(b, g);
      if (leave != null && leave >= nowMin && leave - nowMin <= LEAVE_BY_WINDOW_MIN) {
        out.push(
          sheet(
            `sched:leave:${b.id}`,
            'today',
            `Leave by ${formatMinute(leave)} for ${g.title}`,
            `${g.title} starts at ${formatMinute(b.startMinute)}.`,
            now,
            [],
            { id: g.id, title: g.title },
          ),
        );
      }
    }
  }

  // Tomorrow's first block, if it's early.
  const first = view
    .filter((b) => b.date === tomorrow && b.status === 'pending' && byId.has(b.goalId))
    .sort((a, c) => a.startMinute - c.startMinute)[0];
  if (first && first.startMinute < EARLY_START_BEFORE_MIN) {
    const g = byId.get(first.goalId)!;
    out.push(
      sheet(
        `sched:early:${first.id}`,
        'fyi',
        'Early start tomorrow',
        `${g.title} at ${formatMinute(first.startMinute)}.`,
        now,
        [{ id: 'dismiss', label: 'Got it' }],
        { id: g.id, title: g.title },
      ),
    );
  }

  return sortUpdates(out);
}

/** A miss the user hasn't decided on yet (no recovery option chosen). */
export function needsRecovery(b: ScheduleBlock): boolean {
  return b.status === 'missed' && !b.recoveryChoice;
}

export function sortUpdates(updates: Update[]): Update[] {
  return [...updates].sort(
    (a, b) => RANK[a.urgency] - RANK[b.urgency] || b.createdAt.localeCompare(a.createdAt),
  );
}
