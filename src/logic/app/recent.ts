/**
 * What the person just changed (pinned a folder, say), so the thing can show it once when it next appears — and
 * nothing else animates just because the page loaded. Each id plays once, within `ttl` ms. Pure.
 */
export function createRecent(ttl: number) {
  const at = new Map<string, number>();
  return {
    mark(ids: string[], now: number): void {
      for (const id of ids) at.set(id, now);
    },
    /** True once, if `id` was marked within ttl. */
    take(id: string, now: number): boolean {
      const t = at.get(id);
      at.delete(id);
      return t !== undefined && now - t <= ttl;
    },
  };
}

/** Folders just pinned: their pin bounces in. */
export const justPinned = createRecent(2000);
