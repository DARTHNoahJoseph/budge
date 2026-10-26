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
