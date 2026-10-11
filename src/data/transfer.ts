/**
 * What an import must be before anything is touched: a Budge 2 export from this storage version or one that
 * still reads in as it is (OLDEST_IMPORT; older ones are refused plainly), with every table present as rows of
 * plain column names. Pure.
 */
import { LATEST } from './schema';
import { TABLES } from './rows';

export const TRANSFER_TABLES: readonly string[] = [...TABLES, 'kv', 'drafts'];

/**
 * The oldest export that imports as it is: every migration since only added nullable columns (4: a Space's
 * symbol), so an older file's rows simply leave them empty. A migration that changes or drops a column moves this up.
 */
export const OLDEST_IMPORT = 3;

/** Settings that belong to this phone, not to the data: never exported over another phone's. */
export const LOCAL_KV = /^(touches\.asked|nav\.|folder\.open|scroll\.|calendar\.|onboarded$|whatsnew\.seen$|search\.recent$)/;

export function checkImport(file: unknown): string | null {
  const f = file as { app?: unknown; version?: unknown; tables?: Record<string, unknown> } | null;
  if (!f || typeof f !== 'object' || f.app !== 'budge-2') return "This isn't a Budge 2 export.";
  if (typeof f.version !== 'number' || !Number.isInteger(f.version)) return 'This export is damaged.';
  if (f.version > LATEST) return 'This export is from a newer Budge 2. Update first.';
  if (f.version < OLDEST_IMPORT) return "This export is from an older Budge 2 and can't be read in yet. Nothing was changed.";
  if (!f.tables || typeof f.tables !== 'object') return 'This export is empty or damaged.';
  const plainRow = (r: unknown) =>
    !!r && typeof r === 'object' && !Array.isArray(r) && Object.keys(r as object).every((k) => /^[a-z_]{1,40}$/.test(k));
  for (const n of TRANSFER_TABLES) {
    const v = f.tables[n];
    if (!Array.isArray(v) || !v.every(plainRow)) return 'This export is damaged or incomplete. Nothing was changed.';
  }
  return null;
}
