/**
 * Budge — the check-in fan, as pure geometry.
 *
 * A point's choices fan out from the finger at 2, 3 and 4 o'clock (10, 9 and
 * 8 when there's no room on the right). Tap and they stay out; press and hold,
 * slide toward one and let go. The board page draws the same fan in its own
 * ES5 copy (src/idealog/layer.ts); keep the two in step.
 */

import type { PlannerBlock } from './week';

export const FAN_RADIUS = 100;
export const FAN_EDGE = 12;
/** The finger has to move this far off the centre before a choice lights up. */
export const FAN_DEADZONE = 28;
/** How far (radians, about 26°) the finger's direction may be from a choice. */
export const FAN_MAX_GAP = 0.45;

export interface FanOption {
  id: string;
  label: string;
  /** The main choice (Done): filled when the fan is tapped open. */
  go?: boolean;
  /** The gesture that does this without the fan (Linear's menus show their shortcut). */
  hint?: string;
}

/** The choices a point offers right now — none when it can't be checked in. */
export function fanOptions(b: PlannerBlock): FanOption[] {
  if (!b.actionable) return [];
  if (b.status === 'pending') {
    const opts: FanOption[] = [
      { id: 'done', label: 'Done ✓', go: true, hint: 'swipe →' },
      { id: 'missed', label: 'Not today', hint: 'swipe ←' },
    ];
    // Only offer a move that can actually happen, named for where it goes.
    if (b.postpone)
      opts.push({ id: 'postpone', label: b.postpone === 'tomorrow' ? 'Tomorrow' : 'Later this week' });
    return opts;
  }
  if (b.status === 'missed' && b.recovery.length) {
    return b.recovery.map((o) => ({
      id: 'recover:' + o.id,
      label: o.id === 'tomorrow' ? 'Tomorrow' : o.id === 'this-week' ? 'Later this week' : 'Let it go',
    }));
  }
  return [];
}

export interface FanPlacement {
  /** Centre of each choice, in the same coordinates as the finger. */
  items: Array<{ x: number; y: number }>;
  /** True when the fan opened to the left (10, 9, 8 o'clock). */
  flipped: boolean;
}

/** Where each choice sits. sizes: each choice's width and height. */
export function placeFan(
  x: number,
  y: number,
  sizes: Array<{ w: number; h: number }>,
  screen: { w: number; h: number },
): FanPlacement {
  const widest = Math.max(0, ...sizes.map((s) => s.w));
  const flipped =
    x + FAN_RADIUS + widest / 2 > screen.w - FAN_EDGE && x - FAN_RADIUS - widest / 2 >= FAN_EDGE;
  const items = sizes.map((s, i) => {
    const rad = ((-30 + 30 * i) * Math.PI) / 180;
    const ix = x + (flipped ? -1 : 1) * Math.cos(rad) * FAN_RADIUS;
    return {
      x: Math.max(FAN_EDGE + s.w / 2, Math.min(screen.w - FAN_EDGE - s.w / 2, ix)),
      y: y + Math.sin(rad) * FAN_RADIUS,
    };
  });
  // Near the top or bottom, move the whole fan rather than squash it.
  let top = Infinity;
  let bottom = -Infinity;
  items.forEach((it, i) => {
    top = Math.min(top, it.y - sizes[i].h / 2);
    bottom = Math.max(bottom, it.y + sizes[i].h / 2);
  });
  const shift =
    top < FAN_EDGE ? FAN_EDGE - top : bottom > screen.h - FAN_EDGE ? screen.h - FAN_EDGE - bottom : 0;
  return { items: items.map((it) => ({ x: it.x, y: it.y + shift })), flipped };
}

function angleGap(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return Math.abs(d);
}

/** Which choice the held finger points at, or -1 (still in the middle, or
 *  pointing at none of them — letting go there cancels). */
export function pickChoice(
  start: { x: number; y: number },
  finger: { x: number; y: number },
  items: Array<{ x: number; y: number }>,
): number {
  const dx = finger.x - start.x;
  const dy = finger.y - start.y;
  if (Math.hypot(dx, dy) <= FAN_DEADZONE) return -1;
  const a = Math.atan2(dy, dx);
  let best = -1;
  let bestGap = FAN_MAX_GAP;
  items.forEach((it, i) => {
    const g = angleGap(a, Math.atan2(it.y - start.y, it.x - start.x));
    if (g < bestGap) {
      bestGap = g;
      best = i;
    }
  });
  return best;
}
