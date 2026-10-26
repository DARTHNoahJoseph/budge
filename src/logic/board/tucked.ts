/**
 * Budge 2 — Tucked away (founder, 2026-10-26): ideas that are constants (work, a standing routine) leave Home's
 * board without being finished or deleted. Only Home's list changes: a tucked idea keeps its schedule, and still
 * shows on Today and the Calendar, in search and in Tell Budge. Tucking is this phone's own view (kv
 * `home.tucked`, a JSON list of folder ids), so tucking a shared idea never hides it from anyone else. Pure.
 */

export const TUCKED_KEY = 'home.tucked';

/** The tucked ids from the saved setting; junk, duplicates and non-strings are dropped. */
export function parseTucked(raw: string | undefined | null): Set<string> {
  try {
    const v = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0) : []);
  } catch {
    return new Set();
  }
}

/**
 * The setting after tucking (or bringing back) these ids, or null when nothing would change. Ids of folders that no
 * longer exist are dropped as it's written, so the list never grows past what's on the phone.
 */
export function withTucked(raw: string | undefined | null, ids: readonly string[], tucked: boolean, exists: (id: string) => boolean): string | null {
  const before = parseTucked(raw);
  const next = new Set([...before].filter(exists));
  for (const id of ids) {
    if (tucked && exists(id)) next.add(id);
    else next.delete(id);
  }
  const changed = ids.some((id) => before.has(id) !== next.has(id));
  return changed ? JSON.stringify([...next].sort()) : null;
}
