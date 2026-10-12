/**
 * "Tell Budge": what someone says (or types) becomes what Budge would do — shown first, done in one step, undoable.
 * Rules only, on the phone ("Budge computes"; nothing is sent anywhere). It reads:
 *  - a schedule into a Space: "put my work schedule into my work space for the next two weeks: Monday and Wednesday
 *    nine to five, Friday ten to two" → the Work folder, in Work, with one time per shift;
 *  - repeats when no span is given: "piano every Tuesday and Thursday 6 to 7pm";
 *  - a list into a folder: "add milk, eggs and bread to my groceries" → checklist lines;
 *  - a new Space: "make a space called Side projects";
 *  - anything else as a thought, read the way Capture reads it ("call mom tomorrow at 5").
 * Pure.
 */
import { parseCapture, type ParsedSchedule } from '../capture/parse';
import { addDays, weekdayOf } from '../services/schedules';
import { localDateKey } from '../services/time';
import { describeSchedule } from '../board/describe';

export type PlanSchedule = { recur: 'once' | 'weekly'; days: number[]; date: string | null; startMinute: number | null; durationMinutes: number | null };
export type Plan = {
  space?: { id: string } | { name: string };
  folder: { id: string } | { title: string };
  schedules: PlanSchedule[];
  lines: { kind: 'check' | 'text'; body: string }[];
};
export type Understood =
  | { kind: 'plan'; plan: Plan; summary: string[] }
  | { kind: 'space'; name: string; summary: string[] }
  /** A button, by voice, on a folder that exists. */
  | { kind: 'action'; action: 'pin' | 'unpin' | 'done' | 'open'; folderId: string; summary: string[] }
  | { kind: 'action'; action: 'space'; folderId: string; spaceId: string; summary: string[] }
  | { kind: 'nothing' };
type Ctx = { now: Date; spaces: { id: string; name: string }[]; folders: { id: string; title: string }[] };

// ——— spoken numbers ———

const ONES: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50 };
const NUMWORD = `(?:${Object.keys(TENS).join('|')})(?:[- ](?:${Object.keys(ONES).slice(1, 10).join('|')}))?|${Object.keys(ONES).join('|')}`;

function wordToNumber(w: string): number {
  const parts = w.toLowerCase().split(/[- ]/);
  return parts.reduce((n, p) => n + (TENS[p] ?? ONES[p] ?? 0), 0);
}

/** Words just before a number that make it a time or a count of days (so "One Direction" stays words). */
const BEFORE = /(?:\b(?:at|from|to|till|until|by|next|past|around|about|before|after|for|every|and)\s+|\d\s+|:)$/i;
/** Words just after a number that make it a time or a count of days. */
const AFTER = /^\s*(?:am\b|pm\b|oclock\b|to\b|till\b|until\b|thru\b|through\b|thirty\b|fifteen\b|forty\b|fifty\b|twenty\b|oh\b|\d|:|weeks?\b|days?\b|hours?\b|minutes?\b|mins?\b|in the (?:morning|afternoon|evening)\b|$|[,.;]\s|[,.;]$)/i;

