/**
 * Budge 2 — the folder button's outline: a rounded body with a tab on the top left whose right side slopes down
 * into the body. Drawn to the measured size; the stroke is kept inside [0,w]×[0,h]. Pure, and a worklet: the card
 * redraws it on the UI thread as it narrows for Select / tuck mode (src/board/FolderCard.tsx).
 */
const TAB_HEIGHT = 10;
const SLOPE = 10;
const BODY_RADIUS = 14;
const TAB_RADIUS = 7;
const TAB_SHARE = 0.36;
const TAB_MAX = 150;

function n(v: number): string {
  'worklet';
  return String(Math.round(v * 100) / 100);
}

export function folderPath(w: number, h: number, stroke = 1.8): string {
  'worklet';
  const half = stroke / 2;
  const x0 = half;
  const y0 = half;
  const x1 = w - half;
  const y1 = h - half;
  const tabW = Math.min(TAB_SHARE * w, TAB_MAX);
  const bodyTop = y0 + TAB_HEIGHT;
  const r = Math.max(0, Math.min(BODY_RADIUS, (y1 - bodyTop) / 2, (x1 - x0) / 2));
  const rt = Math.min(TAB_RADIUS, tabW / 2);
  const slope = Math.min(SLOPE, tabW - rt);
  const tabRight = x0 + tabW;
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

/** The folder's proportions: the button on Home, and (bigger) the open card. */
export type FolderShape = { tab: number; slope: number; radius: number; tabRadius: number; tabShare: number; tabMax: number };
export const BUTTON_SHAPE: FolderShape = { tab: TAB_HEIGHT, slope: SLOPE, radius: BODY_RADIUS, tabRadius: TAB_RADIUS, tabShare: TAB_SHARE, tabMax: TAB_MAX };
/** The open card (founder, 2026-11-01: "it should look like a folder… like we're opening up a new folder"). */
export const CARD_SHAPE: FolderShape = { tab: 22, slope: 20, radius: 24, tabRadius: 12, tabShare: 0.38, tabMax: 210 };

// The shaped outline and the lip are drawn on the JS thread only (plain functions, not worklets): what Home redraws on
// the UI thread stays the folderPath above, unchanged since it was proven (0.12.11 changed it, and the app stopped
// opening).
const f2 = (v: number) => String(Math.round(v * 100) / 100);

function tabGeometry(w: number, stroke: number, shape: FolderShape) {
  const half = stroke / 2;
  const x0 = half;
  const y0 = half;
  const tabW = Math.min(shape.tabShare * w, shape.tabMax);
  const rt = Math.min(shape.tabRadius, tabW / 2);
  const slope = Math.min(shape.slope, tabW - rt);
  return { x0, y0, half, rt, slope, tabRight: x0 + tabW, bodyTop: y0 + shape.tab };
}

/** folderPath in any proportions (the open card's): JS thread only. */
export function shapedFolderPath(w: number, h: number, stroke: number, shape: FolderShape): string {
  const { x0, y0, half, rt, slope, tabRight, bodyTop } = tabGeometry(w, stroke, shape);
  const x1 = w - half;
  const y1 = h - half;
  const r = Math.max(0, Math.min(shape.radius, (y1 - bodyTop) / 2, (x1 - x0) / 2));
  return [
    `M${f2(x0)} ${f2(y0 + rt)}`,
    `A${f2(rt)} ${f2(rt)} 0 0 1 ${f2(x0 + rt)} ${f2(y0)}`,
    `L${f2(tabRight - slope)} ${f2(y0)}`,
    `L${f2(tabRight)} ${f2(bodyTop)}`,
    `L${f2(x1 - r)} ${f2(bodyTop)}`,
    `A${f2(r)} ${f2(r)} 0 0 1 ${f2(x1)} ${f2(bodyTop + r)}`,
    `L${f2(x1)} ${f2(y1 - r)}`,
    `A${f2(r)} ${f2(r)} 0 0 1 ${f2(x1 - r)} ${f2(y1)}`,
    `L${f2(x0 + r)} ${f2(y1)}`,
    `A${f2(r)} ${f2(r)} 0 0 1 ${f2(x0)} ${f2(y1 - r)}`,
    'Z',
  ].join(' ');
}

/**
 * The lip: just the tab, from its foot (the body's top edge) up to its rounded tip — filled with a gradient that's a
 * shadow at the foot and lights up toward the tip (founder, 2026-11-01). Same coordinates as folderPath. JS thread only.
 */
export function folderTabPath(w: number, stroke = 1.8, shape: FolderShape = BUTTON_SHAPE): string {
  const { x0, y0, rt, slope, tabRight, bodyTop } = tabGeometry(w, stroke, shape);
  return [
    `M${f2(x0)} ${f2(bodyTop)}`,
    `L${f2(x0)} ${f2(y0 + rt)}`,
    `A${f2(rt)} ${f2(rt)} 0 0 1 ${f2(x0 + rt)} ${f2(y0)}`,
    `L${f2(tabRight - slope)} ${f2(y0)}`,
    `L${f2(tabRight)} ${f2(bodyTop)}`,
    'Z',
  ].join(' ');
}
