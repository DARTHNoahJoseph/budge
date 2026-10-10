/**
 * Budge 2 — the store (spec §4.3). The screen never waits: a mutation replaces
 * the in-memory state and notifies subscribers first, then writes SQL in one
 * transaction together with its undo entry. If that write throws, the state goes
 * back to what it was, subscribers hear it, and onError gets the error — no undo
 * entry is left behind. Undo entries live in the database, so undo survives a
 * relaunch. Drafts and settings (kv) save immediately and are not undoable.
 */
import { migrate } from './schema';
import { newId } from './ids';
import type { Sql, SqlValue } from './sql';

export interface Folder {
  id: string;
  title: string;
  color: string | null;
  symbol: string | null;
  gravity: number | null;
  pinned: boolean;
  createdAt: number;
  touchedAt: number;
  completedAt: number | null;
}

export interface State {
  folders: Record<string, Folder>;
  kv: Record<string, string>;
  drafts: Record<string, string>;
}

export type FolderPatch = Partial<Pick<Folder, 'title' | 'color' | 'symbol' | 'gravity' | 'pinned' | 'completedAt'>>;

export interface Store {
  getState(): State;
  subscribe(cb: () => void): () => void;
  /** Returns null when the write didn't hold (the screen is back to before). clearDraft clears that draft in the same write. */
  createFolder(input?: { title?: string; color?: string | null; clearDraft?: string }): Folder | null;
  updateFolder(id: string, patch: FolderPatch): void;
  deleteFolder(id: string): void;
  undo(): boolean;
  canUndo(): boolean;
  setKv(key: string, value: string): void;
  setDraft(key: string, body: string): void;
  clearDraft(key: string): void;
}

export const UNDO_LIMIT = 50;

/** What undoing a change does. touchedAt rides along so undo restores it too. */
type UndoOp =
  | { t: 'delete'; id: string }
  | { t: 'patch'; id: string; patch: FolderPatch & { touchedAt: number } }
  | { t: 'restore'; id: string };

type FolderRow = {
  id: string; title: string; color: string | null; symbol: string | null; gravity: number | null;
  pinned: number; created_at: number; touched_at: number; completed_at: number | null;
};

const COLUMNS: Record<keyof FolderPatch | 'touchedAt', string> = {
  title: 'title', color: 'color', symbol: 'symbol', gravity: 'gravity',
  pinned: 'pinned', completedAt: 'completed_at', touchedAt: 'touched_at',
};

function fromRow(r: FolderRow): Folder {
  return {
    id: r.id, title: r.title, color: r.color, symbol: r.symbol, gravity: r.gravity, pinned: r.pinned === 1,
    createdAt: r.created_at, touchedAt: r.touched_at, completedAt: r.completed_at,
  };
}

function toSql(v: unknown): SqlValue {
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v === undefined ? null : (v as SqlValue);
}

