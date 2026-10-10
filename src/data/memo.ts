/** Selectors that return derived arrays/objects keep their old reference while the result is equal (useSyncExternalStore needs it). */

export function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

export function memoSelect<S, T>(select: (s: S) => T, isEqual: (a: T, b: T) => boolean): (s: S) => T {
  let has = false;
  let last: T;
  return (s) => {
    const next = select(s);
    if (has && isEqual(last, next)) return last;
    has = true;
    last = next;
    return next;
  };
}
