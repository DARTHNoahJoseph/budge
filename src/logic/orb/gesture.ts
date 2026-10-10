/**
 * Budge 2 — what a touch on the orb means (spec §3.2). Tap = menu. Hold a third
 * of a second and let go = capture. Hold and move = drag the orb. The hold and
 * the drag are told apart by movement after the hold, never by timing alone, so
 * a little finger jitter during a hold is still a capture.
 */

export const HOLD_MS = 300;
export const MOVE_SLOP = 8;

export type OrbIntent = 'menu' | 'capture' | 'drag' | 'cancel';
type Touch = { heldMs: number; movedPt: number };

export function isDragging(e: Touch): boolean {
  return e.heldMs >= HOLD_MS && e.movedPt >= MOVE_SLOP;
}

export function classifyOrbRelease(e: Touch): OrbIntent {
  const held = e.heldMs >= HOLD_MS;
  const moved = e.movedPt >= MOVE_SLOP;
  if (held) return moved ? 'drag' : 'capture';
  return moved ? 'cancel' : 'menu';
}
