/**
 * Re-tapping the page you're on (the orb's fan): the page goes back to its start — Home and Today scroll to the
 * top, Calendar comes back to today (iOS's tap-the-active-tab). One listener per page path; the newest wins. Pure.
 */
export function createRetap() {
  const by = new Map<string, (() => void)[]>();
  return {
    on(path: string, fn: () => void): () => void {
      const list = by.get(path) ?? [];
      list.push(fn);
      by.set(path, list);
      return () => {
        const cur = by.get(path) ?? [];
        by.set(path, cur.filter((f) => f !== fn));
      };
    },
    /** True when a page was listening. */
    emit(path: string): boolean {
      const list = by.get(path) ?? [];
      const fn = list[list.length - 1];
      fn?.();
      return !!fn;
    },
  };
}

export const retap = createRetap();