export function createStore(db: Sql, opts: { now?: () => number; onError?: (e: Error) => void } = {}): Store {
  const now = opts.now ?? Date.now;
  migrate(db);

  const readFolder = (id: string) =>
    db.get<FolderRow>('select * from folders where id = ? and deleted_at is null', [id]);

  let state: State = {
    folders: Object.fromEntries(
      db.all<FolderRow>('select * from folders where deleted_at is null').map((r) => [r.id, fromRow(r)]),
    ),
    kv: Object.fromEntries(db.all<{ key: string; value: string }>('select key, value from kv').map((r) => [r.key, r.value])),
    drafts: Object.fromEntries(db.all<{ key: string; body: string }>('select key, body from drafts').map((r) => [r.key, r.body])),
  };
  const undoStack: { seq: number; op: UndoOp }[] = db
    .all<{ seq: number; op: string }>('select seq, op from undo order by seq')
    .map((r) => ({ seq: r.seq, op: JSON.parse(r.op) as UndoOp }));
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((l) => l());

  /** Show `next` now; write; on failure put `state` back. Returns whether the write held. */
  /** keepOnFail: leave the new state on screen even if the write fails (drafts — the user's typing must not vanish). */
  function commit(next: State, write: () => void, inverse: UndoOp | null, keepOnFail = false): boolean {
    const prev = state;
    state = next;
    notify();
    try {
      let seq = 0;
      db.transaction(() => {
        write();
        if (inverse) {
          db.run('insert into undo (op) values (?)', [JSON.stringify(inverse)]);
          seq = db.get<{ seq: number }>('select last_insert_rowid() as seq')!.seq;
          db.run('delete from undo where seq not in (select seq from undo order by seq desc limit ?)', [UNDO_LIMIT]);
        }
      });
      if (inverse) {
        undoStack.push({ seq, op: inverse });
        if (undoStack.length > UNDO_LIMIT) undoStack.splice(0, undoStack.length - UNDO_LIMIT);
      }
      return true;
    } catch (e) {
      if (!keepOnFail) {
        state = prev;
        notify();
      }
      opts.onError?.(e instanceof Error ? e : new Error(String(e)));
      return false;
    }
  }

  function patchSql(id: string, patch: Partial<Record<keyof typeof COLUMNS, unknown>>): void {
    const keys = Object.keys(patch) as (keyof typeof COLUMNS)[];
    if (!keys.length) return;
    db.run(
      `update folders set ${keys.map((k) => `${COLUMNS[k]} = ?`).join(', ')} where id = ?`,
      [...keys.map((k) => toSql(patch[k])), id],
    );
  }

  const withFolder = (f: Folder): State => ({ ...state, folders: { ...state.folders, [f.id]: f } });
  const withoutFolder = (id: string): State => {
    const folders = { ...state.folders };
    delete folders[id];
    return { ...state, folders };
  };

  /** Applies an undo op as a mutation of its own, minus the undo entry; extra runs in the same transaction. */
  function apply(op: UndoOp, extra: () => void): boolean {
    if (op.t === 'delete') {
      return commit(withoutFolder(op.id), () => {
        db.run('update folders set deleted_at = ? where id = ?', [now(), op.id]);
        extra();
      }, null);
    }
    if (op.t === 'restore') {
      let restored: Folder | undefined;
      const prev = state;
      const ok = commit(state, () => {
        db.run('update folders set deleted_at = null where id = ?', [op.id]);
        const row = readFolder(op.id);
        if (row) restored = fromRow(row);
        extra();
      }, null);
      if (ok && restored) {
        state = { ...prev, folders: { ...prev.folders, [restored.id]: restored } };
        notify();
      }
      return ok;
    }
    const cur = state.folders[op.id];
    if (!cur) return commit(state, extra, null);
    return commit(withFolder({ ...cur, ...op.patch }), () => {
      patchSql(op.id, op.patch);
      extra();
    }, null);
  }

  return {
    getState: () => state,
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    createFolder(input = {}) {
      const t = now();
      const f: Folder = {
        id: newId(t), title: input.title ?? '', color: input.color ?? null, symbol: null, gravity: null,
        pinned: false, createdAt: t, touchedAt: t, completedAt: null,
      };
      const draft = input.clearDraft;
      let next = withFolder(f);
      if (draft !== undefined && draft in next.drafts) {
        const drafts = { ...next.drafts };
        delete drafts[draft];
        next = { ...next, drafts };
      }
      const ok = commit(next, () => {
        db.run(
          'insert into folders (id, title, color, created_at, touched_at) values (?, ?, ?, ?, ?)',
          [f.id, f.title, f.color, f.createdAt, f.touchedAt],
        );
        if (draft !== undefined) db.run('delete from drafts where key = ?', [draft]);
      }, { t: 'delete', id: f.id });
      return ok ? f : null;
    },
    updateFolder(id, patch) {
      const cur = state.folders[id];
      if (!cur) return;
      const before: FolderPatch & { touchedAt: number } = { touchedAt: cur.touchedAt };
      for (const k of Object.keys(patch) as (keyof FolderPatch)[]) (before as Record<string, unknown>)[k] = cur[k];
      const next = { ...patch, touchedAt: now() };
      commit(withFolder({ ...cur, ...next }), () => patchSql(id, next), { t: 'patch', id, patch: before });
    },
    deleteFolder(id) {
      if (!state.folders[id]) return;
      commit(withoutFolder(id), () => {
        db.run('update folders set deleted_at = ? where id = ?', [now(), id]);
      }, { t: 'restore', id });
    },
    undo() {
      const top = undoStack[undoStack.length - 1];
      if (!top) return false;
      const ok = apply(top.op, () => db.run('delete from undo where seq = ?', [top.seq]));
      if (ok) undoStack.pop();
      return ok;
    },
    canUndo: () => undoStack.length > 0,
    setKv(key, value) {
      commit({ ...state, kv: { ...state.kv, [key]: value } }, () => {
        db.run('insert into kv (key, value) values (?, ?) on conflict(key) do update set value = excluded.value', [key, value]);
      }, null);
    },
    setDraft(key, body) {
      if (body === '') return this.clearDraft(key);
      commit({ ...state, drafts: { ...state.drafts, [key]: body } }, () => {
        db.run(
          'insert into drafts (key, body, updated_at) values (?, ?, ?) on conflict(key) do update set body = excluded.body, updated_at = excluded.updated_at',
          [key, body, now()],
        );
      }, null, true);
    },
    clearDraft(key) {
      if (!(key in state.drafts)) return;
      const drafts = { ...state.drafts };
      delete drafts[key];
      commit({ ...state, drafts }, () => db.run('delete from drafts where key = ?', [key]), null);
    },
  };
}
