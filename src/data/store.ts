/**
 * Budge 2 — the store (spec §4.3).
 *
 * The screen never waits. One user action is one `mutate`: it snapshots every
 * row it touches, shows the new state at once, then writes SQL in one
 * transaction together with one undo entry that can put those exact rows back.
 * If the write throws, the state goes back to what it was and onError hears
 * it — no undo entry is left behind. Undo entries live in the database (50
 * deep), so undo survives a relaunch. Typing coalesces: text edits to the same
 * thing within 2 s join the previous entry.
 *
 * Drafts and settings (kv) save immediately and aren't undoable; a draft that
 * fails to save stays on screen (the user's typing must never vanish).
 *
 * If a migration fails, the database stays as it was (each migration is one
 * transaction) and the store opens read-only: everything readable, every
 * change refused.
 */
import { LATEST, ONE_URGENCY, migrate, userVersion } from './schema';
import { newId } from './ids';
import { TABLES, rowKey, type Row, type Snapshot, type Table } from './rows';
import { LOCAL_KV, TRANSFER_TABLES, checkImport } from './transfer';
import { between } from '../logic/board/order';
import { colorForGravity, gravityForColor } from '../logic/folder/urgency';
import { applyRecovery } from '../logic/services/brief';
import type { ScheduleBlock } from '../logic/types';
import { follow, type Follow, type Swapped } from '../logic/sync/follow';
import { inOrder, type Push, type View as SyncView } from '../logic/sync/outgoing';
import type { Sql, SqlValue } from './sql';
import type { Plan } from '../logic/budge1/plan';
import { TUCKED_KEY, withTucked } from '../logic/board/tucked';
import { ORDER_KEY, withGroupOrder } from '../logic/board/homeOrder';

export interface Folder {
  id: string;
  title: string;
  color: string | null;
  symbol: string | null;
  gravity: number | null;
  pinned: boolean;
  pinOrder: number | null;
  createdAt: number;
  touchedAt: number;
  completedAt: number | null;
  /** Habit or task; null: not set. */
  kind: FolderKind;
  /** Notes in the person's own order (by position) instead of newest first. */
  notesCustom: boolean;
}

export type FolderKind = 'habit' | 'task' | null;
export type BlockKind = 'text' | 'heading' | 'check';
export interface Block {
  id: string;
  folderId: string;
  kind: BlockKind;
  body: string;
  checked: boolean;
  position: number;
  /** When the note was made; null for notes from before Storage 7. */
  createdAt: number | null;
  /** When its text last changed; null if never. */
  editedAt: number | null;
  pinned: boolean;
}
export interface Space { id: string; name: string; color: string; position: number; symbol: string | null }
export interface ScheduleRow {
  id: string;
  folderId: string;
  recur: 'once' | 'weekly';
  days: number[];
  date: string | null;
  startMinute: number | null;
  durationMinutes: number | null;
  /** Minutes to get there — asked once, user-stated (Budge: no maps API). */
  travelMinutes: number | null;
  travelSource: 'user-stated' | null;
  /** Shared Spaces: the member this is for (it shows on their Today only). Absent: everyone's. */
  assignedTo?: string | null;
  /** A subtask's time (a one-time schedule of its folder): the subtask. Null for the folder's own times. */
  blockId: string | null;
}
export type ScheduleInput = Omit<ScheduleRow, 'id' | 'folderId' | 'travelMinutes' | 'travelSource' | 'blockId'> &
  Partial<Pick<ScheduleRow, 'travelMinutes' | 'travelSource'>>;

export interface State {
  folders: Record<string, Folder>;
  blocks: Record<string, Block>;
  spaces: Record<string, Space>;
  /** folderId → spaceIds */
  folderSpaces: Record<string, string[]>;
  schedules: Record<string, ScheduleRow>;
  /** Check-ins and moved sessions (ScheduleBlock with goalId = folder id). */
  occurrences: Record<string, ScheduleBlock>;
  kv: Record<string, string>;
  drafts: Record<string, string>;
}

/** Urgency (gravity and color) is set with setUrgency, the kind with setKind. */
export type FolderPatch = Partial<Pick<Folder, 'title' | 'symbol' | 'pinned' | 'completedAt'>>;
export type BlockPatch = Partial<Pick<Block, 'body' | 'kind' | 'checked'>>;

export interface Tx {
  put(table: Table, row: Row): void;
  remove(table: Table, key: Row): void;
}

/** For ideas whose id shows another copy after a pull (logic/sync/keep.ts). */
export interface Swap {
  /** Writes (by seq) that aren't to be sent any more. */
  drop: readonly number[];
  /** Those ideas: Undo steps that hold anything of one were about the copy that's gone, and are retired. */
  swapped: ReadonlySet<string>;
  /** Idea → the one that has this person's own version now: a note half written goes with it. */
  became: ReadonlyMap<string, string>;
  /** Its lines, times and check-ins → what those are there. */
  lines: ReadonlyMap<string, string>;
}

