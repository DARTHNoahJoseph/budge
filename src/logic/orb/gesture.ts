/**
 * Budge 2 — what a touch on the orb means (spec §3.2). Tap = menu. Hold a third
 * of a second and let go = capture. Hold and move = drag the orb.
 *
 * The hold and the drag are told apart by movement *after* the hold: when the
 * hold fires, the tracker re-bases on where the finger is, so a finger rolling
 * a little as it presses still captures. Moving past PRE_HOLD_SLOP before the
 * hold slides into the page fan instead: the fan opens and the finger picks a
 * page by sliding onto it (founder, 2026-10-10). A slide never turns into a
 * drag of the orb. With the menu already open (a tap opened it), the orb is grabbed: moving it at once, or holding
 * it, tucks the menu in and the orb then moves freely; hold and let go without moving and the menu has just tucked in
 * (no capture); a quick tap still closes the menu (founder, 2026-11-03).
 * Pure: the component feeds it times and positions.
 */

export const HOLD_MS = 300;
/** Movement after the hold that starts a drag (points, straight-line). */
export const MOVE_SLOP = 8;
/** Movement before the hold that cancels the touch (points, per axis — as Budge). */
export const PRE_HOLD_SLOP = 10;

export type OrbIntent = 'menu' | 'capture' | 'drag' | 'fan' | 'tuck';
export type OrbMove = 'none' | 'fan' | 'startDrag' | 'drag';

export interface OrbTracker {
  /** menuOpen: the menu is already out (a hold then tucks it and moves the orb). */
  down(t: number, x: number, y: number, menuOpen?: boolean): void;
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
  let held = false, fanning = false, carrying = false, fromMenu = false;

  const becomeHeld = () => {
    held = true;
    hx = lx;
    hy = ly;
  };

  return {
    down(t, x, y, menuOpen = false) {
      fromMenu = menuOpen;
      t0 = t;
      x0 = lx = x;
      y0 = ly = y;
      held = fanning = carrying = false;
    },
    hold() {
      if (!fanning && !held) becomeHeld();
      return held;
    },
    move(t, x, y) {
      lx = x;
      ly = y;
      if (fanning) return 'fan';
      if (carrying) return 'drag';
      if (!held) {
        // Menu out: moving the orb grabs it straight away (the menu's pages are tapped, not slid onto).
        if (fromMenu && Math.hypot(x - x0, y - y0) >= MOVE_SLOP) {
          carrying = true;
          return 'startDrag';
        }
        if (!fromMenu && (Math.abs(x - x0) > PRE_HOLD_SLOP || Math.abs(y - y0) > PRE_HOLD_SLOP)) {
          fanning = true;
          return 'fan';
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
      if (fanning) return 'fan';
      if (carrying) return 'drag';
      if (held || t - t0 >= HOLD_MS) return fromMenu ? 'tuck' : 'capture';
      return 'menu';
    },
    keepTouch: () => held || carrying || fanning,
    isCarrying: () => carrying,
  };
}
