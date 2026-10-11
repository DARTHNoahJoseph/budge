/**
 * Where a card dragged on Home (Select mode) lands, from the finger's place on screen: a Space in the bar (adds it
 * there), a spot among the pins (pins it there, or moves a pin), or nowhere (it goes back). Pure; window coordinates.
 */
export type Rect = { x: number; y: number; w: number; h: number };
export type HomeDrop = { kind: 'space'; id: string } | { kind: 'pin'; before: string | null } | { kind: 'none' };

/** A little give around a Space chip, so a drop near its edge still counts. */
const SLOP = 6;

export function homeDrop(i: {
  finger: { x: number; y: number };
  /** The dragged folder. */
  id: string;
  /** Space chips (not All, not +). */
  chips: { id: string; rect: Rect }[];
  /** The pins as shown, top to bottom. */
  pins: { id: string; y: number; h: number }[];
  /** Where a drop pins (the Pinned section, or the "drop here to pin" box); null when there's nowhere. */
  pinZone: { top: number; bottom: number } | null;
}): HomeDrop {
  const { x, y } = i.finger;
  const chip = i.chips.find(({ rect: r }) => x >= r.x - SLOP && x <= r.x + r.w + SLOP && y >= r.y - SLOP && y <= r.y + r.h + SLOP);
  if (chip) return { kind: 'space', id: chip.id };
  if (i.pinZone && y >= i.pinZone.top && y <= i.pinZone.bottom) {
    const next = i.pins.filter((p) => p.id !== i.id).find((p) => p.y + p.h / 2 > y);
    return { kind: 'pin', before: next?.id ?? null };
  }
  return { kind: 'none' };
}

/**
 * Whether dropping `id` before `before` changes anything, judged among the pins shown (pins hidden by a Space, or
 * done, sit between them in the saved order — the store alone can't tell a drop "back in place" from a move).
 */
export function movesPin(shown: string[], id: string, before: string | null): boolean {
  const i = shown.indexOf(id);
  if (i < 0) return true;
  return (shown[i + 1] ?? null) !== before;
}
