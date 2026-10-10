/** Budge 2 — ordering on the board. */

/** A position between a and b (fractional indexing); null means "the end on that side". */
export function between(a: number | null, b: number | null): number {
  if (a === null && b === null) return 1024;
  if (a === null) return (b as number) - 1024;
  if (b === null) return a + 1024;
  return (a + b) / 2;
}
