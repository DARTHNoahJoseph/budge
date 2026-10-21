/**
 * Budge 1 import — turns a read Budge 1 board into the Budge 2 rows to insert (spec "Turning it into Budge 2
 * rows"). Pure: no store, no clock (today/now come in). Rows use the store's column encodings exactly
 * (see folderRow / blockRow / spaceRow / scheduleRow in src/data/store.ts): booleans 0/1, times as ms,
 * schedule `days` as comma-joined text, and only 'once' / 'weekly' schedules — Budge 2 has no 'daily'
 * schedule, every day is weekly on all seven days (as capture/parse.ts makes it).
 */
import type { Row, Table } from '../../data/rows';
import { CHARACTER } from '../../design/palette';
import { S } from '../../strings';
import { durationBetween, weekdayOf } from '../services/schedules';
import { colorForGravity } from '../folder/urgency';
import type { B1Board, B1Idea } from './read';

export type PlanInput = {
  board: B1Board;
  today: string /* YYYY-MM-DD */;
  now: number /* ms */;
  spaces: { id: string; name: string; position: number }[]; // Budge 2's spaces
  shared: ReadonlySet<string>; // Budge 2 space ids that are shared
  imported: ReadonlySet<string>; // from kv import.budge1.ids
  existing: ReadonlySet<string>; // Budge 2 folder ids present now
};
export type Summary = {
  folders: number; done: number; spacesMatched: number; spacesMade: number;
  schedules: number; logDays: number; skipped: number;
  /** The board's daily log folder is made too (it isn't in `folders`, which counts ideas). */
  logFolder: boolean;
  monthly: { title: string; date: string }[]; dropped: string[] /* folder titles */;
};
export type Plan = { rows: { table: Table; row: Row }[]; imported: string[] /* the new full kv array */; summary: Summary };

const DAYLOGS = 'daylogs';
const STEP = 1024;
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
/** Budge 1 colors a thing by character name ('hudge'); here a color is a hex. Unknown → null. */
const colorOf = (v: unknown): string | null => {
  const s = str(v)?.trim();
  if (!s) return null;
  if (/^#[0-9a-f]{6}$/i.test(s)) return s;
  const k = s.toLowerCase();
  return k in CHARACTER ? CHARACTER[k as keyof typeof CHARACTER] : null;
};
/** Budge 1's character name was also how much the idea mattered: Nudge 1 … Judge 5 here. Anything else: none. */
const URGENCY = ['nudge', 'mudge', 'budge', 'hudge', 'judge'];
const gravityOf = (v: unknown): number | null => {
  const i = URGENCY.indexOf(str(v)?.trim().toLowerCase() ?? '');
  return i < 0 ? null : i + 1;
};
const ms = (v: unknown): number | null => {
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : null;
};
const fold = (name: string) => name.trim().toLowerCase();
const pos = (i: number) => (i + 1) * STEP;

function ymd(date: unknown): [number, number, number] | null {
  const m = typeof date === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(date) : null;
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return mo >= 1 && mo <= 12 && d >= 1 && d <= daysIn(y, mo) ? [y, mo, d] : null;
}
const daysIn = (y: number, mo: number) => new Date(Date.UTC(y, mo, 0)).getUTCDate();
const pad = (n: number) => String(n).padStart(2, '0');
const key = (y: number, mo: number, d: number) => `${y}-${pad(mo)}-${pad(d)}`;

/** A day at 12:00 local — the time a note gets when Budge 1 only knew its date. */
const noonOf = (date: [number, number, number]) => new Date(date[0], date[1] - 1, date[2], 12).getTime();

/** 'HH:MM' → minutes after midnight, or null. */
function minute(v: unknown): number | null {
  const m = typeof v === 'string' ? /^(\d{1,2}):(\d{2})$/.exec(v) : null;
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  return h < 24 && mi < 60 ? h * 60 + mi : null;
}

/** The monthly date's day of month, on or after today: this month if not yet passed, else next; clamped. */
function nextMonthly(day: number, today: [number, number, number]): string {
  let [y, mo] = today;
  if (day < today[2]) {
    mo += 1;
    if (mo > 12) [y, mo] = [y + 1, 1];
  }
  return key(y, mo, Math.min(day, daysIn(y, mo)));
}

type Sched = { recur: 'once' | 'weekly'; days: number[]; date: string | null; monthly: boolean };

function readRecurrence(s: Record<string, unknown>, today: [number, number, number]): Sched | null {
  const date = ymd(s.date);
  const dateKey = date ? key(...date) : null;
  switch (s.recur) {
    case 'daily':
      return { recur: 'weekly', days: EVERY_DAY, date: null, monthly: false };
    case 'weekly': {
      const days = Array.isArray(s.days) ? s.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6) : [];
      if (days.length) return { recur: 'weekly', days: [...new Set(days)].sort((a, b) => a - b), date: null, monthly: false };
      return dateKey ? { recur: 'weekly', days: [weekdayOf(dateKey)], date: null, monthly: false } : null;
    }
    case 'once':
    case undefined:
    case null:
      return dateKey ? { recur: 'once', days: [], date: dateKey, monthly: false } : null;
    case 'monthly':
      return date ? { recur: 'once', days: [], date: nextMonthly(date[2], today), monthly: true } : null;
    default:
      return null;
  }
}

