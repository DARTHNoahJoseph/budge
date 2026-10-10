/** Budge 2 — the tables the store keeps as rows, and how a row is keyed. */
import type { SqlValue } from './sql';

export type Table = 'folders' | 'blocks' | 'spaces' | 'folder_spaces' | 'schedules' | 'occurrences';
export type Row = Record<string, SqlValue>;
export type Snapshot = { table: Table; key: string; before: Row | null };

export const TABLES: readonly Table[] = ['folders', 'blocks', 'spaces', 'folder_spaces', 'schedules', 'occurrences'];

export const KEYS: Record<Table, string[]> = {
  folders: ['id'],
  blocks: ['id'],
  spaces: ['id'],
  folder_spaces: ['folder_id', 'space_id'],
  schedules: ['id'],
  occurrences: ['id'],
};

export function rowKey(table: Table, row: Row): string {
  return KEYS[table].map((k) => String(row[k])).join('\u0000');
}
