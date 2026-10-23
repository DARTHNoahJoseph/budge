/**
 * Budge 2 → Budge's engines. Folders, their schedules and the stored check-ins become the Goal /
 * Schedule / ScheduleBlock shapes the ported engines (expandSchedules, buildWeekPayload, the brief,
 * Updates, recovery) already understand — so they run unchanged. Pure.
 */
import type { CharacterId, Goal, Gravity, Schedule, ScheduleBlock, UserProfile } from '../types';
import { localDateKey } from '../services/time';

type FolderIn = { id: string; title: string; color: string | null; gravity: number | null; completedAt: number | null; createdAt: number };
type ScheduleIn = {
  id: string; folderId: string; recur: 'once' | 'weekly'; days: number[]; date: string | null;
  startMinute: number | null; durationMinutes: number | null; travelMinutes: number | null; travelSource: 'user-stated' | null;
  assignedTo?: string | null;
  /** A subtask's time. */
  blockId?: string | null;
};

const GRAVITY: Gravity[] = ['light', 'moderate', 'real', 'heavy', 'critical'];
const CHARACTERS: CharacterId[] = ['nudge', 'mudge', 'budge', 'hudge', 'judge'];
// The wordmark palette (src/design/palette.ts CHARACTER), lower-cased for matching.
const COLOR_KEY: Record<string, CharacterId> = {
  '#c9962e': 'nudge', '#3fae58': 'mudge', '#1e8f76': 'budge', '#1fa6c9': 'hudge', '#c9453a': 'judge',
};

export const DEFAULT_PROFILE: UserProfile = {
  workStartMinute: 9 * 60,
  workEndMinute: 17 * 60,
  sleepStartMinute: 23 * 60,
  wakeMinute: 7 * 60,
  briefMinute: 7 * 60 + 30,
  onboardedAt: null,
};

/** kv `profile.v1` (set in Phase 4's onboarding), validated field by field. */
export function profileFrom(kv: Record<string, string>): UserProfile {
  let raw: Record<string, unknown> = {};
  try {
    const v = JSON.parse(kv['profile.v1'] ?? '{}');
    if (v && typeof v === 'object') raw = v;
  } catch {
    // keep the defaults
  }
  const minute = (k: keyof UserProfile) => {
    const v = raw[k];
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1440 ? v : (DEFAULT_PROFILE[k] as number);
  };
  return {
    workStartMinute: minute('workStartMinute'),
    workEndMinute: minute('workEndMinute'),
    sleepStartMinute: minute('sleepStartMinute'),
    wakeMinute: minute('wakeMinute'),
    briefMinute: minute('briefMinute'),
    onboardedAt: typeof raw.onboardedAt === 'string' ? raw.onboardedAt : null,
  };
}

/** A subtask's text as a title: its first line, trimmed ('' when it has none or is gone). */
export function subtaskTitle(body: string | undefined): string {
  return (body ?? '').split('\n')[0].trim();
}

/**
 * `me`: who's signed in (shared Spaces). A time assigned to someone else — and its check-ins — isn't part of this
 * person's day (Today, Calendar, the widget, nudges): it's on theirs. Unassigned times are everyone's.
 */
export function toEngine(
  s: { folders: Record<string, FolderIn>; schedules: Record<string, ScheduleIn>; occurrences: Record<string, ScheduleBlock>; blocks?: Record<string, { body: string }> },
  now: Date,
  me: string | null = null,
): {
  goals: Goal[];
  schedules: Schedule[];
  stored: ScheduleBlock[];
  colors: Record<string, string>;
  anytime: { folderId: string; title: string; date: string | null; days: number[] }[];
  /** Schedule id → the subtask's text, for a subtask's time (the folder's own times keep the folder's title). */
  scheduleTitles: Record<string, string>;
  /** Done folders' past check-ins: finished work stays visible on the days it happened (never in the engines). */
  history: { block: ScheduleBlock; title: string; color: string | null }[];
} {
  const live = Object.values(s.folders).filter((f) => f.completedAt === null);
  const liveIds = new Set(live.map((f) => f.id));
  const theirs = (to: string | null | undefined) => !!to && !!me && to !== me;
  const rows = Object.values(s.schedules).filter((x) => liveIds.has(x.folderId) && !theirs(x.assignedTo));
  const othersTimes = new Set(Object.values(s.schedules).filter((x) => theirs(x.assignedTo)).map((x) => x.id));
  const mine = (o: ScheduleBlock) => !theirs(o.assignedTo) && !(o.scheduleId && othersTimes.has(o.scheduleId));
  // The goal's length and travel are the folder's own time's (a subtask's time only when it has none).
  const byFolder = new Map([...rows.filter((x) => x.blockId), ...rows.filter((x) => !x.blockId)].map((x) => [x.folderId, x]));

  const goals: Goal[] = live.map((f) => {
    const sc = byFolder.get(f.id);
    const band = f.gravity && f.gravity >= 1 && f.gravity <= 5 ? f.gravity - 1 : null;
    const character = band === null ? 'budge' : CHARACTERS[band];
    return {
      id: f.id,
      title: f.title || 'Untitled',
      kind: 'habit',
      gravity: band === null ? 'moderate' : GRAVITY[band],
      characterRecommended: character,
      characterConfirmed: character,
      state: 'active',
      recoverability: 'movable',
      dateHardness: 'rolling',
      // Every weekly time the folder has (a rota can hold several): the distinct days, together.
      cadencePerWeek: Math.max(1, new Set(rows.filter((x) => x.folderId === f.id && x.recur === 'weekly').flatMap((x) => x.days)).size),
      sessionMinutes: sc?.durationMinutes ?? 60,
      travelMinutes: sc?.travelMinutes ?? null,
      travelSource: sc?.travelSource ?? null,
      createdAt: new Date(f.createdAt).toISOString(),
    };
  });

  const scheduleTitles: Record<string, string> = {};
  for (const x of rows) {
    const t = x.blockId ? subtaskTitle(s.blocks?.[x.blockId]?.body) : '';
    if (t) scheduleTitles[x.id] = t;
  }
  const schedules: Schedule[] = [];
  const anytime: { folderId: string; title: string; date: string | null; days: number[] }[] = [];
  for (const x of rows) {
    if (x.startMinute === null) {
      anytime.push({ folderId: x.folderId, title: scheduleTitles[x.id] ?? (s.folders[x.folderId].title || 'Untitled'), date: x.date, days: x.days });
      continue;
    }
    schedules.push({
      id: x.id,
      goalId: x.folderId,
      recur: x.recur,
      days: x.recur === 'weekly' ? x.days : [],
      date: x.recur === 'once' ? x.date : null,
      startMinute: x.startMinute,
      durationMinutes: x.durationMinutes ?? 60,
      createdAt: now.toISOString(),
    });
  }

  const colors: Record<string, string> = {};
  for (const f of live) {
    const key = f.color ? COLOR_KEY[f.color.toLowerCase()] : undefined;
    if (key) colors[f.id] = key;
  }

  const stored = Object.values(s.occurrences).filter((o) => liveIds.has(o.goalId) && mine(o));
  const today = localDateKey(0, now);
  const history = Object.values(s.occurrences)
    .filter((o) => !liveIds.has(o.goalId) && s.folders[o.goalId] && o.date < today && mine(o))
    .map((block) => {
      const f = s.folders[block.goalId];
      const key = f.color ? COLOR_KEY[f.color.toLowerCase()] : undefined;
      return { block, title: f.title || 'Untitled', color: key ?? null };
    });
  return { goals, schedules, stored, colors, anytime, scheduleTitles, history };
}
