/**
 * Budge 2's own copies of everything here, kept to restore from (Settings → Your data): one made before an import
 * replaces it, and one made before keeping a copy on Budge's server is turned on. Named `before-<kind>-<ms>.json`.
 */
export type CopyKind = 'import' | 'whole';

const NAME = /^before-(import|whole)-(\d+)\.json$/;

export function copyName(kind: CopyKind, at: number): string {
  return `before-${kind}-${at}.json`;
}

/** The newest copy of each kind among these file names, newest first (one per kind; other files are left out). */
export function restorable(names: readonly string[]): { kind: CopyKind; name: string; at: number }[] {
  const newest = new Map<CopyKind, { kind: CopyKind; name: string; at: number }>();
  for (const name of names) {
    const m = NAME.exec(name);
    if (!m) continue;
    const kind = m[1] as CopyKind;
    const at = Number(m[2]);
    if ((newest.get(kind)?.at ?? -1) < at) newest.set(kind, { kind, name, at });
  }
  return [...newest.values()].sort((a, b) => b.at - a.at);
}
