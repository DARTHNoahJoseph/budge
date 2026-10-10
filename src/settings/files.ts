/**
 * Files Budge 2 writes outside its database: exports (cache, for the share sheet), copies made before an
 * import (Documents/backups — kept, newest 3), and the database's own pre-upgrade snapshots. "Delete
 * everything" removes all of them, so nothing of yours stays behind.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { localDateKey } from '../logic/services/time';

const backups = () => new Directory(Paths.document, 'backups');
const KEEP = 3;

export function writeMarkdown(md: string): File {
  const f = new File(Paths.cache, `budge-2-${localDateKey()}.md`);
  if (f.exists) f.delete();
  f.create();
  f.write(md);
  return f;
}

export function writeExport(json: unknown): File {
  const f = new File(Paths.cache, `budge-2-${localDateKey()}.json`);
  if (f.exists) f.delete();
  f.create();
  f.write(JSON.stringify(json, null, 1));
  return f;
}

/** A copy of what's here, before an import replaces it. Newest 3 kept. */
export function writeBeforeImport(json: unknown): void {
  const dir = backups();
  if (!dir.exists) dir.create({ intermediates: true });
  const f = new File(dir, `before-import-${Date.now()}.json`);
  f.create();
  f.write(JSON.stringify(json));
  const all = listBeforeImport();
  for (const old of all.slice(KEEP)) old.delete();
}

/** Newest first. */
export function listBeforeImport(): File[] {
  const dir = backups();
  if (!dir.exists) return [];
  return dir
    .list()
    .filter((x): x is File => x instanceof File && /^before-import-\d+\.json$/.test(x.name))
    .sort((a, b) => b.name.localeCompare(a.name));
}

export function deleteAllCopies(): void {
  const tryDelete = (f: File | Directory) => {
    try {
      if (f.exists) f.delete();
    } catch {
      // keep going: delete what can be deleted
    }
  };
  tryDelete(backups());
  for (const x of new Directory(Paths.cache).list()) {
    if (x instanceof File && /^budge-2-.*\.(json|md)$/.test(x.name)) tryDelete(x);
    // Copies the file picker made of files you chose.
    if (x instanceof Directory && /DocumentPicker/i.test(x.name)) tryDelete(x);
  }
  const sqlite = new Directory(Paths.document, 'SQLite');
  if (sqlite.exists) for (const x of sqlite.list()) if (x instanceof File && /^budge2\.backup-/.test(x.name)) tryDelete(x);
}