export interface Store {
  getState(): State;
  subscribe(cb: () => void): () => void;
  isReadOnly(): boolean;
  /**
   * opts.kv: settings written in the same transaction; its undo step puts back what they were (a key that wasn't there goes).
   * For this phone's own keys only (never sync state); an undo step carrying kv is expected to contain only inserts.
   */
  mutate(
    label: string,
    fn: (tx: Tx, state: State) => void,
    opts?: { coalesce?: string; also?: () => void; next?: (s: State) => State; record?: boolean; kv?: Record<string, string> },
  ): boolean;
  /**
   * Undoes the newest action; returns its label, or null if there's nothing to undo (or it couldn't be written).
   * With a mark (from undoMark right after an action), it only undoes if that action is still the newest — a
   * toast's Undo never undoes something else.
   */
  undo(mark?: number | null): string | null;
  undoMark(): number | null;
  /** Whether that Undo step was retired because someone else changed what it made (shared Spaces). */
  undoRetired(mark: number | null): boolean;
  /** What Undo would undo right now (for "Undo Marked done?"), or null. */
  undoLabel(): string | null;
  /** How long ago (ms) the newest undoable action was, or null. */
  undoAge(): number | null;
  canUndo(): boolean;
  /**
   * Returns null when the write didn't hold. clearDraft clears that draft in the same write. A color (here and in
   * createFolderWith) is read as the urgency it's the character color of, else ignored.
   */
  createFolder(input?: { title?: string; color?: string | null; clearDraft?: string }): Folder | null;
  /** A folder made with its lines already in it (a template, a Reminders list): one undo entry. Null if it would be blank. */
  createFolderWith(input: { title: string; symbol?: string | null; color?: string | null; spaceIds?: string[]; lines: { kind: BlockKind; body: string; checked?: boolean }[] }, label: string): Folder | null;
  /**
   * Capture's Save: the idea with everything chosen on the sheet — its Spaces, schedule, urgency (gravity 1–5), habit
   * or task, and notes (one per non-empty line) — in one undo entry, clearing the sheet's drafts in the same write.
   * Spaces that no longer exist and anything out of range are left out. Null if it didn't hold.
   */
  captureFolder(input: {
    title: string; spaceIds: string[]; schedule: ScheduleInput | null; clearDraft?: string | string[];
    gravity?: number | null; kind?: FolderKind; notes?: string[];
  }): Folder | null;
  updateFolder(id: string, patch: FolderPatch): void;
  deleteFolder(id: string): boolean;
  /** Done (off the board, into Completed) or back. False when nothing changed. */
  setDone(id: string, done: boolean): boolean;
  /** Returns false when nothing happened (no such thing, or the write didn't hold) — show no Undo then. */
  /** Removes a folder that has nothing in it, leaving no trace in undo (Budge: blank folders don't stay). */
  discardFolder(id: string): void;
  deleteFolders(ids: string[]): boolean;
  setPinned(id: string, pinned: boolean): void;
  /** Pins several (keeping their order on top) in one undo entry. */
  pinFolders(ids: string[]): boolean;
  /** Moves a pinned folder before another pinned folder (null = to the end). */
  movePin(id: string, before: string | null): void;
  /** Pins a folder before a pinned one (null = last) — or, already pinned, moves it there. One undo entry. False if nothing changed. */
  pinAt(id: string, before: string | null): boolean;
  addBlock(folderId: string, kind: BlockKind, after?: string): Block | null;
  /** A text change also dates the edit (typing coalesces, so it's one edit). */
  updateBlock(id: string, patch: BlockPatch): void;
  /** A note (or a subtask) dated now: in the folder's own order it goes first after the pinned ones. One undo entry. */
  addNote(folderId: string, body: string, opts?: { subtask?: boolean }): Block | null;
  setNotePinned(id: string, pinned: boolean): boolean;
  /** A subtask or a plain note (a note isn't ticked). */
  setNoteKind(id: string, kind: 'text' | 'check'): boolean;
  /**
   * Moves a note before another in its group (pinned or not; null = the group's end). The folder switches to its own
   * order, keeping the order the notes were shown in. One undo entry. False if it's in the other group or nothing moved.
   */
  moveNote(id: string, beforeId: string | null): boolean;
  /** Back to newest first. */
  setNotesNewestFirst(folderId: string): boolean;
  /** Urgency 1–5 (Nudge … Judge) with its color, or null for neither. */
  setUrgency(folderId: string, gravity: number | null): boolean;
  /** Tucked away (off Home's board, this phone only) or back. One Undo. False when nothing changed. */
  setTucked(ids: string[], tucked: boolean): boolean;
  /** Home: one urgency's ideas, in your order (this phone only). One Undo. False when nothing changed. */
  setHomeOrder(group: string[]): boolean;
  setKind(folderId: string, kind: FolderKind): boolean;
  moveBlock(id: string, before: string | null): void;
  deleteBlock(id: string): boolean;
  createSpace(name: string, color: string): Space | null;
  updateSpace(id: string, patch: Partial<Pick<Space, 'name' | 'color' | 'symbol'>>): void;
  moveSpace(id: string, before: string | null): void;
  deleteSpace(id: string): boolean;
  setFolderSpaces(folderId: string, spaceIds: string[]): boolean;
  addToSpace(folderIds: string[], spaceId: string): boolean;
  /** One schedule per folder in Phase 2; null removes it. A subtask's time is left as it is. */
  setSchedule(folderId: string, s: ScheduleInput | null): boolean;
  /**
   * A subtask's time: a one-time schedule of its folder on that date, at that minute for an hour or with no time.
   * Replaces the one it had; null clears it. One undo entry. False for a block that isn't a subtask, a bad date or
   * minute, or nothing changed.
   */
  setNoteSchedule(blockId: string, when: { date: string; startMinute: number | null } | null): boolean;
  /** Done / Not today / postpone (to the target the engine offered). One undo entry. */
  checkIn(block: ScheduleBlock, choice: 'done' | 'missed' | 'postpone', now?: Date, target?: 'tomorrow' | 'this-week', occupied?: ScheduleBlock[]): boolean;
  /** A missed point's decision: tomorrow / this-week add a moved block; skip / acknowledge just record it. */
  recover(block: ScheduleBlock, optionId: string, now?: Date, occupied?: ScheduleBlock[]): boolean;
  setTravel(folderId: string, minutes: number | null): boolean;
  /** Change a folder's schedule in place (same id, so its check-ins stay attached). False if nothing changed. */
  updateSchedule(folderId: string, patch: Partial<Pick<ScheduleRow, 'startMinute' | 'durationMinutes' | 'days' | 'date' | 'recur'>>, scheduleId?: string): boolean;
  /** Takes one time off a folder (a folder can hold several). */
  removeSchedule(scheduleId: string): boolean;
  /** Shared Spaces: who a time is for (a member's id), or null for everyone. Undoable. */
  assignSchedule(scheduleId: string, userId: string | null): boolean;
  /**
   * What "Tell Budge" does, in one undo entry: a Space (existing or new), a folder (existing or new) in it, times
   * added to the folder, lines added after its last. Null when it would do nothing or points at something gone.
   */
  applyPlan(
    plan: {
      space?: { id: string } | { name: string; color: string };
      folder: { id: string } | { title: string };
      schedules: ScheduleInput[];
      lines: { kind: BlockKind; body: string }[];
    },
    label: string,
  ): { folderId: string; spaceId: string | null } | null;
  /** Everything, as one JSON-able object (Settings → Export). */
  exportAll(): { app: 'budge-2'; version: number; exportedAt: string; tables: Record<string, Row[]> };
  /** Replaces everything with an export from Budge 2 (this version or older). All or nothing; clears undo. */
  importAll(file: unknown): { ok: true } | { ok: false; reason: string };
  /**
   * Adds a Budge 1 plan's rows as one undo step (the imported-ids setting goes with it). Insert-only: false, nothing
   * changed, if any row is already here (it never overwrites — or sends — anything), if there are no rows, or if the
   * write didn't hold.
   */
  importBudge1(plan: Plan): boolean;
  /** Budge 1 idea ids already imported ("daylogs" once the board log is in). */
  budge1Imported(): Set<string>;
  /** Empties every table and undo. Keeps only `onboarded`. Cannot be undone. */
  deleteEverything(): boolean;
  /**
   * Shared Spaces: the server's changes, shown and saved like any others but not undoable and not sent back.
   * `kv` (sync state) is saved in the same transaction. Undo entries that remember those rows take the other person's
   * newer fields, so a later Undo puts back only what this phone changed. Rows that are already as given are left
   * alone. `pushes` are queued in the same transaction, and `swap` is done in it. False if the write didn't hold (or
   * `generation` is out of date).
   */
  applyRemote(changes: { table: Table; key: string; row: Row | null }[], kv?: Record<string, string>, generation?: number, pushes?: Push[], swap?: Swap): boolean;
  /**
   * Changes each time everything is replaced (an import, Delete everything): a pull begun before one isn't applied
   * after it.
   */
  generation(): number;
  /**
   * For ids held from now on, past any pull that gives this person's own version of an idea new ones
   * (logic/sync/follow.ts): an idea that's open, a line being typed in, anything done after a wait.
   */
  follow(): Follow;
  /** The phone's rows right now, as sync reads them. */
  syncView(): SyncView & { foldersIn(spaceId: string): string[] };
  /** Queues writes for the server directly (a Space's whole content, when it's first shared), with sync state. */
  queuePushes(pushes: Push[], kv?: Record<string, string>): boolean;
  /** The oldest writes waiting to go to the server. */
  pendingPushes(limit: number): Pending[];
  /** The server has them, up to and including this seq. */
  donePushes(upTo: number): void;
  setKv(key: string, value: string): void;
  setDraft(key: string, body: string): void;
  clearDraft(key: string): void;
}

export const UNDO_LIMIT = 50;
const S_READ_ONLY = "Budge couldn't update its storage. Your things are safe and readable; changes are paused.";
/** SQL: kv rows that are NOT this phone's own (those are deleted on import). */
const localKeep = () =>
  "not (key = 'touches.asked' or key like 'nav.%' or key = 'folder.open' or key like 'scroll.%' or key like 'calendar.%' or key = 'onboarded' or key = 'whatsnew.seen' or key = 'search.recent')";
export const COALESCE_MS = 2000;
/** This phone's shared-Space sync state: never exported, never imported, reset by an import or Delete everything. */
export const SYNC_KV = /^sync\./;

/** Sync state with its pull cursor back at the start (after an import). */
function restartCursor(json: string): string {
  try {
    return JSON.stringify({ ...(JSON.parse(json) as object), cursor: '0' });
  } catch {
    return json;
  }
}

function sameRow(a: Row | null, b: Row | null): boolean {
  if (a === null || b === null) return a === b;
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}

/** A kv key's value before an undoable change (null: it wasn't there). */
type KvSnap = { key: string; before: string | null };
type Entry = { seq: number; label: string; snaps: Snapshot[]; coalesce?: string; at: number; kv?: KvSnap[] };
/** An undo entry as the undo table stores it (older rows have no kv). */
const entryOp = (e: Omit<Entry, 'seq'>): string =>
  JSON.stringify({ label: e.label, snaps: e.snaps, coalesce: e.coalesce, at: e.at, ...(e.kv?.length ? { kv: e.kv } : {}) });
/** kv with these keys set (null: removed). */
function withKv(kv: Record<string, string>, set: KvSnap[]): Record<string, string> {
  const out = { ...kv };
  for (const { key, before } of set) {
    if (before === null) delete out[key];
    else out[key] = before;
  }
  return out;
}
type Tables = Record<Table, Map<string, Row>>;

/** The phone's rows at one moment, as shared-Space sync reads them. */
function syncView(t: Tables): SyncView & { foldersIn(spaceId: string): string[] } {
  let spaces: Map<string, string[]> | null = null;
  return {
    foldersIn: (spaceId) => [...t.folder_spaces.values()].filter((r) => r.space_id === spaceId).map((r) => String(r.folder_id)),
    get: (table, id) => t[table].get(id) ?? null,
    spacesOf(folderId) {
      if (!spaces) {
        spaces = new Map();
        for (const r of t.folder_spaces.values()) {
          const f = String(r.folder_id);
          spaces.set(f, [...(spaces.get(f) ?? []), String(r.space_id)]);
        }
      }
      return spaces.get(folderId) ?? [];
    },
    childrenOf: (folderId) =>
      (['blocks', 'schedules', 'occurrences'] as const).flatMap((table) =>
        [...t[table].values()].filter((r) => r.folder_id === folderId).map((row) => ({ table, row })),
      ),
  };
}

/** A queued write for the server (outbox row). */
export type Pending = Push & { seq: number };

// ---------------------------------------------------------------- rows ⇄ domain

const num = (v: SqlValue | undefined): number | null => (v === null || v === undefined ? null : Number(v));

