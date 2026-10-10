/** "The first screen has drawn" — any Screen reports it; the root layout listens to end the loading orb. */
export function createReady() {
  let done = false;
  const listeners = new Set<() => void>();
  return {
    firstScreenDrawn(): void {
      if (done) return;
      done = true;
      listeners.forEach((l) => l());
    },
    onFirstScreen(cb: () => void): () => void {
      if (done) {
        cb();
        return () => {};
      }
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}

const app = createReady();
export const firstScreenDrawn = app.firstScreenDrawn;
export const onFirstScreen = app.onFirstScreen;
