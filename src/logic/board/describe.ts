/** Budge 2 — a schedule in plain words: "Tomorrow · 5pm", "Mon & Wed · 7am", "Weekdays · 6–7am". */
import { formatMinute } from '../services/time';

type Sched = { recur: 'once' | 'weekly'; days: number[]; date: string | null; startMinute: number | null; durationMinutes: number | null };

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseIso(d: string): Date {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day);
}

function list(names: string[]): string {
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}

function timeOf(start: number, duration: number | null): string {
  if (!duration) return formatMinute(start);
  const end = (start + duration) % 1440;
  const a = formatMinute(start);
  const b = formatMinute(end);
  const sameHalf = start < 720 === end < 720;
  return sameHalf ? `${a.replace(/(am|pm)$/, '')}–${b}` : `${a}–${b}`;
}

export function describeSchedule(s: Sched, today: string): string {
  let when: string;
  if (s.recur === 'weekly') {
    const d = [...s.days].sort((a, b) => a - b).join(',');
    when = d === '0,1,2,3,4,5,6' ? 'Every day' : d === '1,2,3,4,5' ? 'Weekdays' : d === '0,6' ? 'Weekends' : list(s.days.map((x) => DAYS[x]));
  } else {
    const day = parseIso(s.date!);
    const t = parseIso(today);
    const diff = Math.round((day.getTime() - t.getTime()) / 86400000);
    when = diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : `${DAYS[day.getDay()]}, ${MONTHS[day.getMonth()]} ${day.getDate()}`;
  }
  return s.startMinute === null ? when : `${when} · ${timeOf(s.startMinute, s.durationMinutes)}`;
}