/** "nine thirty a.m. till two p.m." → "9:30 am till 2 pm"; "quarter past nine" → "9:15"; "two weeks" → "2 weeks". */
export function spokenNumbers(text: string): string {
  let s = text
    .replace(/\b([ap])\.\s?m(?:\.|\b)/gi, (_, x: string) => `${x.toLowerCase()}m`)
    .replace(/\s*o['’]clock\b/gi, ' oclock');
  const words = new RegExp(`\\b(${NUMWORD})\\b`, 'gi');
  // Twice: "ten thirty" — once "ten" is 10, "thirty" follows a number.
  for (let pass = 0; pass < 2; pass++) {
    s = s.replace(words, (m, _w, at: number, all: string) => (BEFORE.test(all.slice(Math.max(0, at - 24), at)) || AFTER.test(all.slice(at + m.length)) ? String(wordToNumber(m)) : m));
  }
  s = s
    .replace(/\s*\boclock\b/gi, '')
    .replace(/\bquarter past (\d{1,2})\b/gi, (_, h) => `${h}:15`)
    .replace(/\bhalf past (\d{1,2})\b/gi, (_, h) => `${h}:30`)
    .replace(/\bquarter to (\d{1,2})\b/gi, (_, h) => `${(Number(h) + 11) % 12 || 12}:45`)
    // "9 30", "10 15", "6 oh 5": an hour then its minutes, said apart.
    .replace(/\b(\d{1,2}) (?:oh )?(\d{1,2})\b(?=\s*(?:am|pm|to|till|until|,|\.|;|$|\s+(?:and|on|every|for|in|at)\b))/gi, (m, h, mm) =>
      Number(h) <= 24 && (/oh/i.test(m) ? Number(mm) < 10 : /^(15|30|45|[0-5][0-9])$/.test(mm) && mm.length === 2) ? `${h}:${String(mm).padStart(2, '0')}` : m,
    );
  return s;
}

// ——— pieces ———

const DAY_RE = /\b(sun|mon|tue|tues|wed|weds|thu|thur|thurs|fri|sat)(?:day|nesday|sday|rsday|urday)?(s)?\b/gi;
const DAY_INDEX: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const tidy = (s: string) => s.replace(/\s{2,}/g, ' ').replace(/^[\s,.:;!-]+|[\s,.:;!-]+$/g, '').trim();
const FILLER = /^(?:(?:hey|hi|ok(?:ay)?|so)\s+)?budge\b[,!.]?\s*|^(?:hey|ok(?:ay)?|so|um+|uh+|please|can you|could you|would you|i need to|i want to|i'd like to|i would like to|let's|go ahead and|just)\b[,]?\s*/i;

function stripFiller(s: string): string {
  let prev = '';
  let out = s.trim();
  while (out !== prev) {
    prev = out;
    out = out.replace(FILLER, '').trim();
  }
  return out;
}

function daysIn(seg: string): { days: number[]; every: boolean } {
  const l = seg.toLowerCase();
  if (/\b(every ?day|daily)\b/.test(l)) return { days: [0, 1, 2, 3, 4, 5, 6], every: true };
  if (/\bweekdays?\b/.test(l)) return { days: [1, 2, 3, 4, 5], every: true };
  if (/\bweekends?\b/.test(l)) return { days: [0, 6], every: true };
  // "Monday through Friday", "mon-fri": every day from one to the other.
  const range = /\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\s*(?:to|-|–|through|thru|till|until)\s*(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/.exec(l);
  if (range) {
    const a = DAY_INDEX[range[1]];
    const b = DAY_INDEX[range[2]];
    const days: number[] = [];
    for (let d = a; ; d = (d + 1) % 7) {
      days.push(d);
      if (d === b || days.length > 7) break;
    }
    return { days, every: true };
  }
  const days: number[] = [];
  let plural = false;
  for (const m of l.matchAll(DAY_RE)) {
    const d = DAY_INDEX[m[1].slice(0, 3)];
    if (d !== undefined && !days.includes(d)) days.push(d);
    if (m[2]) plural = true;
  }
  return { days, every: plural || /\bevery\b/.test(l) };
}

const withoutDays = (seg: string) =>
  seg.replace(DAY_RE, ' ').replace(/\b(every ?day|daily|weekdays?|weekends?|every|and|on)\b/gi, ' ');

function findSpace(text: string, ctx: Ctx): { space?: Plan['space']; rest: string } {
  const named = /\b(?:in|into|to|under|on|for)\s+(?:my|the|our|a)?\s*([a-z][a-z' ]{0,30}?)\s+space\b/i.exec(text);
  if (named) {
    const name = tidy(named[1]);
    const hit = ctx.spaces.find((s) => s.name.toLowerCase() === name.toLowerCase());
    return { space: hit ? { id: hit.id } : { name: cap(name) }, rest: text.replace(named[0], ' ') };
  }
  const at = /@([\w-]+)/.exec(text);
  if (at) {
    const hit = ctx.spaces.find((s) => s.name.toLowerCase().replace(/\s+/g, '') === at[1].toLowerCase());
    if (hit) return { space: { id: hit.id }, rest: text.replace(at[0], ' ') };
  }
  for (const sp of [...ctx.spaces].sort((a, b) => b.name.length - a.name.length)) {
    const esc = sp.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // A bare name only after "in"/"into" ("go to work" isn't the Work space).
    const m = new RegExp(`\\b(?:in|into)\\s+(?:my|the|our)?\\s*${esc}\\b`, 'i').exec(text);
    if (m) return { space: { id: sp.id }, rest: text.replace(m[0], ' ') };
  }
  return { rest: text };
}

/** "for the next 2 weeks", "next week", "this week": the dates a rota covers. */
function findSpan(text: string, now: Date): { from: string; days: number } | null {
  const today = localDateKey(0, now);
  const wd = weekdayOf(today);
  const toSunday = (7 - wd) % 7;
  let m = /\b(?:for|over|during)?\s*(?:the\s+)?next\s+(\d+)\s+weeks?\b/i.exec(text) ?? /\b(?:for|over)\s+(\d+)\s+weeks?\b/i.exec(text);
  if (m) return { from: today, days: 7 * Number(m[1]) };
  m = /\b(?:for|over)?\s*(?:the\s+)?next\s+(\d+)\s+days\b/i.exec(text);
  if (m) return { from: today, days: Number(m[1]) };
  if (/\bthis week and next\b/i.test(text)) return { from: today, days: toSunday + 8 };
  if (/\bnext week\b/i.test(text)) return { from: addDays(today, toSunday + 1), days: 7 };
  if (/\bthis week\b/i.test(text)) return { from: today, days: toSunday + 1 };
  return null;
}
const SPAN_RE = /\b(?:for|over|during)?\s*(?:the\s+)?(?:next\s+\d+\s+(?:weeks?|days)|\d+\s+weeks?|this week and next|next week|this week)\b/gi;

function findTitle(text: string): { title: string | null; rest: string } {
  const called = /\b(?:called|named|titled)\s+["“]?([^,.;:"”]+)["”]?/i.exec(text);
  if (called) return { title: cap(tidy(called[1])), rest: text.replace(called[0], ' ') };
  const sched = /\b(?:my|the|our)\s+([a-z]+(?:\s+[a-z]+)?)\s+(?:schedule|shifts?|rota|hours)\b/i.exec(text);
  if (sched) return { title: cap(tidy(sched[1])), rest: text.replace(sched[0], ' ') };
  return { title: null, rest: text };
}

const matchFolder = (title: string, ctx: Ctx) => ctx.folders.find((f) => f.title.trim().toLowerCase() === title.trim().toLowerCase());

type Entry = { days: number[]; every: boolean; date: string | null; start: number | null; dur: number | null };

function entriesIn(text: string, now: Date, spanned: boolean): { entries: Entry[]; words: string } {
  const segs = text
    .replace(/\b(?:till|until|'til|thru|through)\b/gi, 'to')
    .split(/[.;\n]+|(?<!\d):|:(?!\d)|,\s*(?:and\s+)?(?=(?:on\s+)?(?:every\s+)?(?:sun|mon|tue|wed|thu|fri|sat|weekdays|weekends|daily|tomorrow|today))|(?<=(?:\d|am|pm))\s+and\s+(?=(?:on\s+)?(?:every\s+)?(?:sun|mon|tue|wed|thu|fri|sat))/i);
  const entries: Entry[] = [];
  const words: string[] = [];
  const segsOut: string[] = [];
  for (const raw of segs) {
    const seg = raw
      .trim()
      // "this Saturday" is Saturday; "noon"/"midnight" in a span are hours.
      .replace(/\bthis\s+(?=(?:sun|mon|tue|wed|thu|fri|sat))/gi, '')
      .replace(/\bnoon\b/gi, '12pm')
      .replace(/\bmidnight\b/gi, '12am');
    if (!seg) continue;
    // Two spans in one ("9 to 12 and 1 to 5 tomorrow"): each its own time, with the same day.
    const spanRe = /(?:from\s+)?\b\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s*(?:to|-|–)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?\b/gi;
    const spans = seg.match(spanRe) ?? [];
    if (spans.length > 1) {
      const rest = seg.replace(spanRe, ' ').replace(/\band\b/gi, ' ');
      for (const sp of spans) segsOut.push(`${rest} ${sp}`);
      continue;
    }
    segsOut.push(seg);
  }
  for (const seg of segsOut) {
    const found = daysIn(seg);
    // Several days, or "every": Budge's own day list. One day said once ("next friday 5pm"): Capture's rules read it whole.
    // Within a span ("for next week"), any day named is that weekday in the span.
    const many = found.days.length > 1 || found.every || (spanned && found.days.length > 0);
    const { days, every } = many ? found : { days: [] as number[], every: false };
    // In a spoken schedule a bare "9 to 5" is a span of time (Capture only reads it so after "from").
    const timed = (many ? withoutDays(seg) : seg).replace(/(?<!from\s)\b(\d{1,2})(:\d{2})?\s*(?:to|-|–)\s*(\d{1,2})(:\d{2})?\b(?!\s*(?:am|pm))/gi, (_m, h1: string, m1 = '', h2: string, m2 = '') =>
      // "9 to 5:30": a later-looking start than end, both under 13 — morning to afternoon.
      Number(h1) > Number(h2) && Number(h1) <= 12 ? `from ${h1}${m1}am to ${h2}${m2}pm` : `from ${h1}${m1} to ${h2}${m2}`,
    );
    const p = parseCapture(timed, now, []);
    const hasDate = p.tokens.some((t) => t.kind === 'date' || t.kind === 'repeat');
    const start = p.schedule?.startMinute ?? null;
    const dur = p.schedule?.durationMinutes ?? null;
    if (days.length) entries.push({ days, every, date: null, start, dur });
    else if (p.schedule && (hasDate || start !== null)) {
      const s = p.schedule as ParsedSchedule;
      if (s.recur === 'weekly') entries.push({ days: s.days, every: true, date: null, start, dur });
      else entries.push({ days: [], every: false, date: s.date, start, dur });
    }
    const left = tidy(p.title.replace(/\b(and|on|at|from|every|to)\b\s*$/i, ''));
    if (left && !words.includes(left)) words.push(left);
  }
  return { entries, words: tidy(words.join(' ')) };
}

function expand(entries: Entry[], span: { from: string; days: number } | null, now: Date): PlanSchedule[] {
  const seen = new Set<string>();
  return expandAll(entries, span, now).filter((x) => {
    const k = `${x.recur}|${x.date}|${x.days.join(',')}|${x.startMinute}|${x.durationMinutes}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function expandAll(entries: Entry[], span: { from: string; days: number } | null, now: Date): PlanSchedule[] {
  const today = localDateKey(0, now);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const ahead = (date: string, start: number | null) => !(date === today && start !== null && start <= nowMin) && date >= today;
  if (span) {
    const out: PlanSchedule[] = [];
    for (let i = 0; i < span.days; i++) {
      const date = addDays(span.from, i);
      const wd = weekdayOf(date);
      const todays = entries
        .filter((e) => (e.date ? e.date === date : e.days.includes(wd)))
        .sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
      for (const e of todays) if (ahead(date, e.start)) out.push({ recur: 'once', days: [], date, startMinute: e.start, durationMinutes: e.dur });
    }
    return out;
  }
  return entries.map((e) => {
    if (e.date) return { recur: 'once', days: [], date: e.date, startMinute: e.start, durationMinutes: e.dur };
    if (e.every || e.days.length > 1) return { recur: 'weekly', days: [...e.days].sort((a, b) => a - b), date: null, startMinute: e.start, durationMinutes: e.dur };
    // One day, said once: its next one (today, if the time is still ahead).
    let date = today;
    for (let i = 0; i < 7; i++) {
      date = addDays(today, i);
      if (weekdayOf(date) === e.days[0] && ahead(date, e.start)) break;
    }
    return { recur: 'once', days: [], date, startMinute: e.start, durationMinutes: e.dur };
  });
}

function summarize(plan: Plan, ctx: Ctx): string[] {
  const out: string[] = [];
  if (plan.space) out.push('id' in plan.space ? `In ${ctx.spaces.find((s) => s.id === (plan.space as { id: string }).id)?.name ?? ''}` : `In a new Space: ${plan.space.name}`);
  out.push('id' in plan.folder ? `Into ${ctx.folders.find((f) => f.id === (plan.folder as { id: string }).id)?.title ?? ''}, as it is` : `A new folder: ${plan.folder.title}`);
  const today = localDateKey(0, ctx.now);
  const n = plan.schedules.length;
  if (n === 1) out.push(`When: ${describeSchedule(plan.schedules[0], today)}`);
  else if (n > 1) {
    const shown = plan.schedules.slice(0, 4).map((x) => describeSchedule(x, today));
    out.push(`${n} times: ${shown.join('; ')}${n > 4 ? `; and ${n - 4} more` : ''}`);
  }
  if (plan.lines.length) out.push(`${plan.lines.length === 1 ? '1 line' : `${plan.lines.length} lines`}: ${plan.lines.map((l) => l.body).join(', ')}`);
  return out;
}

// ——— the whole ———

export function understand(text: string, ctx: Ctx): Understood {
  // Long or odd input stays quick: one line, at most 2,000 characters.
  const said = stripFiller(spokenNumbers(text.slice(0, 2000).replace(/\n+/g, '. ').replace(/\s+/g, ' ')));
  if (!said) return { kind: 'nothing' };

  // A new Space.
  const mk = /^(?:make|create|add|start|set up)\s+(?:me\s+)?(?:a\s+)?(?:new\s+)?space\s+(?:called|named|for)?\s*(.+?)[.!]?$/i.exec(said);
  if (mk) {
    const name = cap(tidy(mk[1]));
    if (!name || ctx.spaces.some((s) => s.name.toLowerCase() === name.toLowerCase())) return { kind: 'nothing' };
    return { kind: 'space', name, summary: [`A new Space: ${name}`] };
  }

  // The buttons, by voice — only on a folder that exists (otherwise it's a thought).
  const folderIn = (words: string) => matchFolder(tidy(words.replace(/^(?:my|the|our)\s+/i, '')), ctx);
  const btn = /^(pin|unpin|open|show me|show)\s+(.+?)[.!]?$/i.exec(said);
  if (btn) {
    const f = folderIn(btn[2]);
    if (f) {
      const action = btn[1].toLowerCase() === 'unpin' ? 'unpin' : btn[1].toLowerCase() === 'pin' ? 'pin' : 'open';
      return { kind: 'action', action, folderId: f.id, summary: [`${action === 'open' ? 'Open' : cap(action)} ${f.title}`] };
    }
  }
  const done = /^(?:mark|check off|tick off|finish)\s+(.+?)(?:\s+as)?\s*(?:done|finished|complete|completed)?[.!]?$/i.exec(said);
  if (done && /\b(done|finished|complete|completed|check off|tick off|finish)\b/i.test(said)) {
    const f = folderIn(done[1]);
    if (f) return { kind: 'action', action: 'done', folderId: f.id, summary: [`Mark ${f.title} done`] };
  }
  const move = /^(?:move|put|add|file)\s+(.+?)\s+(?:to|into|in|under)\s+(?:my|the|our)?\s*(.+?)(?:\s+space)?[.!]?$/i.exec(said);
  if (move) {
    const f = folderIn(move[1]);
    const sp = ctx.spaces.find((x) => x.name.toLowerCase() === tidy(move[2]).toLowerCase());
    if (f && sp) return { kind: 'action', action: 'space', folderId: f.id, spaceId: sp.id, summary: [`Add ${f.title} to ${sp.name}`] };
  }

  const { space, rest: r1 } = findSpace(said, ctx);
  const span = findSpan(r1, ctx.now);
  const r2 = r1.replace(SPAN_RE, ' ');
  const { title: named, rest: r3 } = findTitle(r2);

  // A list into a folder: "add milk, eggs and bread to my groceries".
  const list = /^(?:add|put)\s+(.+?)\s+(?:to|on|in|into)\s+(?:my|the|our)?\s*([^,.;:]+?)\s*[.!]?$/i.exec(tidy(r3));
  const listTarget = list ? matchFolder(tidy(list[2]), ctx) : undefined;
  if (list && !named && (listTarget || (!/\d/.test(list[1]) && !daysIn(list[1]).days.length))) {
    const items = list[1].split(/\s*,\s*(?:and\s+)?|\s+and\s+/i).map((x) => cap(tidy(x))).filter(Boolean);
    const target = tidy(list[2]);
    const hit = matchFolder(target, ctx);
    const plan: Plan = { ...(space ? { space } : {}), folder: hit ? { id: hit.id } : { title: cap(target) }, schedules: [], lines: items.map((body) => ({ kind: 'check', body })) };
    return { kind: 'plan', plan, summary: summarize(plan, ctx) };
  }

  const body = r3.replace(/^\s*(?:put|add|enter|input|log|schedule|set up|save)\b\s*(?:it|them|this)?\b/i, ' ');
  const { entries, words } = entriesIn(body, ctx.now, !!span);
  const schedules = expand(entries, span, ctx.now);
  const spaceName = space ? ('id' in space ? ctx.spaces.find((s) => s.id === (space as { id: string }).id)?.name : space.name) : undefined;
  const title = named ?? (words ? cap(words) : spaceName ?? '');
  if (!title && !schedules.length) return { kind: 'nothing' };
  const hit = title ? matchFolder(title, ctx) : undefined;
  const plan: Plan = { ...(space ? { space } : {}), folder: hit ? { id: hit.id } : { title: title || 'Untitled' }, schedules, lines: [] };
  return { kind: 'plan', plan, summary: summarize(plan, ctx) };
}
