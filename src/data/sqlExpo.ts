/**
 * The app's Sql: expo-sqlite's synchronous API over budge2.db (WAL on). An older,
 * non-empty database is snapshotted with VACUUM INTO before createStore migrates
 * it (spec §4.3) — a consistent copy even mid-WAL, unlike copying the file. Only
 * the three newest backups are kept. If the backup can't be made, `safe` is
 * false and the caller opens read-only rather than migrate without one.
 */
import { openDatabaseSync } from 'expo-sqlite';
import { Directory, File } from 'expo-file-system';
import { needsBackup } from './schema';
import { backupName, backupsToPrune } from './backups';
import type { Sql, SqlValue } from './sql';

export function openExpoSql(name = 'budge2.db'): { sql: Sql; safe: boolean } {
  const db = openDatabaseSync(name);
  db.execSync('PRAGMA journal_mode = WAL');
  const sql: Sql = {
    exec: (s) => db.execSync(s),
    run: (s, params: SqlValue[] = []) => {
      db.runSync(s, params);
    },
    all: <T>(s: string, params: SqlValue[] = []) => db.getAllSync<T>(s, params),
    get: <T>(s: string, params: SqlValue[] = []) => db.getFirstSync<T>(s, params) ?? undefined,
    transaction: (fn) => db.withTransactionSync(fn),
  };
  const version = sql.get<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0;
  if (!needsBackup(version)) return { sql, safe: true };
  try {
    const dir = db.databasePath.slice(0, db.databasePath.lastIndexOf('/'));
    const target = `${dir}/${backupName(name, version, Date.now())}`;
    db.execSync(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    try {
      const folder = new Directory(`file://${dir}`);
      const names = folder.list().map((x) => x.name);
      for (const old of backupsToPrune(names)) new File(`file://${dir}/${old}`).delete();
    } catch {
      // Pruning is housekeeping; never block opening on it.
    }
    return { sql, safe: true };
  } catch {
    return { sql, safe: false };
  }
}
