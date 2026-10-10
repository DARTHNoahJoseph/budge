/**
 * Budge 2 — what a touch on the orb means (spec §3.2). Tap = menu. Hold a third
 * of a second and let go = capture. Hold and move = drag the orb.
 *
 * The hold and the drag are told apart by movement *after* the hold: when the
 * hold fires, the tracker re-bases on where the finger is, so a finger rolling
 * a little as it presses still captures. Before the hold, moving past
 * PRE_HOLD_SLOP on either axis cancels, and a cancel is final — a slow swipe
 * never turns into a drag. Pure: the component feeds it times and positions.
 */

export const HOLD_MS = 300;
/** Movement after the hold that starts a drag (points, straight-line). */
export const MOVE_SLOP = 8;
/** Movement before the hold that cancels the touch (points, per axis — as Budge). */
export const PRE_HOLD_SLOP = 10;

export type OrbIntent = 'menu' | 'capture' | 'drag' | 'cancel';
export type OrbMove = 'none' | 'cancel' | 'startDrag' | 'drag';

export interface OrbTracker {
  down(t: number, x: number, y: number): void;
  /** The hold timer fired. Returns whether the touch is now held. */
  hold(t: number): boolean;
  move(t: number, x: number, y: number): OrbMove;
  up(t: number): OrbIntent;
  /** Whether the touch should refuse to be taken by another view. */
  keepTouch(): boolean;
  isCarrying(): boolean;
}

export function createOrbTracker(): OrbTracker {
  let t0 = 0, x0 = 0, y0 = 0, hx = 0, hy = 0, lx = 0, ly = 0;
  let held = false, cancelled = false, carrying = false;

  const becomeHeld = () => {
    held = true;
    hx = lx;
    hy = ly;
  };

  return {
    down(t, x, y) {
      t0 = t;
      x0 = lx = x;
      y0 = ly = y;
      held = cancelled = carrying = false;
    },
    hold() {
      if (!cancelled && !held) becomeHeld();
      return held;
    },
    move(t, x, y) {
      lx = x;
      ly = y;
      if (cancelled) return 'none';
      if (carrying) return 'drag';
      if (!held) {
        if (Math.abs(x - x0) > PRE_HOLD_SLOP || Math.abs(y - y0) > PRE_HOLD_SLOP) {
          cancelled = true;
          return 'cancel';
        }
        if (t - t0 >= HOLD_MS) becomeHeld();
        else return 'none';
      }
      if (Math.hypot(x - hx, y - hy) >= MOVE_SLOP) {
        carrying = true;
        return 'startDrag';
      }
      return 'none';
    },
    up(t) {
      if (cancelled) return 'cancel';
      if (carrying) return 'drag';
      if (held || t - t0 >= HOLD_MS) return 'capture';
      return 'menu';
    },
    keepTouch: () => held || carrying,
    isCarrying: () => carrying,
  };
}
