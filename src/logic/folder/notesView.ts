/**
 * Budge 2 — how a folder's notes are laid out (notes as messages): the pinned ones first, in the order the person set
 * (by position); then every other note newest first, undated ones last. No day headers. Under each note, when it was
 * written (noteMeta); a scheduled subtask's chip (scheduleLabel); and where a note's options fan out (noteFanSpots).
 * Fixed English names and a 12-hour clock. Pure.
 */
import type { Block } from '../../data/store';
import { S } from '../../strings';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const EDITED_AFTER_MS = 60_000;

const dayName = (d: Date) => `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
const clock = (h: number, m: number) => `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;

function byPosition(a: Block, b: Block): number {
  return a.position - b.position;
}
function newestFirst(a: Block, b: Block): number {
  // Undated last; ties keep position order.
  if (a.createdAt === null || b.createdAt === null) {
    if (a.createdAt === b.createdAt) return byPosition(a, b);
    return a.createdAt === null ? 1 : -1;
  }
  return b.createdAt - a.createdAt || byPosition(a, b);
}

export function notesView(blocks: Block[]): { pinned: Block[]; rest: Block[] } {
  return {
    pinned: blocks.filter((b) => b.pinned).sort(byPosition),
    rest: blocks.filter((b) => !b.pinned).sort(newestFirst),
  };
}

/** "Tue 14 Oct · 3:42 PM", plus " · edited" when its text changed over a minute after it was made; null if undated. */
export function noteTime(b: Block): string | null {
  if (b.createdAt === null) return null;
  const d = new Date(b.createdAt);
  const edited = b.editedAt !== null && b.editedAt - b.createdAt > EDITED_AFTER_MS;
  return `${dayName(d)} · ${clock(d.getHours(), d.getMinutes())}${edited ? ' · edited' : ''}`;
}

/** The line under every note: when it was written, or that it's from before notes were dated. */
export function noteMeta(b: Block): string {
  return noteTime(b) ?? S.card.note.undated;
}

/** A scheduled subtask's chip: "Fri 24 Oct · 10:00 AM", or "Fri 24 Oct" with no time. */
export function scheduleLabel(date: string, startMinute: number | null): string {
  const [y, m, d] = date.split('-').map(Number);
  const day = dayName(new Date(y, m - 1, d));
  return startMinute === null ? day : `${day} · ${clock(Math.floor(startMinute / 60) % 24, startMinute % 60)}`;
}

/** The note fan's size: how far the options sit from the touch (farther for six, so names don't touch), and each option's box. */
export const FAN = { radius: 74, wideRadius: 96, itemW: 72, itemH: 54 } as const;

/** How far out a fan of `count` options sits. */
export const fanRadius = (count: number) => (count > 5 ? FAN.wideRadius : FAN.radius);
/** Room kept between an option's box and the card's edge. */
const EDGE = 6;

type Point = { x: number; y: number };
type Box = { x: number; y: number; width: number; height: number };

/**
 * Where a note's options fan out: around the touch, evenly from 9 o'clock over the top to 3 o'clock, the whole fan
 * nudged so every option stays inside the card (a card too small for it centres it). Same coordinates as `card`.
 */
export function noteFanSpots(touch: Point, card: Box, count: number): { origin: Point; spots: Point[] } {
  const R = fanRadius(count);
  const clamp = (v: number, lo: number, hi: number, mid: number) => (lo > hi ? mid : Math.min(Math.max(v, lo), hi));
  const origin = {
    x: clamp(touch.x, card.x + R + FAN.itemW / 2 + EDGE, card.x + card.width - R - FAN.itemW / 2 - EDGE, card.x + card.width / 2),
    y: clamp(touch.y, card.y + R + FAN.itemH / 2 + EDGE, card.y + card.height - FAN.itemH / 2 - EDGE, card.y + card.height / 2),
  };
  const spots = Array.from({ length: count }, (_, j) => {
    const a = ((count === 1 ? 90 : 180 - (180 * j) / (count - 1)) * Math.PI) / 180;
    return { x: Math.round(origin.x + Math.cos(a) * R), y: Math.round(origin.y - Math.sin(a) * R) };
  });
  return { origin, spots };
}
