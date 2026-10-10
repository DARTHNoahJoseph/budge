/**
 * Budge 2 — capture understands plain words as you type: "tomorrow 5pm",
 * "every mon and wed 7am", "weekdays", "oct 12 noon", "5-6pm", "@Gym".
 * Rules only, no model ("Budge computes"). Every match is reported as a token
 * range into the original text (for highlighting) and removed from the title.
 *
 * Time without a day: today if it's still ahead, else tomorrow. A bare hour
 * ("at 7") is whichever of 7 am / 7 pm comes next. An explicit "today" keeps
 * today. A weekday is its next occurrence (today counts if the time is still
 * ahead); "next mon" is the one after that. A month/day in the past is next year.
 */

export type ParsedSchedule = {
  recur: 'once' | 'weekly';
  days: number[];
  date: string | null;
  startMinute: number | null;
  durationMinutes: number | null;
};
export type TokenKind = 'date' | 'time' | 'repeat' | 'space';
export type Parsed = {
  title: string;
  spaceIds: string[];
  schedule: ParsedSchedule | null;
  tokens: { start: number; end: number; kind: TokenKind }[];
};

const DAY_NAMES: [RegExp, number][] = [
  [/^sun(day)?$/, 0],
  [/^mon(day)?$/, 1],
  [/^tue(s|sday)?$/, 2],
  [/^wed(s|nesday)?$/, 3],
  [/^thu(r|rs|rsday)?$/, 4],
  [/^fri(day)?$/, 5],
  [/^sat(urday)?$/, 6],
];
const DAY = 'sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:s|nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const TIME = '(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?';

const dayIndex = (w: string): number => DAY_NAMES.find(([re]) => re.test(w))![1];

type Clock = { h: number; m: number; mer: 'am' | 'pm' | null; bare: boolean };
type DateSpec =
  | { kind: 'today' | 'tonight' | 'tomorrow' }
  | { kind: 'weekday'; day: number; next: boolean }
  | { kind: 'md'; month: number; day: number };

function pad(n: number) {
  return String(n).padStart(2, '0');
}
function iso(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** Minutes for a clock reading; `bare` hours are resolved later against the day. */
function minutesOf(c: Clock, preferPm: boolean): number {
  let h = c.h;
  if (c.mer === 'pm' && h < 12) h += 12;
  if (c.mer === 'am' && h === 12) h = 0;
  if (!c.mer && c.bare && h >= 1 && h <= 11 && preferPm) h += 12;
  return h * 60 + c.m;
}

export function parseCapture(text: string, now: Date, spaces: { id: string; name: string }[]): Parsed {
  const lower = text.toLowerCase();
  const used: [number, number][] = [];
  const tokens: Parsed['tokens'] = [];
  const free = (s: number, e: number) => used.every(([a, b]) => e <= a || s >= b);
  const take = (s: number, e: number, kind: TokenKind) => {
    used.push([s, e]);
    tokens.push({ start: s, end: e, kind });
  };
  /** Each match of `re` (global) whose range is still free; `group` picks the sub-range that becomes the token. */
  function each(re: RegExp, fn: (m: RegExpExecArray, s: number, e: number) => boolean | void) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(lower))) {
      const s = m.index;
      const e = s + m[0].length;
      if (free(s, e)) fn(m, s, e);
      if (m[0].length === 0) re.lastIndex++;
    }
  }

  // ---- @spaces: longest existing name wins; unknown names stay text.
  const spaceIds: string[] = [];
  const byLength = [...spaces].sort((a, b) => b.name.length - a.name.length);
  for (let i = lower.indexOf('@'); i >= 0; i = lower.indexOf('@', i + 1)) {
    if (i > 0 && !/\s/.test(lower.charAt(i - 1))) continue; // bob@home.com is an address, not a Space
    const rest = lower.slice(i + 1);
    const hit = byLength.find((sp) => {
      const n = sp.name.toLowerCase();
      return rest.startsWith(n) && !/[a-z0-9]/.test(rest.charAt(n.length));
    });
    if (hit && free(i, i + 1 + hit.name.length)) {
      take(i, i + 1 + hit.name.length, 'space');
      if (!spaceIds.includes(hit.id)) spaceIds.push(hit.id);
    }
  }

  // ---- repeats
  let repeat = null as number[] | null;
  const setRepeat = (days: number[], s: number, e: number) => {
    if (repeat) return;
    repeat = [...new Set(days)].sort((a, b) => a - b);
    take(s, e, 'repeat');
  };
  each(/\b(?:every\s+day|daily)\b/g, (_m, s, e) => setRepeat([0, 1, 2, 3, 4, 5, 6], s, e));
  each(/\b(?:every\s+weekday|weekdays)\b/g, (_m, s, e) => setRepeat([1, 2, 3, 4, 5], s, e));
  each(/\b(?:every\s+weekend|weekends)\b/g, (_m, s, e) => setRepeat([0, 6], s, e));
  each(new RegExp(`\\bevery\\s+((?:${DAY})(?:\\s*(?:,|and|&)\\s*(?:${DAY}))*)\\b`, 'g'), (m, s, e) =>
    setRepeat(m[1].split(/\s*(?:,|and|&)\s*/).map(dayIndex), s, e),
  );
  each(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)s\b/g, (m, s, e) => setRepeat([dayIndex(m[1])], s, e));

  // ---- dates
  let date = null as DateSpec | null;
  const setDate = (d: DateSpec, s: number, e: number) => {
    if (date) return;
    date = d;
    take(s, e, 'date');
  };
  each(/\b(today|tonight|tomorrow|tmrw)\b/g, (m, s, e) =>
    setDate({ kind: m[1] === 'tmrw' ? 'tomorrow' : (m[1] as 'today' | 'tonight' | 'tomorrow') }, s, e),
  );
  each(new RegExp(`\\b(${MONTH})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'g'), (m, s, e) =>
    setDate({ kind: 'md', month: MONTHS.indexOf(m[1].slice(0, 3)), day: Number(m[2]) }, s, e),
  );
  each(/\b(\d{1,2})\/(\d{1,2})\b(?!\s*(?:lbs?|oz|cups?|tsp|tbsp|kg|g|ml|l|in|inch(?:es)?|ft|mi|km|hrs?|of|an?)\b)/g, (m, s, e) => {
    const mo = Number(m[1]);
    const d = Number(m[2]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) setDate({ kind: 'md', month: mo - 1, day: d }, s, e);
  });
  each(new RegExp(`\\b(next\\s+|on\\s+|this\\s+)?(${DAY})\\b`, 'g'), (m, s, e) => {
    // "sat", "sun", "wed", "mon" are also words: they count after on/next/this or right before a time.
    const word = m[2];
    const ambiguous = /^(sun|sat|wed|mon)$/.test(word);
    const timeAfter = /^\s+(?:at\s+)?\d/.test(lower.slice(e));
    if (ambiguous && !m[1] && !timeAfter) return;
    const prefix = m[1] && !m[1].startsWith('next') ? m[1].length : 0;
    setDate({ kind: 'weekday', day: dayIndex(word), next: !!m[1] && m[1].startsWith('next') }, s + prefix, e);
  });

  // ---- times
  let start = null as Clock | null;
  let end = null as Clock | null;
  const clock = (h: string, m: string | undefined, mer: string | undefined, bare: boolean): Clock => ({
    h: Number(h), m: m ? Number(m) : 0, mer: (mer as 'am' | 'pm') ?? null, bare,
  });
  each(new RegExp(`\\b(from\\s+)?${TIME}\\s*(?:-|–|to)\\s*${TIME}\\b`, 'g'), (m, s, e) => {
    if (start) return;
    const a = clock(m[2], m[3], m[4], !m[3] && !m[4]);
    const b = clock(m[5], m[6], m[7], !m[6] && !m[7]);
    if (!m[1] && !a.mer && !b.mer) return; // "5-6" alone is too vague
    if (!a.mer && b.mer) {
      // "5-6pm": the start takes the end's half of the day if that keeps it before the end.
      const asPm = minutesOf({ ...a, mer: b.mer }, false);
      a.mer = asPm < minutesOf(b, false) ? b.mer : b.mer === 'pm' ? 'am' : 'pm';
      a.bare = false;
    }
    // "9 to 5": a bare pair whose start is the larger hour is a morning-to-afternoon span.
    if (a.bare && b.bare && a.h > b.h && a.h < 12) {
      a.mer = 'am';
      a.bare = false;
    }
    start = a;
    end = b;
    take(s + (m[1] ? m[1].length : 0), e, 'time');
  });
  each(/\b(noon|midnight)\b/g, (m, s, e) => {
    if (start) return;
    start = { h: m[1] === 'noon' ? 12 : 0, m: 0, mer: null, bare: false };
    take(s, e, 'time');
  });
  each(/\b(\d{1,2}):(\d{2})\s*(am|pm)?\b/g, (m, s, e) => {
    if (start) return;
    start = clock(m[1], m[2], m[3], false);
    take(s, e, 'time');
  });
  each(/\b(\d{1,2})\s*(am|pm)\b/g, (m, s, e) => {
    if (start) return;
    start = clock(m[1], undefined, m[2], false);
    take(s, e, 'time');
  });
  each(/\bat\s+(\d{1,2})\b(?![\/:.\d])/g, (m, s, e) => {
    if (start) return;
    const h = Number(m[1]);
    if (h > 23) return;
    start = clock(m[1], undefined, undefined, h >= 1 && h <= 11);
    take(e - m[1].length, e, 'time');
  });

  // ---- the schedule
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let schedule: ParsedSchedule | null = null;

  /** A bare hour away from today: 1–6 reads as afternoon, 7–11 as morning. */
  const usual = (c: Clock) => minutesOf(c, c.h >= 1 && c.h <= 6);
  /** A bare hour today: whichever of am/pm is still ahead; null if both have passed. */
  const aheadToday = (c: Clock): number | null => {
    const am = minutesOf(c, false);
    const pm = minutesOf(c, true);
    return am > nowMin ? am : pm > nowMin ? pm : null;
  };
  /** The end of a range: exact if it has am/pm, else the first time after the start (within 12 h). */
  const durationOf = (st: number): number | null => {
    if (!end) return null;
    const e = end as Clock;
    if (e.mer || !e.bare) return (minutesOf(e, false) - st + 1440) % 1440 || null;
    const a = minutesOf(e, false);
    const dur = [a, a + 720].map((x) => (x - st + 1440) % 1440).filter((d) => d > 0 && d <= 720);
    return dur.length ? Math.min(...dur) : null;
  };

  if (repeat) {
    const st = start ? usual(start as Clock) : null;
    schedule = { recur: 'weekly', days: repeat, date: null, startMinute: st, durationMinutes: st === null ? null : durationOf(st) };
  } else if (date || start) {
    let day = today;
    let st: number | null = null;
    const d = date as DateSpec | null;
    const s0 = start as Clock | null;
    if (!d) {
      // A time with no day: the next time it comes round.
      if (s0!.bare) {
        st = aheadToday(s0!);
        if (st === null) {
          st = usual(s0!);
          day = addDays(today, 1);
        }
      } else {
        st = minutesOf(s0!, false);
        if (st <= nowMin) day = addDays(today, 1);
      }
    } else if (d.kind === 'today' || d.kind === 'tonight') {
      // The user said today: keep today. A bare hour is the one still ahead (or the evening one).
      st = s0 ? (s0.bare ? aheadToday(s0) ?? minutesOf(s0, true) : minutesOf(s0, d.kind === 'tonight')) : d.kind === 'tonight' ? 1140 : null;
    } else if (d.kind === 'tomorrow') {
      day = addDays(today, 1);
      st = s0 ? (s0.bare ? usual(s0) : minutesOf(s0, false)) : null;
    } else if (d.kind === 'weekday') {
      let ahead = (d.day - today.getDay() + 7) % 7;
      if (d.next) ahead = (ahead === 0 ? 7 : ahead) + 7;
      if (ahead === 0 && s0) {
        // Today's weekday: today if the time is still ahead, else next week.
        const t = s0.bare ? aheadToday(s0) : minutesOf(s0, false) > nowMin ? minutesOf(s0, false) : null;
        if (t === null) ahead = 7;
        st = t ?? (s0.bare ? usual(s0) : minutesOf(s0, false));
      } else {
        st = s0 ? (s0.bare ? usual(s0) : minutesOf(s0, false)) : null;
      }
      day = addDays(today, ahead);
    } else if (d.kind === 'md') {
      day = new Date(today.getFullYear(), d.month, d.day);
      if (day < today) day = new Date(today.getFullYear() + 1, d.month, d.day);
      st = s0 ? (s0.bare ? usual(s0) : minutesOf(s0, false)) : null;
    }
    schedule = { recur: 'once', days: [], date: iso(day), startMinute: st, durationMinutes: st === null ? null : durationOf(st) };
  }

  // ---- the title: everything not understood, minus connector words left hanging before a match.
  const cut: [number, number][] = tokens.map(({ start: s, end: e }) => {
    const before = lower.slice(0, s);
    const m = /\b(at|on|from|by)\s+$/.exec(before);
    return [m ? m.index : s, e];
  });
  let title = '';
  let i = 0;
  for (const [s, e] of [...cut].sort((a, b) => a[0] - b[0])) {
    if (s > i) title += text.slice(i, s);
    i = Math.max(i, e);
  }
  title += text.slice(i);
  title = title.replace(/\s+/g, ' ').trim();
  for (let prev = ''; prev !== title; ) {
    prev = title;
    title = title.replace(/\s+(at|on|from|by)$/i, '').trim();
  }

  tokens.sort((a, b) => a.start - b.start);
  return { title, spaceIds, schedule, tokens };
}
