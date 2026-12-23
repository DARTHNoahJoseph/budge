/**
 * Budge 2 — what's held on screen, when an idea becomes two.
 *
 * A pull can give this person's own version of an idea new ids, and leave the old ones to a copy that's shared (keep.ts).
 * Whatever was open or held just then (a card, a line being typed in, a few ideas marked, a time being dragged) was that
 * version, and goes on being it: its ids are followed to the new ones. If there are none, it's gone: what has the id now
 * is another copy, and nothing meant for this one may be done to it.
 *
 * Pure.
 */

/** What one pull did to the ids held before it. */
export interface Swapped {
  /** Ideas, lines, times and check-ins → the ids that version has now. */
  became: ReadonlyMap<string, string>;
  /** Those whose id shows another copy now. */
  swapped: ReadonlySet<string>;
}

/** Ids held from one moment on. */
export interface Follow {
  /** What has that version now, or null if nothing has. */
  now(id: string): string | null;
  /** What it was called at that moment: the same however often it's renamed. */
  was(id: string): string;
}

/** `swaps`: every one since the app started, oldest first. */
export function follow(swaps: () => readonly Swapped[]): Follow {
  const from = swaps().length;
  return {
    now(id) {
      let now = id;
      for (const { became, swapped } of swaps().slice(from)) {
        // (A check-in still to be made has its time's id, and the day.)
        const at = now.indexOf('@');
        const [time, day] = at < 0 ? [now, ''] : [now.slice(0, at), now.slice(at)];
        const to = became.get(now) ?? (became.has(time) ? became.get(time)! + day : undefined);
        if (to === undefined && (swapped.has(now) || swapped.has(time))) return null;
        now = to ?? now;
      }
      return now;
    },
    was: (id) => swaps().slice(from).reduceRight((now, { became }) => [...became].find(([, to]) => to === now)?.[0] ?? now, id),
  };
}
