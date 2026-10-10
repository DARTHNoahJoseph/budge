/** The one database interface. Synchronous: expo-sqlite's *Sync API in the app, node:sqlite in tests. */

export type SqlValue = string | number | null;

export interface Sql {
  exec(sql: string): void;
  run(sql: string, params?: SqlValue[]): void;
  all<T>(sql: string, params?: SqlValue[]): T[];
  get<T>(sql: string, params?: SqlValue[]): T | undefined;
  /** Runs fn inside BEGIN/COMMIT; rolls back and rethrows if fn throws. */
  transaction(fn: () => void): void;
}
