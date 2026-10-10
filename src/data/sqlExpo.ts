/**
 * The app's Sql: expo-sqlite's synchronous API over budge2.db (WAL on). An older,
 * non-empty database is snapshotted with VACUUM INTO before createStore migrates
 * it (spec §4.3) — a consistent copy even mid-WAL, unlike copying the file.
 */
import { openDatabaseSync } from 'expo-sqlite';
import { needsBackup } from './schema';
import type { Sql, SqlValue } from './sql';

export function openExpoSql(name = 'budge2.db'): Sql {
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
  if (needsBackup(version)) {
    const target = db.databasePath.replace(/\.db$/, `.backup-v${version}-${Date.now()}.db`);
    db.execSync(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  }
  return sql;
}