function toFolder(r: Row): Folder {
  const pinOrder = num(r.pin_order);
  return {
    id: String(r.id), title: String(r.title ?? ''), color: (r.color as string) ?? null, symbol: (r.symbol as string) ?? null,
    gravity: num(r.gravity), pinned: pinOrder !== null, pinOrder,
    createdAt: Number(r.created_at), touchedAt: Number(r.touched_at), completedAt: num(r.completed_at),
    kind: r.kind === 'habit' || r.kind === 'task' ? r.kind : null, notesCustom: Number(r.notes_custom) === 1,
  };
}
function folderRow(f: Folder): Row {
  return {
    id: f.id, title: f.title, color: f.color, symbol: f.symbol, gravity: f.gravity, pinned: f.pinOrder === null ? 0 : 1,
    pin_order: f.pinOrder, created_at: f.createdAt, touched_at: f.touchedAt, completed_at: f.completedAt, deleted_at: null,
    kind: f.kind, notes_custom: f.notesCustom ? 1 : 0,
  };
}
const toBlock = (r: Row): Block => ({
  id: String(r.id), folderId: String(r.folder_id), kind: r.kind as BlockKind, body: String(r.body ?? ''),
  checked: Number(r.checked) === 1, position: Number(r.position),
  createdAt: num(r.created_at), editedAt: num(r.edited_at), pinned: Number(r.pinned) === 1,
});
const blockRow = (b: Block): Row => ({
  id: b.id, folder_id: b.folderId, kind: b.kind, body: b.body, checked: b.checked ? 1 : 0, position: b.position,
  created_at: b.createdAt, edited_at: b.editedAt, pinned: b.pinned ? 1 : 0,
});
/** A new block's own fields (dated `at`). */
const newBlock = (at: number, folderId: string, kind: BlockKind, body: string, position: number, checked = false): Block => ({
  id: newId(at), folderId, kind, body, checked, position, createdAt: at, editedAt: null, pinned: false,
});
/** A new folder's fields; a character color becomes its urgency, any other color is dropped. */
function newFolder(at: number, title: string, more: { symbol?: string | null; color?: string | null } = {}): Folder {
  const gravity = gravityForColor(more.color ?? null);
  return {
    id: newId(at), title, color: colorForGravity(gravity), symbol: more.symbol ?? null, gravity,
    pinned: false, pinOrder: null, createdAt: at, touchedAt: at, completedAt: null, kind: null, notesCustom: false,
  };
}

/**
 * A folder's notes as they're ordered: pinned first, always by position (the order the person set — the Notes tab
 * shows them so), then the rest. In the folder's own order the rest are by position; otherwise newest first, undated
 * last (each by position).
 */
function notesShown(blocks: Block[], custom: boolean): Block[] {
  const byPosition = (a: Block, b: Block) => a.position - b.position;
  const newest = (a: Block, b: Block) =>
    a.createdAt === b.createdAt ? byPosition(a, b) : a.createdAt === null ? 1 : b.createdAt === null ? -1 : b.createdAt - a.createdAt;
  return [...blocks.filter((b) => b.pinned).sort(byPosition), ...blocks.filter((b) => !b.pinned).sort(custom ? byPosition : newest)];
}
const toSpace = (r: Row): Space => ({ id: String(r.id), name: String(r.name), color: String(r.color), position: Number(r.position), symbol: r.symbol == null ? null : String(r.symbol) });
const spaceRow = (s: Space): Row => ({ id: s.id, name: s.name, color: s.color, position: s.position, symbol: s.symbol });
const toSchedule = (r: Row): ScheduleRow => ({
  id: String(r.id), folderId: String(r.folder_id), recur: r.recur === 'once' ? 'once' : 'weekly',
  days: r.days ? String(r.days).split(',').filter(Boolean).map(Number) : [],
  date: (r.date as string) ?? null, startMinute: num(r.start_minute), durationMinutes: num(r.duration_minutes),
  travelMinutes: num(r.travel_minutes), travelSource: r.travel_source === 'user-stated' ? 'user-stated' : null,
  ...(r.assigned_to ? { assignedTo: String(r.assigned_to) } : {}),
  blockId: r.block_id == null ? null : String(r.block_id),
});
const scheduleRow = (s: ScheduleRow): Row => ({
  id: s.id, folder_id: s.folderId, recur: s.recur, days: s.days.join(','), date: s.date,
  start_minute: s.startMinute, duration_minutes: s.durationMinutes, travel_minutes: s.travelMinutes, travel_source: s.travelSource,
  assigned_to: s.assignedTo ?? null, block_id: s.blockId,
});
/** A subtask's time, or null. */
export function noteSchedule(state: Pick<State, 'schedules'>, blockId: string): ScheduleRow | null {
  return Object.values(state.schedules).find((x) => x.blockId === blockId) ?? null;
}
const toOccurrence = (r: Row): ScheduleBlock => {
  const b: ScheduleBlock = {
    id: String(r.id), goalId: String(r.folder_id), date: String(r.date), startMinute: Number(r.start_minute),
    durationMinutes: Number(r.duration_minutes), origin: r.origin === 'proposed' ? 'proposed' : 'user',
    status: r.status as ScheduleBlock['status'], completedAt: (r.completed_at as string) ?? null,
  };
  if (r.schedule_id) b.scheduleId = String(r.schedule_id);
  if (r.recovery_choice) b.recoveryChoice = String(r.recovery_choice);
  if (r.assigned_to) b.assignedTo = String(r.assigned_to);
  return b;
};
const occurrenceRow = (b: ScheduleBlock): Row => ({
  id: b.id, folder_id: b.goalId, schedule_id: b.scheduleId ?? null, date: b.date, start_minute: b.startMinute,
  duration_minutes: b.durationMinutes, origin: b.origin, status: b.status, completed_at: b.completedAt,
  recovery_choice: b.recoveryChoice ?? null, assigned_to: b.assignedTo ?? null,
});

/**
 * Domain state from the row tables. Only touched tables are rebuilt, and a row that didn't change keeps its
 * domain object (cached per row object), so screens that memoize on identity don't re-render for edits
 * elsewhere — typing in one folder doesn't redraw every card on Home.
 */
const cache = new WeakMap<Row, unknown>();
function as<T>(r: Row, make: (r: Row) => T): T {
  let v = cache.get(r) as T | undefined;
  if (v === undefined) {
    v = make(r);
    cache.set(r, v);
  }
  return v;
}

function derive(t: Tables, kv: Record<string, string>, drafts: Record<string, string>, prev?: State, touched?: Set<Table>): State {
  const fresh = (table: Table) => !prev || !touched || touched.has(table);
  let folders = prev?.folders as Record<string, Folder>;
  if (fresh('folders')) {
    folders = {};
    t.folders.forEach((r) => {
      if (r.deleted_at === null || r.deleted_at === undefined) folders[String(r.id)] = as(r, toFolder);
    });
  }
  let blocks = prev?.blocks as Record<string, Block>;
  if (fresh('blocks')) {
    blocks = {};
    t.blocks.forEach((r) => (blocks[String(r.id)] = as(r, toBlock)));
  }
  let spaces = prev?.spaces as Record<string, Space>;
  if (fresh('spaces')) {
    spaces = {};
    t.spaces.forEach((r) => (spaces[String(r.id)] = as(r, toSpace)));
  }
  let folderSpaces = prev?.folderSpaces as Record<string, string[]>;
  if (fresh('folder_spaces')) {
    folderSpaces = {};
    t.folder_spaces.forEach((r) => (folderSpaces[String(r.folder_id)] ??= []).push(String(r.space_id)));
    // Keep each folder's list identity when its spaces didn't change.
    if (prev) {
      for (const [k, v] of Object.entries(folderSpaces)) {
        const old = prev.folderSpaces[k];
        if (old && old.length === v.length && old.every((x, i) => x === v[i])) folderSpaces[k] = old;
      }
    }
  }
  let schedules = prev?.schedules as Record<string, ScheduleRow>;
  if (fresh('schedules')) {
    schedules = {};
    t.schedules.forEach((r) => (schedules[String(r.id)] = as(r, toSchedule)));
  }
  let occurrences = prev?.occurrences as Record<string, ScheduleBlock>;
  if (fresh('occurrences')) {
    occurrences = {};
    t.occurrences.forEach((r) => (occurrences[String(r.id)] = as(r, toOccurrence)));
  }
  return { folders, blocks, spaces, folderSpaces, schedules, occurrences, kv, drafts };
}

const plural = (n: number, one: string, many: string) => (n === 1 ? `Deleted ${one}` : `Deleted ${n} ${many}`);

// ---------------------------------------------------------------- the store