export function planBudge1(input: PlanInput): Plan {
  const { board, now, shared, imported, existing } = input;
  const today = ymd(input.today) ?? ymd(new Date(now).toISOString().slice(0, 10))!;
  const rows: Plan['rows'] = [];
  const summary: Summary = { folders: 0, done: 0, spacesMatched: 0, spacesMade: 0, schedules: 0, logDays: 0, logFolder: false, skipped: 0, monthly: [], dropped: [] };
  const added: string[] = [];

  // Which ideas come across.
  const ideas: [string, B1Idea][] = [];
  for (const [id, idea] of Object.entries(board.ideas)) {
    if (imported.has(id) || existing.has(`b1:${id}`)) {
      summary.skipped += 1;
      if (!imported.has(id)) added.push(id); // already here, so the id set says so too
    } else ideas.push([id, idea]);
  }

  // Spaces: a Budge 1 space (with a name) used by an incoming idea → the unshared space an earlier import made for it,
  // else an unshared Budge 2 space of that name, else a new one.
  const spaceName = (sid: unknown): string | null => {
    const sp: unknown = typeof sid === 'string' && Object.prototype.hasOwnProperty.call(board.spaces, sid) ? board.spaces[sid] : null;
    const name = isObj(sp) ? str(sp.name)?.trim() : null;
    return name ? name : null;
  };
  const used = new Set<string>();
  for (const [, idea] of ideas) {
    if (Array.isArray(idea.spaces)) for (const sid of idea.spaces) if (spaceName(sid)) used.add(sid as string);
  }
  const target = new Map<string, string>(); // Budge 1 space id → Budge 2 space id
  const toMake: string[] = [];
  const freeId = new Map<string, string>(); // Budge 1 space id → the id a new space for it gets
  const have = new Set(input.spaces.map((s) => s.id));
  for (const sid of used) {
    // The space an earlier import made (`b1s:<sid>`, or `~2`, `~3`… after that one was shared), even if renamed since;
    // a shared id is passed over, never written to — even with no row here (shared, then the import undone).
    let id = `b1s:${sid}`;
    for (let n = 2; shared.has(id); n++) id = `b1s:${sid}~${n}`;
    const name = fold(spaceName(sid)!);
    const open = have.has(id) ? id : input.spaces.find((s) => fold(s.name) === name && !shared.has(s.id))?.id;
    if (open) {
      target.set(sid, open);
      summary.spacesMatched += 1;
    } else {
      toMake.push(sid);
      freeId.set(sid, id);
    }
  }
  const order = (sid: string) => {
    const o = board.spaces[sid].order;
    return typeof o === 'number' && Number.isFinite(o) ? o : Infinity;
  };
  toMake.sort((a, b) => order(a) - order(b) || cmp(a, b));
  let last = input.spaces.reduce<number | null>((m, s) => (m === null || s.position > m ? s.position : m), null);
  for (const sid of toMake) {
    const name = spaceName(sid)!;
    const taken = input.spaces.some((s) => fold(s.name) === fold(name)); // only by shared spaces, or it would have matched
    const position = last === null ? STEP : last + STEP;
    last = position;
    const id = freeId.get(sid)!;
    rows.push({ table: 'spaces', row: { id, name: taken ? S.budge1.spaceFromBudge1(name) : name, color: colorOf(board.spaces[sid].color) ?? CHARACTER.budge, position, symbol: null } });
    target.set(sid, id);
    summary.spacesMade += 1;
  }

  // Folders.
  for (const [ideaId, idea] of ideas) {
    const fid = `b1:${ideaId}`;
    const title = str(idea.title)?.trim() || S.untitled;
    const created = ms(idea.createdAt);
    const updated = ms(idea.updatedAt);
    const done = idea.completed === true;
    const gravity = gravityOf(idea.color); // urgency is the only color: no character name → no color, no gravity
    rows.push({
      table: 'folders',
      row: {
        id: fid, title, color: colorForGravity(gravity), symbol: null, gravity, pinned: 0, pin_order: null,
        created_at: created ?? updated ?? now, touched_at: updated ?? created ?? now,
        completed_at: done ? (ms(idea.completedAt) ?? updated ?? now) : null, deleted_at: null,
        kind: idea.kind === 'habit' || idea.kind === 'task' ? idea.kind : null, notes_custom: 0,
      },
    });
    summary.folders += 1;
    if (done) summary.done += 1;
    added.push(ideaId);

    // Blocks: note paragraphs, then the day log.
    const blocks: { id: string; body: string; createdAt: number }[] = [];
    const notes = str(idea.notes);
    if (notes) {
      notes.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
        .forEach((body, k) => blocks.push({ id: `${fid}:n${k}`, body, createdAt: created ?? updated ?? now }));
    }
    const log = (Array.isArray(idea.dayLog) ? idea.dayLog : [])
      .filter(isObj)
      .map((e) => ({ date: ymd(e.date), text: str(e.text)?.trim() ?? '', createdAt: str(e.createdAt) ?? '' }))
      .filter((e): e is { date: [number, number, number]; text: string; createdAt: string } => !!e.date && !!e.text)
      .sort((a, b) => cmp(key(...a.date), key(...b.date)) || cmp(a.createdAt, b.createdAt));
    log.forEach((e, k) => blocks.push({ id: `${fid}:l${k}`, body: e.text, createdAt: ms(e.createdAt) ?? noonOf(e.date) }));
    blocks.forEach((b, i) => rows.push({
      table: 'blocks',
      row: { id: b.id, folder_id: fid, kind: 'text', body: b.body, checked: 0, position: pos(i), created_at: b.createdAt, edited_at: null, pinned: 0 },
    }));

    // Schedules.
    const ids = new Set<string>();
    (Array.isArray(idea.schedules) ? idea.schedules : []).forEach((s: unknown, i) => {
      const r = isObj(s) ? readRecurrence(s, today) : null;
      if (!r) {
        summary.dropped.push(title);
        return;
      }
      const own = isObj(s) ? str(s.id) : null;
      let sid = own && !ids.has(own) ? own : String(i);
      while (ids.has(sid)) sid += '~';
      ids.add(sid);
      const start = minute((s as Record<string, unknown>).time);
      const end = minute((s as Record<string, unknown>).endTime);
      const length = end === null || start === null ? 0 : durationBetween(start, end);
      rows.push({
        table: 'schedules',
        row: {
          id: `${fid}:${sid}`, folder_id: fid, recur: r.recur, days: r.days.join(','), date: r.date,
          start_minute: start, duration_minutes: start === null ? null : length || 60,
          travel_minutes: null, travel_source: null, assigned_to: null,
        },
      });
      summary.schedules += 1;
      if (r.monthly) summary.monthly.push({ title, date: r.date! });
    });

    // Spaces (never a shared one: target only holds unshared matches and new spaces).
    const into = new Set<string>();
    if (Array.isArray(idea.spaces)) for (const sid of idea.spaces) if (typeof sid === 'string' && target.has(sid)) into.add(target.get(sid)!);
    for (const space_id of into) rows.push({ table: 'folder_spaces', row: { folder_id: fid, space_id } });
  }

  // The board's daily log: one folder, Home only.
  const LOG_FOLDER = `b1:${DAYLOGS}`;
  if (!imported.has(DAYLOGS) && !existing.has(LOG_FOLDER)) {
    const days = Object.entries(board.daylogs as Record<string, unknown>)
      .map(([date, e]) => ({ date: ymd(date), text: (isObj(e) ? str(e.text)?.trim() : null) ?? '' }))
      .filter((e): e is { date: [number, number, number]; text: string } => !!e.date && !!e.text)
      .sort((a, b) => cmp(key(...a.date), key(...b.date)));
    if (days.length) {
      rows.push({
        table: 'folders',
        row: { id: LOG_FOLDER, title: S.budge1.dailyLogTitle, color: null, symbol: null, gravity: null, pinned: 0, pin_order: null, created_at: now, touched_at: now, completed_at: null, deleted_at: null, kind: null, notes_custom: 0 },
      });
      days.forEach((e, i) => rows.push({
        table: 'blocks',
        row: { id: `${LOG_FOLDER}:${key(...e.date)}`, folder_id: LOG_FOLDER, kind: 'text', body: e.text, checked: 0, position: pos(i), created_at: noonOf(e.date), edited_at: null, pinned: 0 },
      }));
      summary.logDays = days.length;
      summary.logFolder = true;
      added.push(DAYLOGS);
    }
  } else if (!imported.has(DAYLOGS)) added.push(DAYLOGS);

  return { rows, imported: [...new Set([...imported, ...added])].sort(), summary };
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
