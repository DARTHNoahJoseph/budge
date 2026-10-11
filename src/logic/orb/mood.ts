/** The orb's moods, as signals anything can send: "done" when something is marked done (the orb glows, its dots quicken, once). */
export function createSignal() {
  const fns = new Set<() => void>();
  return {
    on(fn: () => void): () => void {
      fns.add(fn);
      return () => void fns.delete(fn);
    },
    emit(): void {
      for (const fn of [...fns]) fn();
    },
  };
}

export const orbDone = createSignal();
