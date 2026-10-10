/** "The first screen has drawn" — Home reports it; the root layout listens to end the loading orb. */
let done = false;
const listeners = new Set<() => void>();
export const firstScreenDrawn = (): void => {
  if (done) return;
  done = true;
  listeners.forEach((l) => l());
};
export const onFirstScreen = (cb: () => void): (() => void) => {
  if (done) cb();
  listeners.add(cb);
  return () => listeners.delete(cb);
};
