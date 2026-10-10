/**
 * Where a scroll view is relative to where it rests. With automatic content insets and no header, iOS
 * rests the list at y = -(safe-area top) while reporting contentInset.top = 0, so both are subtracted.
 */
export const PULL_TO_SEARCH = 64;

export function pullDistance(y: number, insetTop: number, safeTop: number): number {
  return Math.max(0, -(y + insetTop + safeTop));
}

export function scrolledDistance(y: number, insetTop: number, safeTop: number): number {
  return Math.max(0, Math.round(y + insetTop + safeTop));
}
