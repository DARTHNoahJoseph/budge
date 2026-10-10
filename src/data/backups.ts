/** Pre-migration backups: how they're named, and which old ones to let go (the three newest are kept). */
const PATTERN = /^budge2\.backup-v\d+-(\d+)\.db$/;

export function backupName(dbName: string, version: number, at: number): string {
  return dbName.replace(/\.db$/, `.backup-v${version}-${at}.db`);
}

export function backupsToPrune(names: string[], keep = 3): string[] {
  return names
    .map((n) => ({ n, m: PATTERN.exec(n) }))
    .filter((x) => x.m)
    .sort((a, b) => Number(b.m![1]) - Number(a.m![1]))
    .slice(keep)
    .map((x) => x.n);
}
