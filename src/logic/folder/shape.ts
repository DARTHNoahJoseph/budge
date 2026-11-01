/**
 * Budge 2 — the folder button's outline: a rounded body with a tab on the top left whose right side slopes down
 * into the body. Drawn to the measured size; the stroke is kept inside [0,w]×[0,h]. Pure, and a worklet: the card
 * redraws it on the UI thread as it narrows for Select / tuck mode (src/board/FolderCard.tsx).
 */
/** The folder's proportions: the button on Home, and (bigger) the open card. */
export type FolderShape = { tab: number; slope: number; radius: number; tabRadius: number; tabShare: number; tabMax: number };
export const BUTTON_SHAPE: FolderShape = { tab: 10, slope: 10, radius: 14, tabRadius: 7, tabShare: 0.36, tabMax: 150 };
/** The open card (founder, 2026-11-01: "it should look like a folder… like we're opening up a new folder"). */
export const CARD_SHAPE: FolderShape = { tab: 22, slope: 20, radius: 24, tabRadius: 12, tabShare: 0.38, tabMax: 210 };

function n(v: number): string {
  'worklet';
  return String(Math.round(v * 100) / 100);
}

/** The tab's corners, shared by the outline and the lip. */
function tabGeometry(w: number, stroke: number, shape: FolderShape) {
  'worklet';
  const half = stroke / 2;
  const x0 = half;
  const y0 = half;
  const tabW = Math.min(shape.tabShare * w, shape.tabMax);
  const rt = Math.min(shape.tabRadius, tabW / 2);
  const slope = Math.min(shape.slope, tabW - rt);
  return { x0, y0, half, tabW, rt, slope, tabRight: x0 + tabW, bodyTop: y0 + shape.tab };
}

export function folderPath(w: number, h: number, stroke = 1.8, shape: FolderShape = BUTTON_SHAPE): string {
  'worklet';
  const { x0, y0, half, rt, slope, tabRight, bodyTop } = tabGeometry(w, stroke, shape);
  const x1 = w - half;
  const y1 = h - half;
  const r = Math.max(0, Math.min(shape.radius, (y1 - bodyTop) / 2, (x1 - x0) / 2));
  return [
    `M${n(x0)} ${n(y0 + rt)}`,
    `A${n(rt)} ${n(rt)} 0 0 1 ${n(x0 + rt)} ${n(y0)}`,
    `L${n(tabRight - slope)} ${n(y0)}`,
    `L${n(tabRight)} ${n(bodyTop)}`,
    `L${n(x1 - r)} ${n(bodyTop)}`,
    `A${n(r)} ${n(r)} 0 0 1 ${n(x1)} ${n(bodyTop + r)}`,
    `L${n(x1)} ${n(y1 - r)}`,
    `A${n(r)} ${n(r)} 0 0 1 ${n(x1 - r)} ${n(y1)}`,
    `L${n(x0 + r)} ${n(y1)}`,
    `A${n(r)} ${n(r)} 0 0 1 ${n(x0)} ${n(y1 - r)}`,
    'Z',
  ].join(' ');
}

/**
 * The lip: just the tab, from its foot (the body's top edge) up to its rounded tip — filled with a gradient that's a
 * shadow at the foot and lights up toward the tip (founder, 2026-11-01). Same coordinates as folderPath.
 */
export function folderTabPath(w: number, stroke = 1.8, shape: FolderShape = BUTTON_SHAPE): string {
  'worklet';
  const { x0, y0, rt, slope, tabRight, bodyTop } = tabGeometry(w, stroke, shape);
  return [
    `M${n(x0)} ${n(bodyTop)}`,
    `L${n(x0)} ${n(y0 + rt)}`,
    `A${n(rt)} ${n(rt)} 0 0 1 ${n(x0 + rt)} ${n(y0)}`,
    `L${n(tabRight - slope)} ${n(y0)}`,
    `L${n(tabRight)} ${n(bodyTop)}`,
    'Z',
  ].join(' ');
}
