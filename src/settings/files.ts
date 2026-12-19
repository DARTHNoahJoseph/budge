/**
 * Files Budge 2 writes outside its database: exports (cache, for the share sheet), copies made before an
 * import or before keeping a copy on the server (Documents/backups — kept, newest 3 of each), and the database's own
 * pre-upgrade snapshots. "Delete
 * everything" removes all of them, so nothing of yours stays behind.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { copyName, restorable, type CopyKind } from '../logic/app/copies';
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

function writeBefore(kind: CopyKind, json: unknown): void {
  const dir = backups();
  if (!dir.exists) dir.create({ intermediates: true });
  const f = new File(dir, copyName(kind, Date.now()));
  f.create();
  f.write(JSON.stringify(json));
  for (const old of listBefore(kind).slice(KEEP)) old.delete();
}

/** Newest first. */
function listBefore(kind: CopyKind): File[] {
  const dir = backups();
  if (!dir.exists) return [];
  const name = new RegExp(`^before-${kind}-\\d+\\.json$`);
  return dir
    .list()
    .filter((x): x is File => x instanceof File && name.test(x.name))
    .sort((a, b) => b.name.localeCompare(a.name));
}

/** A copy of what's here, before an import replaces it. Newest 3 kept. */
export function writeBeforeImport(json: unknown): void {
  writeBefore('import', json);
}

/** The copies to restore from: the newest made before an import, and the newest before the server copy, newest first. */
export function restoreChoices(): { kind: CopyKind; file: File }[] {
  const dir = backups();
  if (!dir.exists) return [];
  const files = dir.list().filter((x): x is File => x instanceof File);
  return restorable(files.map((f) => f.name)).map((c) => ({ kind: c.kind, file: files.find((f) => f.name === c.name)! }));
}

/** A copy of what's here, before keeping a copy on Budge's server is turned on. Newest 3 kept. */
export function writeBeforeWhole(json: unknown): void {
  writeBefore('whole', json);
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
