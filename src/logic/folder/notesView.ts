/**
 * Budge 2 — how a folder's notes are laid out: pinned first, then the rest newest first under day headers, or in the
 * person's own order (by position, no headers). Fixed English names and a 12-hour clock. Pure.
 */
import type { Block } from '../../data/store';

export type NoteRow = { kind: 'header'; label: string; id: string } | { kind: 'note'; block: Block };

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const EDITED_AFTER_MS = 60_000;

const key = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayName = (d: Date) => `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;

function shiftKey(date: string, by: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return key(new Date(y, m - 1, d + by));
}

function byPosition(a: Block, b: Block): number {
  return a.position - b.position;
}
function newestFirst(a: Block, b: Block): number {
  // Undated last; ties keep the person's position order.
  if (a.createdAt === null || b.createdAt === null) {
    if (a.createdAt === b.createdAt) return byPosition(a, b);
    return a.createdAt === null ? 1 : -1;
  }
  return b.createdAt - a.createdAt || byPosition(a, b);
}

function dayLabel(created: Date, today: string): string {
  const k = key(created);
  if (k === today) return 'Today';
  if (k === shiftKey(today, -1)) return 'Yesterday';
  const base = dayName(created);
  return created.getFullYear() === Number(today.slice(0, 4)) ? base : `${base} ${created.getFullYear()}`;
}

export function notesView(
  blocks: Block[],
  custom: boolean,
  today: string,
): { pinned: Block[]; rest: NoteRow[]; ordered: boolean } {
  const cmp = custom ? byPosition : newestFirst;
  const pinned = blocks.filter((b) => b.pinned).sort(cmp);
  const others = blocks.filter((b) => !b.pinned).sort(cmp);
  if (custom) return { pinned, rest: others.map((block) => ({ kind: 'note', block })), ordered: true };

  const rest: NoteRow[] = [];
  let current: string | null = null;
  for (const block of others) {
    if (block.createdAt !== null) {
      const created = new Date(block.createdAt);
      const k = key(created);
      if (k !== current) {
        current = k;
        rest.push({ kind: 'header', label: dayLabel(created, today), id: `day:${k}` });
      }
    }
    rest.push({ kind: 'note', block });
  }
  return { pinned, rest, ordered: false };
}

/** "Tue 14 Oct · 3:42 PM", plus " · edited" when its text changed over a minute after it was made; null if undated. */
export function noteTime(b: Block): string | null {
  if (b.createdAt === null) return null;
  const d = new Date(b.createdAt);
  const h = d.getHours();
  const clock = `${h % 12 === 0 ? 12 : h % 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  const edited = b.editedAt !== null && b.editedAt - b.createdAt > EDITED_AFTER_MS;
  return `${dayName(d)} · ${clock}${edited ? ' · edited' : ''}`;
}
