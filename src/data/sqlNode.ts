/** Tests only: the Sql interface over Node's built-in node:sqlite. */
import { DatabaseSync } from 'node:sqlite';
import type { Sql, SqlValue } from './sql';

export function openNodeSql(path: string): Sql {
  const db = new DatabaseSync(path);
  const plain = <T>(row: unknown): T => ({ ...(row as object) }) as T;
  return {
    exec: (sql) => db.exec(sql),
    run: (sql, params: SqlValue[] = []) => {
      db.prepare(sql).run(...params);
    },
    all: <T>(sql: string, params: SqlValue[] = []) => db.prepare(sql).all(...params).map((r) => plain<T>(r)),
    get: <T>(sql: string, params: SqlValue[] = []) => {
      const row = db.prepare(sql).get(...params);
      return row === undefined ? undefined : plain<T>(row);
    },
    transaction: (fn) => {
      db.exec('BEGIN');
      try {
        fn();
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}
