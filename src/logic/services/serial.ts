/**
 * Budge — run async tasks one at a time.
 *
 * For read-modify-write sequences on storage (marking a block, rescheduling
 * the briefs): two taps in quick succession must not both read the old state
 * and have the second write drop the first.
 */
export function createSerial() {
  let last: Promise<unknown> = Promise.resolve();
  return function serial<T>(task: () => Promise<T>): Promise<T> {
    const run = last.then(task, task);
    last = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
}