export function createStore(
  db: Sql,
  opts: {
    now?: () => number;
    onError?: (e: Error) => void;
    onReadOnly?: () => void;
    /**
     * Shared Spaces: what an action sends to the server, and any sync state that changes with it (kv). Both are saved
     * in the same transaction as the action itself.
     */
    outgoing?: (changed: { table: Table; key: string }[], before: SyncView, after: SyncView, kv: Record<string, string>) => { pushes: Push[]; kv?: Record<string, string> };
  } = {},
): Store {
  const now = opts.now ?? Date.now;
  let readOnly = false;
  try {
    migrate(db);
  } catch {
    readOnly = true;
    opts.onReadOnly?.();
  }

  const tables = {} as Tables;
  for (const name of TABLES) {
    tables[name] = new Map();
    try {
      for (const r of db.all<Row>(`select * from ${name}`)) tables[name].set(rowKey(name, r), r);
    } catch {
      // A table an older, read-only database doesn't have yet: empty.
    }
  }
  const kvRows = db.all<{ key: string; value: string }>('select key, value from kv');
  const draftRows = db.all<{ key: string; body: string }>('select key, body from drafts');
  let state = derive(tables, Object.fromEntries(kvRows.map((r) => [r.key, r.value])), Object.fromEntries(draftRows.map((r) => [r.key, r.body])));

  const undoStack: Entry[] = readOnly
    ? []
    : db.all<{ seq: number; op: string }>('select seq, op from undo order by seq').flatMap((r) => {
        try {
          const e = JSON.parse(r.op) as Omit<Entry, 'seq'>;
          return Array.isArray(e.snaps) ? [{ ...e, seq: r.seq }] : [];
        } catch {
          return [];
        }
      });

  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((l) => l());

  function writeRow(table: Table, key: string, row: Row | null): void {
    if (row) {
      const cols = Object.keys(row);
      db.run(
        `insert or replace into ${table} (${cols.map((c) => `"${c}"`).join(', ')}) values (${cols.map(() => '?').join(', ')})`,
        cols.map((c) => row[c]),
      );
    } else {
      const keys = TABLES.includes(table) ? key.split('\u0000') : [];
      const names = table === 'folder_spaces' ? ['folder_id', 'space_id'] : ['id'];
      db.run(`delete from ${table} where ${names.map((n) => `${n} = ?`).join(' and ')}`, keys);
    }
  }

  let generation = 0;
  /** What pulls did to ids that may be held (logic/sync/follow.ts), since the app started. */
  let swaps: readonly Swapped[] = [];
  /** Undo steps retired by someone else's change (this session; for the toast's explanation). */
  const retired = new Set<number>();

  /**
   * The undo entries that remember rows the server is about to change, with the other person's newer fields taken in
   * (a row they removed is remembered as gone): Undo then puts back only what this phone changed. Something this phone
   * made that someone else has since changed is no longer this phone's to take away: that whole Undo step is retired
   * (returned with no snapshots, so it's removed) — taking back only part of it (a folder's link but not the folder)
   * would be worse. So is one that holds anything of an idea in `swapped`. Returns copies.
   */
  function rebaseUndo(changes: { table: Table; key: string; row: Row | null }[], swapped: ReadonlySet<string> = new Set()): Entry[] {
    const byKey = new Map(changes.map((c) => [`${c.table}\u0001${c.key}`, c]));
    const out: Entry[] = [];
    const ofSwapped = ({ table, key, before }: Snapshot) =>
      swapped.has(key.split('\u0000')[0]) || [before, tables[table].get(key)].some((r) => typeof r?.folder_id === 'string' && swapped.has(r.folder_id));
    for (const e of undoStack) {
      if (e.snaps.some((sn) => ofSwapped(sn) || (sn.before === null && byKey.get(`${sn.table}\u0001${sn.key}`)?.row))) {
        out.push({ ...e, snaps: [] });
        continue;
      }
      let touched = false;
      const snaps = e.snaps.flatMap((sn) => {
        const c = byKey.get(`${sn.table}\u0001${sn.key}`);
        if (!c) return [sn];
        touched = true;
        if (sn.before === null) return [sn];
        if (c.row === null) return [{ ...sn, before: null }];
        const current = tables[sn.table].get(sn.key) ?? {};
        const before = { ...sn.before };
        for (const [k, v] of Object.entries(c.row)) if (current[k] !== v) before[k] = v;
        return [{ ...sn, before }];
      });
      if (touched) out.push({ ...e, snaps });
    }
    return out;
  }

  /**
   * Queues one write's pushes for the server, in the order it takes them (`inOrder`): a batch can end anywhere in the
   * queue, and another phone that pulls between two batches must never see half of an action in the wrong order.
   */
  function enqueue(pushes: readonly Push[]): void {
    for (const p of inOrder(pushes)) {
      db.run('insert into outbox (kind, tbl, id, space, row) values (?, ?, ?, ?, ?)', [p.kind, p.table, p.id, p.spaceId, p.row ? JSON.stringify(p.row) : null]);
    }
  }

  /**
   * Applies row changes: shows them, writes them (plus `extra` in the same transaction), rolls back on failure.
   * Returns the snapshots taken, or null if it didn't hold.
   */
  function apply(
    changes: { table: Table; key: string; row: Row | null }[],
    extra: (snaps: Snapshot[]) => void,
    next?: (s: State) => State,
    queue = true,
  ): Snapshot[] | null {
    const snaps: Snapshot[] = [];
    const seen = new Set<string>();
    const touched = new Set<Table>();
    const prevTables = { ...tables };
    const prevState = state;
    for (const c of changes) {
      const id = `${c.table}\u0001${c.key}`;
      if (!seen.has(id)) {
        seen.add(id);
        snaps.push({ table: c.table, key: c.key, before: tables[c.table].get(c.key) ?? null });
      }
      if (!touched.has(c.table)) {
        touched.add(c.table);
        tables[c.table] = new Map(tables[c.table]);
      }
      if (c.row) tables[c.table].set(c.key, c.row);
      else tables[c.table].delete(c.key);
    }
    let shown = derive(tables, state.kv, state.drafts, state, touched);
    if (next) shown = next(shown);
    state = shown;
    notify();
    let syncKv: Record<string, string> | undefined;
    try {
      db.transaction(() => {
        for (const s of snaps) writeRow(s.table, s.key, tables[s.table].get(s.key) ?? null);
        if (queue && opts.outgoing) {
          const out = opts.outgoing(snaps, syncView(prevTables), syncView(tables), state.kv);
          enqueue(out.pushes);
          syncKv = out.kv;
          for (const [k, v] of Object.entries(syncKv ?? {})) db.run('insert or replace into kv (key, value) values (?, ?)', [k, v]);
        }
        extra(snaps);
      });
      if (syncKv) {
        state = { ...state, kv: { ...state.kv, ...syncKv } };
        notify();
      }
      return snaps;
    } catch (e) {
      Object.assign(tables, prevTables);
      state = prevState;
      notify();
      opts.onError?.(e instanceof Error ? e : new Error(String(e)));
      return null;
    }
  }

  function writeKv(key: string, value: string | null): void {
    if (value === null) db.run('delete from kv where key = ?', [key]);
    else db.run('insert into kv (key, value) values (?, ?) on conflict(key) do update set value = excluded.value', [key, value]);
  }

  function record(label: string, snaps: Snapshot[], coalesce?: string, kv: KvSnap[] = []): () => void {
    // Runs inside the transaction: add (or extend) the undo entry.
    return () => {
      const top = undoStack[undoStack.length - 1];
      const t = now();
      if (coalesce && top && top.coalesce === coalesce && t - top.at < COALESCE_MS) {
        const have = new Set(top.snaps.map((s) => `${s.table}\u0001${s.key}`));
        const haveKv = new Set((top.kv ?? []).map((k) => k.key));
        const mergedKv = [...(top.kv ?? []), ...kv.filter((k) => !haveKv.has(k.key))];
        const merged: Entry = {
          ...top, at: t,
          snaps: [...top.snaps, ...snaps.filter((s) => !have.has(`${s.table}\u0001${s.key}`))],
          ...(mergedKv.length ? { kv: mergedKv } : {}),
        };
        db.run('update undo set op = ? where seq = ?', [entryOp({ ...merged, label, coalesce }), top.seq]);
        pending = () => (undoStack[undoStack.length - 1] = merged);
        return;
      }
      const entry = { label, snaps, coalesce, at: t, ...(kv.length ? { kv } : {}) };
      db.run('insert into undo (op) values (?)', [entryOp(entry)]);
      const seq = db.get<{ seq: number }>('select last_insert_rowid() as seq')!.seq;
      db.run('delete from undo where seq not in (select seq from undo order by seq desc limit ?)', [UNDO_LIMIT]);
      pending = () => {
        undoStack.push({ ...entry, seq });
        if (undoStack.length > UNDO_LIMIT) undoStack.splice(0, undoStack.length - UNDO_LIMIT);
      };
    };
  }
  let pending: (() => void) | null = null;

  function refuse(): false {
    opts.onError?.(new Error('read-only'));
    return false;
  }

  const store: Store = {
    getState: () => state,
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    isReadOnly: () => readOnly,

    mutate(label, fn, o = {}) {
      if (readOnly) return refuse();
      const changes: { table: Table; key: string; row: Row | null }[] = [];
      const tx: Tx = {
        put: (table, row) => changes.push({ table, key: rowKey(table, row), row }),
        remove: (table, key) => changes.push({ table, key: rowKey(table, key), row: null }),
      };
      try {
        fn(tx, state);
      } catch (e) {
        opts.onError?.(e instanceof Error ? e : new Error(String(e)));
        return false;
      }
      const kvSet = Object.entries(o.kv ?? {});
      if (!changes.length && !o.also && !kvSet.length) return true;
      const kvBefore: KvSnap[] = kvSet.map(([key]) => ({ key, before: state.kv[key] ?? null }));
      const next = kvSet.length
        ? (s: State) => {
            const shown = { ...s, kv: { ...s.kv, ...o.kv } };
            return o.next ? o.next(shown) : shown;
          }
        : o.next;
      pending = null;
      const snaps = apply(
        changes,
        (taken) => {
          for (const [k, v] of kvSet) writeKv(k, v);
          if ((taken.length || kvBefore.length) && o.record !== false) record(label, taken, o.coalesce, kvBefore)();
          o.also?.();
        },
        next,
      );
      if (!snaps) {
        pending = null;
        return false;
      }
      // record() set `pending` inside the transaction; the in-memory stack changes only now that it held.
      (pending as (() => void) | null)?.();
      pending = null;
      return true;
    },

    undo(mark) {
      if (readOnly) return null;
      const top = undoStack[undoStack.length - 1];
      if (!top) return null;
      if (mark !== undefined && mark !== top.seq) return null;
      const kv = top.kv ?? [];
      const back = top.snaps.map((s) => ({ table: s.table, key: s.key, row: s.before }));
      // A pull may have put an idea in a Space this takes away, or taken one away that this puts an idea in. No link is
      // left to a Space that isn't here: sync would take the idea to be in it, and it would go from the server with it.
      const here = (space: string) => {
        const c = back.find((x) => x.table === 'spaces' && x.key === space);
        return c ? !!c.row : !!state.spaces[space];
      };
      const links = Object.entries(state.folderSpaces).flatMap(([f, spaces]) =>
        spaces.filter((space) => !here(space)).map((space) => ({ table: 'folder_spaces' as const, key: `${f}\u0000${space}`, row: null })));
      const ok = apply(
        [...back.filter((c) => c.table !== 'folder_spaces' || !c.row || here(c.key.split('\u0000')[1])), ...links],
        () => {
          for (const k of kv) writeKv(k.key, k.before);
          db.run('delete from undo where seq = ?', [top.seq]);
        },
        kv.length ? (s) => ({ ...s, kv: withKv(s.kv, kv) }) : undefined,
      );
      if (!ok) return null;
      undoStack.pop();
      return top.label;
    },
    canUndo: () => undoStack.length > 0,
    undoMark: () => undoStack[undoStack.length - 1]?.seq ?? null,
    undoRetired: (mark) => mark !== null && retired.has(mark),
    undoLabel: () => undoStack[undoStack.length - 1]?.label ?? null,
    undoAge: () => {
      const top = undoStack[undoStack.length - 1];
      return top ? now() - top.at : null;
    },

    createFolder(input = {}) {
      const f = newFolder(now(), input.title ?? '', { color: input.color });
      const draft = input.clearDraft;
      const ok = store.mutate('Made a folder', (tx) => tx.put('folders', folderRow(f)), draft === undefined ? {} : clearing(draft));
      return ok ? f : null;
    },

    createFolderWith(input, label) {
      const title = input.title.trim();
      if (!title && !input.lines.length) return null;
      const t = now();
      const f = newFolder(t, title, input);
      const ok = store.mutate(label, (tx) => {
        tx.put('folders', folderRow(f));
        for (const sid of input.spaceIds ?? []) if (state.spaces[sid]) tx.put('folder_spaces', { folder_id: f.id, space_id: sid });
        input.lines.forEach((l, i) =>
          tx.put('blocks', blockRow(newBlock(t, f.id, l.kind, l.body, (i + 1) * 1024, !!l.checked))),
        );
      });
      return ok ? f : null;
    },

    captureFolder({ title, spaceIds, schedule, clearDraft, gravity = null, kind = null, notes = [] }) {
      const t = now();
      const color = colorForGravity(gravity);
      const f: Folder = { ...newFolder(t, title, { color }), kind: kind === 'habit' || kind === 'task' ? kind : null };
      const lines = notes.map((n) => n.trim()).filter(Boolean);
      const drafts = clearDraft === undefined ? [] : typeof clearDraft === 'string' ? [clearDraft] : clearDraft;
      const ok = store.mutate(
        'Caught a thought',
        (tx) => {
          tx.put('folders', folderRow(f));
          for (const sid of new Set(spaceIds)) if (state.spaces[sid]) tx.put('folder_spaces', { folder_id: f.id, space_id: sid });
          if (schedule) tx.put('schedules', scheduleRow({ travelMinutes: null, travelSource: null, ...schedule, id: newId(t), folderId: f.id, blockId: null }));
          lines.forEach((body, i) => tx.put('blocks', blockRow(newBlock(t, f.id, 'text', body, (i + 1) * 1024, false))));
        },
        drafts.length ? clearing(...drafts) : {},
      );
      return ok ? f : null;
    },

    updateFolder(id, patch) {
      const cur = state.folders[id];
      if (!cur) return;
      const { pinned, ...rest } = patch;
      let pinOrder = cur.pinOrder;
      if (pinned === true && pinOrder === null) pinOrder = topPin();
      if (pinned === false) pinOrder = null;
      const textOnly = Object.keys(patch).every((k) => k === 'title');
      store.mutate(
        'Edited a folder',
        (tx) => tx.put('folders', folderRow({ ...cur, ...rest, pinOrder, pinned: pinOrder !== null, touchedAt: now() })),
        textOnly ? { coalesce: `folder-title:${id}` } : {},
      );
    },

    deleteFolder(id) {
      return !!state.folders[id] && store.mutate('Deleted folder', (tx, s) => removeFolder(tx, s, id));
    },
    setDone(id, done) {
      const cur = state.folders[id];
      if (!cur || (cur.completedAt !== null) === done) return false;
      return store.mutate(done ? 'Marked done' : 'Brought back', (tx) =>
        tx.put('folders', folderRow({ ...cur, completedAt: done ? now() : null, touchedAt: now() })),
      );
    },
    discardFolder(id) {
      if (!state.folders[id]) return;
      // Every row that ever belonged to this folder: its lines and schedules now, and any that undo
      // entries remember (a line added then deleted shows its folder in the delete's snapshot).
      const owned = new Set<string>([`folders\u0001${id}`]);
      const own = (table: Table, key: string) => owned.add(`${table}\u0001${key}`);
      for (const t of ['blocks', 'schedules'] as const) tables[t].forEach((r, k) => r.folder_id === id && own(t, k));
      for (const e of undoStack) for (const sn of e.snaps) if (sn.before?.folder_id === id) own(sn.table, sn.key);
      const mine = (sn: Snapshot) =>
        owned.has(`${sn.table}\u0001${sn.key}`) || (sn.table === 'folder_spaces' && sn.key.startsWith(`${id}\u0000`));
      // (A step that also changed settings stays: its undo still has those to put back.)
      const drop = undoStack.filter((e) => !e.kv?.length && e.snaps.every(mine));
      store.mutate('Discarded', (tx, st) => removeFolder(tx, st, id), {
        record: false,
        also: () => drop.forEach((e) => db.run('delete from undo where seq = ?', [e.seq])),
      });
      if (!state.folders[id]) for (const e of drop) undoStack.splice(undoStack.indexOf(e), 1);
    },
    deleteFolders(ids) {
      const live = ids.filter((id) => state.folders[id]);
      return live.length > 0 && store.mutate(plural(live.length, 'folder', 'folders'), (tx, s) => live.forEach((id) => removeFolder(tx, s, id)));
    },

    setPinned(id, pinned) {
      store.updateFolder(id, { pinned });
    },
    pinFolders(ids) {
      const todo = ids.map((id) => state.folders[id]).filter((f) => f && f.pinOrder === null);
      if (!todo.length) return false;
      let top = topPin();
      return store.mutate('Pinned', (tx) => {
        for (const f of [...todo].reverse()) {
          tx.put('folders', folderRow({ ...f, pinOrder: top }));
          top = between(null, top);
        }
      });
    },
    movePin(id, before) {
      const cur = state.folders[id];
      if (!cur || cur.pinOrder === null) return;
      const pins = Object.values(state.folders)
        .filter((f) => f.pinOrder !== null && f.id !== id)
        .sort((a, b) => a.pinOrder! - b.pinOrder!);
      const i = before === null ? pins.length : pins.findIndex((f) => f.id === before);
      if (i < 0) return;
      const order = between(pins[i - 1]?.pinOrder ?? null, pins[i]?.pinOrder ?? null);
      store.mutate('Moved a pin', (tx) => tx.put('folders', folderRow({ ...cur, pinOrder: order })));
    },
    pinAt(id, before) {
      const cur = state.folders[id];
      if (!cur || before === id) return false;
      const all = Object.values(state.folders)
        .filter((f) => f.pinOrder !== null)
        .sort((a, b) => a.pinOrder! - b.pinOrder!);
      if (cur.pinOrder !== null) {
        // Already there: the pin right after it is `before` (or it's last and `before` is null).
        const next = all[all.findIndex((f) => f.id === id) + 1]?.id ?? null;
        if (next === before) return false;
      }
      const pins = all.filter((f) => f.id !== id);
      const i = before === null ? pins.length : pins.findIndex((f) => f.id === before);
      if (i < 0) return false;
      const order = between(pins[i - 1]?.pinOrder ?? null, pins[i]?.pinOrder ?? null);
      const pinning = cur.pinOrder === null;
      return store.mutate(pinning ? 'Pinned' : 'Moved a pin', (tx) =>
        tx.put('folders', folderRow({ ...cur, pinOrder: order, pinned: true, ...(pinning ? { touchedAt: now() } : {}) })),
      );
    },

    addBlock(folderId, kind, after) {
      if (!state.folders[folderId]) return null;
      const list = blocksOf(folderId);
      const i = after === undefined ? list.length : list.findIndex((b) => b.id === after) + 1;
      const position = between(list[i - 1]?.position ?? null, list[i]?.position ?? null);
      const b = newBlock(now(), folderId, kind, '', position);
      return store.mutate('Added a line', (tx) => {
        tx.put('blocks', blockRow(b));
        touch(tx, folderId);
      })
        ? b
        : null;
    },
    updateBlock(id, patch) {
      const cur = state.blocks[id];
      if (!cur) return;
      const textOnly = Object.keys(patch).every((k) => k === 'body');
      const edited = patch.body !== undefined && patch.body !== cur.body;
      store.mutate(
        'Edited a line',
        (tx) => {
          tx.put('blocks', blockRow({ ...cur, ...patch, ...(edited ? { editedAt: now() } : {}) }));
          touch(tx, cur.folderId);
        },
        textOnly ? { coalesce: `block:${id}` } : {},
      );
    },
    moveBlock(id, before) {
      const cur = state.blocks[id];
      if (!cur) return;
      const list = blocksOf(cur.folderId).filter((b) => b.id !== id);
      const i = before === null ? list.length : list.findIndex((b) => b.id === before);
      if (i < 0) return;
      const position = between(list[i - 1]?.position ?? null, list[i]?.position ?? null);
      store.mutate('Moved a line', (tx) => tx.put('blocks', blockRow({ ...cur, position })));
    },
    deleteBlock(id) {
      const cur = state.blocks[id];
      return !!cur && store.mutate('Deleted a line', (tx) => {
        tx.remove('blocks', { id });
        dropNoteSchedule(tx, id);
        touch(tx, cur.folderId);
      });
    },

    addNote(folderId, body, o = {}) {
      const f = state.folders[folderId];
      if (!f) return null;
      const list = blocksOf(folderId);
      // Position only orders the folder's own order: there, first after the pinned notes.
      const first = f.notesCustom ? notesShown(list, true).find((b) => !b.pinned) : undefined;
      const i = first ? list.indexOf(first) : list.length;
      const b = newBlock(now(), folderId, o.subtask ? 'check' : 'text', body, between(list[i - 1]?.position ?? null, list[i]?.position ?? null));
      return store.mutate(o.subtask ? 'Added a subtask' : 'Added a note', (tx) => {
        tx.put('blocks', blockRow(b));
        touch(tx, folderId);
      })
        ? b
        : null;
    },
    setNotePinned(id, pinned) {
      const cur = state.blocks[id];
      if (!cur || cur.pinned === pinned) return false;
      // Pinning puts it first among the pinned (they're ordered by position).
      const top = pinned
        ? blocksOf(cur.folderId).reduce<number | null>((m, b) => (b.pinned && (m === null || b.position < m) ? b.position : m), null)
        : null;
      const position = top === null ? cur.position : between(null, top);
      return store.mutate(pinned ? 'Pinned a note' : 'Unpinned a note', (tx) => tx.put('blocks', blockRow({ ...cur, pinned, position })));
    },
    setNoteKind(id, kind) {
      const cur = state.blocks[id];
      if (!cur || cur.kind === kind) return false;
      return store.mutate(kind === 'check' ? 'Made it a subtask' : 'Made it a note', (tx) => {
        tx.put('blocks', blockRow({ ...cur, kind, checked: kind === 'check' && cur.checked }));
        if (kind === 'text') dropNoteSchedule(tx, id);
      });
    },
    moveNote(id, beforeId) {
      const cur = state.blocks[id];
      const f = cur && state.folders[cur.folderId];
      if (!cur || !f || beforeId === id) return false;
      const shown = notesShown(blocksOf(f.id), f.notesCustom);
      const group = shown.filter((b) => b.pinned === cur.pinned && b.id !== id);
      const i = beforeId === null ? group.length : group.findIndex((b) => b.id === beforeId);
      if (i < 0) return false;
      group.splice(i, 0, cur);
      const order = cur.pinned ? [...group, ...shown.filter((b) => !b.pinned)] : [...shown.filter((b) => b.pinned), ...group];
      if (f.notesCustom && order.every((b, k) => b === shown[k])) return false;
      // Every note gets its place as shown, so leaving newest first keeps what the person saw.
      return store.mutate('Moved a note', (tx) => {
        order.forEach((b, k) => {
          const position = (k + 1) * 1024;
          if (b.position !== position) tx.put('blocks', blockRow({ ...b, position }));
        });
        if (!f.notesCustom) tx.put('folders', folderRow({ ...f, notesCustom: true }));
      });
    },
    setNotesNewestFirst(folderId) {
      const f = state.folders[folderId];
      if (!f || !f.notesCustom) return false;
      return store.mutate('Newest first', (tx) => tx.put('folders', folderRow({ ...f, notesCustom: false })));
    },
    setUrgency(folderId, gravity) {
      const f = state.folders[folderId];
      const color = colorForGravity(gravity);
      if (!f || (gravity !== null && color === null) || (f.gravity === gravity && f.color === color)) return false;
      return store.mutate(gravity === null ? 'Cleared urgency' : 'Set urgency', (tx) =>
        tx.put('folders', folderRow({ ...f, gravity, color, touchedAt: now() })),
      );
    },
    setTucked(ids, tucked) {
      const next = withTucked(state.kv[TUCKED_KEY], ids, tucked, (id) => !!state.folders[id]);
      if (next === null) return false;
      return store.mutate(tucked ? 'Tucked away' : 'Brought back', () => {}, { kv: { [TUCKED_KEY]: next } });
    },
    setHomeOrder(group) {
      const next = withGroupOrder(state.kv[ORDER_KEY], group, (id) => !!state.folders[id]);
      if (next === null) return false;
      return store.mutate('Moved', () => {}, { kv: { [ORDER_KEY]: next } });
    },
    setKind(folderId, kind) {
      const f = state.folders[folderId];
      if (!f || f.kind === kind || (kind !== null && kind !== 'habit' && kind !== 'task')) return false;
      return store.mutate(kind === null ? 'Cleared habit or task' : kind === 'habit' ? 'Made it a habit' : 'Made it a task', (tx) =>
        tx.put('folders', folderRow({ ...f, kind, touchedAt: now() })),
      );
    },

    createSpace(name, color) {
      const last = Object.values(state.spaces).reduce<number | null>((m, s) => (m === null || s.position > m ? s.position : m), null);
      const sp: Space = { id: newId(now()), name, color, position: between(last, null), symbol: null };
      return store.mutate('Made a space', (tx) => tx.put('spaces', spaceRow(sp))) ? sp : null;
    },
    updateSpace(id, patch) {
      const cur = state.spaces[id];
      if (cur) store.mutate('Edited a space', (tx) => tx.put('spaces', spaceRow({ ...cur, ...patch })));
    },
    moveSpace(id, before) {
      const cur = state.spaces[id];
      if (!cur) return;
      const list = Object.values(state.spaces).filter((s) => s.id !== id).sort((a, b) => a.position - b.position);
      const i = before === null ? list.length : list.findIndex((s) => s.id === before);
      if (i < 0) return;
      const position = between(list[i - 1]?.position ?? null, list[i]?.position ?? null);
      store.mutate('Moved a space', (tx) => tx.put('spaces', spaceRow({ ...cur, position })));
    },
    deleteSpace(id) {
      if (!state.spaces[id]) return false;
      return store.mutate('Deleted space', (tx, s) => {
        tx.remove('spaces', { id });
        for (const [fid, sids] of Object.entries(s.folderSpaces)) {
          if (sids.includes(id)) tx.remove('folder_spaces', { folder_id: fid, space_id: id });
        }
      });
    },
    setFolderSpaces(folderId, spaceIds) {
      if (!state.folders[folderId]) return false;
      const have = state.folderSpaces[folderId] ?? [];
      const want = spaceIds.filter((sid) => state.spaces[sid]);
      return store.mutate('Changed spaces', (tx) => {
        for (const sid of have) if (!want.includes(sid)) tx.remove('folder_spaces', { folder_id: folderId, space_id: sid });
        for (const sid of want) if (!have.includes(sid)) tx.put('folder_spaces', { folder_id: folderId, space_id: sid });
        touch(tx, folderId);
      });
    },
    addToSpace(folderIds, spaceId) {
      if (!state.spaces[spaceId]) return false;
      const ids = folderIds.filter((id) => state.folders[id] && !(state.folderSpaces[id] ?? []).includes(spaceId));
      return ids.length > 0 && store.mutate('Added to a space', (tx) => ids.forEach((id) => tx.put('folder_spaces', { folder_id: id, space_id: spaceId })));
    },
    setSchedule(folderId, s) {
      if (!state.folders[folderId]) return false;
      const existing = Object.values(state.schedules).filter((x) => x.folderId === folderId && x.blockId === null);
      if (!s && !existing.length) return false;
      return store.mutate(s ? 'Scheduled' : 'Removed the schedule', (tx) => {
        for (const x of existing) tx.remove('schedules', { id: x.id });
        // A new schedule keeps the travel time the user already gave for this folder, and who it's for.
        const keep = existing[0];
        if (s)
          tx.put('schedules', scheduleRow({
            travelMinutes: keep?.travelMinutes ?? null, travelSource: keep?.travelSource ?? null, assignedTo: keep?.assignedTo ?? null,
            ...s, id: newId(now()), folderId, blockId: null,
          }));
        touch(tx, folderId);
      });
    },
    setNoteSchedule(blockId, when) {
      const block = state.blocks[blockId];
      if (!block) return false;
      const had = noteSchedule(state, blockId);
      if (!when) {
        return !!had && store.mutate('Removed the time', (tx) => {
          dropNoteSchedule(tx, blockId);
          touch(tx, block.folderId);
        });
      }
      const { date, startMinute } = when;
      if (block.kind !== 'check' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
      if (startMinute !== null && !(Number.isInteger(startMinute) && startMinute >= 0 && startMinute < 24 * 60)) return false;
      // Every time of a folder shares its travel: a new one takes the folder's own.
      const own = Object.values(state.schedules).find((x) => x.folderId === block.folderId && x.blockId === null);
      const next: ScheduleRow = {
        travelMinutes: own?.travelMinutes ?? null, travelSource: own?.travelSource ?? null, assignedTo: null, ...had,
        id: had?.id ?? newId(now()), folderId: block.folderId, blockId, recur: 'once', days: [],
        date, startMinute, durationMinutes: startMinute === null ? null : 60,
      };
      if (had && JSON.stringify(scheduleRow(next)) === JSON.stringify(scheduleRow(had))) return false;
      return store.mutate(had ? 'Changed the time' : 'Scheduled', (tx) => {
        tx.put('schedules', scheduleRow(next));
        touch(tx, block.folderId);
      });
    },

    checkIn(block, choice, at = new Date(now()), target, occupied = []) {
      if (!state.folders[block.goalId]) return false;
      // Only a point that's still open can be checked in (never overwrite Done, never decide twice).
      const stored = state.occurrences[block.id];
      if (stored && stored.status !== 'pending') return false;
      const { recoveryChoice: _old, ...fresh } = stored ?? block;
      if (choice === 'postpone') {
        if (!target) return false;
        return moveBlock(fresh, target, at, occupied, 'missed');
      }
      const next: ScheduleBlock = { ...fresh, status: choice, completedAt: choice === 'done' ? at.toISOString() : null };
      return store.mutate('Checked in', (tx) => tx.put('occurrences', occurrenceRow(next)));
    },
    recover(block, optionId, at = new Date(now()), occupied = []) {
      if (!state.folders[block.goalId]) return false;
      // Only a stored miss that hasn't been decided yet.
      const stored = state.occurrences[block.id];
      if (!stored || stored.status !== 'missed' || stored.recoveryChoice) return false;
      block = stored;
      if (optionId === 'tomorrow' || optionId === 'this-week') return moveBlock(block, optionId, at, occupied, block.status);
      return store.mutate('Checked in', (tx) => tx.put('occurrences', occurrenceRow({ ...block, recoveryChoice: optionId })));
    },
    updateSchedule(folderId, patch, scheduleId) {
      const sched = scheduleId
        ? state.schedules[scheduleId]?.folderId === folderId ? state.schedules[scheduleId] : undefined
        : Object.values(state.schedules).find((x) => x.folderId === folderId && x.blockId === null);
      if (!sched) return false;
      if (patch.durationMinutes != null && (patch.durationMinutes < 5 || patch.durationMinutes > 24 * 60)) return false;
      if (patch.startMinute != null && (patch.startMinute < 0 || patch.startMinute >= 24 * 60)) return false;
      const next = { ...sched, ...patch };
      if (JSON.stringify(next) === JSON.stringify(sched)) return false;
      return store.mutate('Changed the time', (tx) => {
        tx.put('schedules', scheduleRow(next));
        touch(tx, folderId);
      });
    },
    setTravel(folderId, minutes) {
      // Travel is the folder's (getting there is the same whichever day): every one of its times gets it.
      const mine = Object.values(state.schedules).filter((x) => x.folderId === folderId);
      if (!mine.length) return false;
      const m = minutes === null ? null : Math.max(0, Math.round(minutes));
      return store.mutate('Set travel time', (tx) => {
        for (const sched of mine) tx.put('schedules', scheduleRow({ ...sched, travelMinutes: m, travelSource: m === null ? null : 'user-stated' }));
      });
    },
    removeSchedule(scheduleId) {
      const sched = state.schedules[scheduleId];
      if (!sched) return false;
      return store.mutate('Removed a time', (tx) => {
        tx.remove('schedules', { id: scheduleId });
        touch(tx, sched.folderId);
      });
    },
    assignSchedule(scheduleId, userId) {
      const sched = state.schedules[scheduleId];
      if (!sched || (sched.assignedTo ?? null) === userId) return false;
      return store.mutate(userId ? 'Assigned a time' : 'Made a time everyone’s', (tx) => tx.put('schedules', scheduleRow({ ...sched, assignedTo: userId })));
    },
    applyPlan(plan, label) {
      const t = now();
      const inSpace = plan.space && 'id' in plan.space ? state.spaces[plan.space.id] : null;
      if (plan.space && 'id' in plan.space && !inSpace) return null;
      const existing = 'id' in plan.folder ? state.folders[plan.folder.id] : null;
      if ('id' in plan.folder && !existing) return null;
      const title = 'title' in plan.folder ? plan.folder.title.trim() : '';
      if (!existing && !title && !plan.schedules.length && !plan.lines.length) return null;
      if (existing && !plan.schedules.length && !plan.lines.length && !plan.space) return null;
      const newSpace: Space | null =
        plan.space && 'name' in plan.space
          ? { id: newId(t), name: plan.space.name.trim(), color: plan.space.color, position: between(Object.values(state.spaces).reduce<number | null>((m, x) => (m === null || x.position > m ? x.position : m), null), null), symbol: null }
          : null;
      const spaceId = inSpace?.id ?? newSpace?.id ?? null;
      const folder: Folder = existing ?? newFolder(t, title);
      // The folder's own times (a subtask's time is the subtask's).
      const own = Object.values(state.schedules).filter((x) => x.folderId === folder.id && x.blockId === null);
      const travel = own[0];
      // Never a time the folder already has (saying a rota again), nor the same one twice in one plan.
      const sig = (x: { recur: string; date: string | null; days: number[]; startMinute: number | null; durationMinutes: number | null }) =>
        `${x.recur}|${x.date}|${[...x.days].sort().join(',')}|${x.startMinute}|${x.durationMinutes}`;
      const have = new Set(own.map(sig));
      const fresh = plan.schedules.filter((x) => {
        const k = sig(x);
        if (have.has(k)) return false;
        have.add(k);
        return true;
      });
      if (existing && !fresh.length && !plan.lines.length && !(spaceId && !(state.folderSpaces[folder.id] ?? []).includes(spaceId))) return null;
      const after = blocksOf(folder.id);
      let pos = after.length ? after[after.length - 1].position : 0;
      const ok = store.mutate(label, (tx) => {
        if (newSpace) tx.put('spaces', spaceRow(newSpace));
        if (!existing) tx.put('folders', folderRow(folder));
        if (spaceId && !(state.folderSpaces[folder.id] ?? []).includes(spaceId)) tx.put('folder_spaces', { folder_id: folder.id, space_id: spaceId });
        for (const sc of fresh)
          tx.put('schedules', scheduleRow({
            travelMinutes: travel?.travelMinutes ?? null, travelSource: travel?.travelSource ?? null,
            ...sc, id: newId(t), folderId: folder.id, blockId: null,
          }));
        for (const l of plan.lines) {
          pos += 1024;
          tx.put('blocks', blockRow(newBlock(t, folder.id, l.kind, l.body, pos)));
        }
        if (existing) touch(tx, folder.id);
      });
      return ok ? { folderId: folder.id, spaceId } : null;
    },

    exportAll() {
      const out: Record<string, Row[]> = {};
      for (const t of TABLES) out[t] = [...tables[t].values()];
      out.kv = db.all<Row>('select key, value from kv').filter((r) => !SYNC_KV.test(String(r.key)));
      out.drafts = db.all<Row>('select key, body, updated_at from drafts');
      // The version the rows actually have (a read-only older database exports as what it is).
      return { app: 'budge-2', version: userVersion(db), exportedAt: new Date(now()).toISOString(), tables: out };
    },

    applyRemote(changes, kv, gen, pushes = [], swap) {
      if (readOnly) return refuse();
      if (gen !== undefined && gen !== generation) return false;
      const real = changes.filter((c) => !sameRow(tables[c.table].get(c.key) ?? null, c.row));
      const newKv = Object.fromEntries(Object.entries(kv ?? {}).filter(([k, v]) => state.kv[k] !== v));
      const drafts = [...(swap?.became ?? [])].map(([was, now]) => [`note:${was}`, `note:${now}`]).filter(([was]) => was in state.drafts);
      const rebased = rebaseUndo(real, swap?.swapped);
      const had = swaps;
      if (swap?.swapped.size) {
        const { childrenOf } = syncView(tables);
        const ids = [...swap.swapped].flatMap((f) => [f, ...childrenOf(f).map((c) => String(c.row.id))]);
        swaps = [...had, { became: new Map([...swap.became, ...swap.lines]), swapped: new Set(ids) }];
      }
      if (swaps === had && !real.length && !Object.keys(newKv).length && !pushes.length && !swap?.drop.length && !drafts.length && !rebased.length) return true;
      const ok = apply(real, () => {
        for (const [k, v] of Object.entries(newKv)) db.run('insert or replace into kv (key, value) values (?, ?)', [k, v]);
        for (const e of rebased) {
          if (e.snaps.length) db.run('update undo set op = ? where seq = ?', [entryOp(e), e.seq]);
          else db.run('delete from undo where seq = ?', [e.seq]);
        }
        for (const seq of swap?.drop ?? []) db.run('delete from outbox where seq = ?', [seq]);
        for (const [was, now] of drafts) db.run('update or replace drafts set key = ? where key = ?', [now, was]);
        enqueue(pushes);
      }, (st) => ({
        ...st,
        kv: Object.keys(newKv).length ? { ...st.kv, ...newKv } : st.kv,
        drafts: drafts.length ? Object.fromEntries(Object.entries(st.drafts).map(([k, v]) => [drafts.find(([was]) => was === k)?.[1] ?? k, v])) : st.drafts,
      }), false);
      if (ok === null) {
        if (swaps !== had) {
          swaps = had;
          notify();
        }
        return false;
      }
      for (const e of rebased) {
        const i = undoStack.findIndex((x) => x.seq === e.seq);
        if (i < 0) continue;
        if (e.snaps.length) undoStack[i] = e;
        else {
          undoStack.splice(i, 1);
          retired.add(e.seq);
        }
      }
      return true;
    },

    generation: () => generation,

    follow: () => follow(() => swaps),

    syncView: () => syncView(tables),

    queuePushes(pushes, kv) {
      if (readOnly) return refuse();
      try {
        db.transaction(() => {
          enqueue(pushes);
          for (const [k, v] of Object.entries(kv ?? {})) db.run('insert or replace into kv (key, value) values (?, ?)', [k, v]);
        });
      } catch (e) {
        opts.onError?.(e instanceof Error ? e : new Error(String(e)));
        return false;
      }
      if (kv && Object.keys(kv).length) {
        state = { ...state, kv: { ...state.kv, ...kv } };
        notify();
      }
      return true;
    },

    pendingPushes(limit) {
      return db.all<{ seq: number; kind: Pending['kind']; tbl: string; id: string; space: string; row: string | null }>(
        'select seq, kind, tbl, id, space, row from outbox order by seq limit ?', [limit],
      ).map((r) => ({ seq: r.seq, kind: r.kind, table: r.tbl as Pending['table'], id: r.id, spaceId: r.space, row: r.row === null ? null : (JSON.parse(r.row) as Row) }) as Pending);
    },

    donePushes(upTo) {
      try {
        db.run('delete from outbox where seq <= ?', [upTo]);
      } catch (e) {
        opts.onError?.(e instanceof Error ? e : new Error(String(e)));
      }
    },

    importBudge1(plan) {
      if (!plan.rows.length || plan.rows.some((r) => tables[r.table].has(rowKey(r.table, r.row)))) return false;
      return store.mutate(
        'Import from Budge 1',
        (tx) => { for (const r of plan.rows) tx.put(r.table, r.row); },
        { kv: { 'import.budge1.ids': JSON.stringify(plan.imported) } },
      );
    },

    budge1Imported() {
      try {
        const v = JSON.parse(state.kv['import.budge1.ids'] ?? '[]');
        return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
      } catch {
        return new Set<string>();
      }
    },

    importAll(file) {
      if (readOnly) return { ok: false, reason: S_READ_ONLY };
      const problem = checkImport(file);
      if (problem) return { ok: false, reason: problem };
      const names = TRANSFER_TABLES;
      const rows = (file as { tables: Record<string, Row[]> }).tables;
      // Shared Spaces stay linked; the next pull starts over and brings their current content back in.
      const linked = state.kv['sync.v1'];
      try {
        db.transaction(() => {
          // This phone's own settings stay; everything else is replaced.
          // Shared Spaces start over: nothing queued, and the next pull fetches them whole (sync.* isn't kept).
          for (const n of [...names, 'undo', 'outbox']) db.run(n === 'kv' ? 'delete from kv where ' + localKeep() : `delete from ${n}`);
          for (const n of names) {
            for (const r of rows[n]) {
              if (n === 'kv' && (LOCAL_KV.test(String(r.key)) || SYNC_KV.test(String(r.key)))) continue;
              const cols = Object.keys(r);
              db.run(`insert into ${n} (${cols.map((c) => `"${c}"`).join(', ')}) values (${cols.map(() => '?').join(', ')})`, cols.map((c) => r[c] as SqlValue));
            }
          }
          // An export from before Storage 7 gets its one-urgency update, as the phone it came from would have.
          if ((file as { version: number }).version < 7) db.exec(ONE_URGENCY);
          if (linked) db.run("insert into kv (key, value) values ('sync.v1', ?)", [restartCursor(linked)]);
        });
      } catch {
        return { ok: false, reason: "That file couldn't be read in. Nothing was changed." };
      }
      reload();
      return { ok: true };
    },

    deleteEverything() {
      if (readOnly) return refuse();
      try {
        db.transaction(() => {
          for (const n of [...TABLES, 'drafts', 'undo', 'outbox']) db.run(`delete from ${n}`);
          db.run("delete from kv where key not in ('onboarded', 'whatsnew.seen')");
        });
      } catch (e) {
        opts.onError?.(e instanceof Error ? e : new Error(String(e)));
        return false;
      }
      // Gone from the file too, not just marked free.
      try {
        db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
        db.exec('VACUUM');
      } catch {
        // best effort
      }
      reload();
      return true;
    },

    setKv(key, value) {
      if (readOnly) return void refuse();
      plain({ ...state, kv: { ...state.kv, [key]: value } }, () =>
        db.run('insert into kv (key, value) values (?, ?) on conflict(key) do update set value = excluded.value', [key, value]),
      );
    },
    setDraft(key, body) {
      if (body === '') return store.clearDraft(key);
      if (readOnly) return void refuse();
      plain(
        { ...state, drafts: { ...state.drafts, [key]: body } },
        () =>
          db.run(
            'insert into drafts (key, body, updated_at) values (?, ?, ?) on conflict(key) do update set body = excluded.body, updated_at = excluded.updated_at',
            [key, body, now()],
          ),
        true,
      );
    },
    clearDraft(key) {
      if (!(key in state.drafts) || readOnly) return;
      const drafts = { ...state.drafts };
      delete drafts[key];
      plain({ ...state, drafts }, () => db.run('delete from drafts where key = ?', [key]));
    },
  };


  /** Clears a draft in the same write as a mutation. */
  function clearing(...keys: string[]) {
    return {
      also: () => {
        for (const k of keys) db.run('delete from drafts where key = ?', [k]);
      },
      next: (s: State) => {
        if (!keys.some((k) => k in s.drafts)) return s;
        const drafts = { ...s.drafts };
        for (const k of keys) delete drafts[k];
        return { ...s, drafts };
      },
    };
  }

  function plain(next: State, write: () => void, keepOnFail = false): void {
    const prev = state;
    state = next;
    notify();
    try {
      db.transaction(write);
    } catch (e) {
      if (!keepOnFail) {
        state = prev;
        notify();
      }
      opts.onError?.(e instanceof Error ? e : new Error(String(e)));
    }
  }

  /** Everything from the database again (after import / delete everything); undo starts empty. */
  function reload() {
    generation++;
    for (const name of TABLES) {
      tables[name] = new Map();
      for (const r of db.all<Row>(`select * from ${name}`)) tables[name].set(rowKey(name, r), r);
    }
    const kv = Object.fromEntries(db.all<{ key: string; value: string }>('select key, value from kv').map((r) => [r.key, r.value]));
    const drafts = Object.fromEntries(db.all<{ key: string; body: string }>('select key, body from drafts').map((r) => [r.key, r.body]));
    undoStack.splice(0, undoStack.length);
    state = derive(tables, kv, drafts);
    notify();
  }

  function blocksOf(folderId: string): Block[] {
    return Object.values(state.blocks).filter((b) => b.folderId === folderId).sort((a, b) => a.position - b.position);
  }
  function topPin(): number {
    const min = Object.values(state.folders).reduce<number | null>(
      (m, f) => (f.pinOrder === null ? m : m === null || f.pinOrder < m ? f.pinOrder : m),
      null,
    );
    return between(null, min);
  }
  /** Takes a subtask's time off (with the change that made it no subtask, so one Undo brings both back). */
  function dropNoteSchedule(tx: Tx, blockId: string) {
    for (const x of Object.values(state.schedules)) if (x.blockId === blockId) tx.remove('schedules', { id: x.id });
  }
  function touch(tx: Tx, folderId: string) {
    const f = state.folders[folderId];
    if (f) tx.put('folders', folderRow({ ...f, touchedAt: now() }));
  }
  /** The miss (with its decision) and the moved session, as one action — Budge never rewrites what happened. */
  function moveBlock(block: ScheduleBlock, target: 'tomorrow' | 'this-week', at: Date, occupied: ScheduleBlock[], status: ScheduleBlock['status']): boolean {
    const { recoveryChoice: _none, ...plain } = block;
    const decided: ScheduleBlock = { ...plain, status: status === 'pending' ? 'missed' : status, recoveryChoice: target };
    // The moved session is a new, open point: it must not carry the miss's decision with it.
    const base: ScheduleBlock = { ...plain, status: decided.status };
    const after = applyRecovery(target, base, [base], () => newId(at.getTime()), at, occupied.length ? occupied : [base]);
    const moved = after.find((b) => b.id !== base.id);
    return store.mutate('Moved', (tx) => {
      tx.put('occurrences', occurrenceRow(decided));
      if (moved) tx.put('occurrences', occurrenceRow(moved));
    });
  }

  function removeFolder(tx: Tx, s: State, id: string) {
    tx.remove('folders', { id });
    for (const o of Object.values(s.occurrences)) if (o.goalId === id) tx.remove('occurrences', { id: o.id });
    for (const b of Object.values(s.blocks)) if (b.folderId === id) tx.remove('blocks', { id: b.id });
    for (const x of Object.values(s.schedules)) if (x.folderId === id) tx.remove('schedules', { id: x.id });
    for (const sid of s.folderSpaces[id] ?? []) tx.remove('folder_spaces', { folder_id: id, space_id: sid });
  }

  return store;
}
