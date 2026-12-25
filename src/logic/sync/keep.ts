/**
 * Budge 2 — an idea that's live in two places, and is two ideas: what makes it so.
 *
 * The same idea can be live in a Space of this person's own and in one shared with others, each copy with words of its
 * own (copies.ts). Two such copies are never one idea again, so they get two ids: the shared one keeps the idea's, and
 * the person's own becomes an idea of its own, private, in the Spaces of theirs it was in.
 *
 * - `apart` does it on the server, for every idea it finds live like that, in one write: a phone sends that and pulls,
 *   so all of them follow alike. The new ids are made from the old ones, so two phones that do it at once make one new
 *   idea. Two copies that say the same need no second idea.
 * - `setAside` does it on this phone, as part of a pull, when the copy it shows is gone and another was there all along:
 *   what this phone has, with everything not sent yet, becomes the person's own.
 *
 * Nothing that's unsent is ever mixed into a copy it wasn't written for.
 *
 * Pure.
 */
import type { Row } from '../../data/rows';
import type { Pending } from '../../data/store';
import type { BatchOp } from '../../sync/engine';
import { copies, dead, moves, type Shown } from './copies';
import { CHILDREN, isNews, PHONE_COLUMNS, phoneRow, pick, syncedIn, waitingFrom, type Change, type Pulled, type SyncState } from './incoming';
import { isRestamp, serverRow, UNSORTED, type Homes, type Push, type View } from './outgoing';

type Synced = keyof typeof PHONE_COLUMNS;
type Child = { table: (typeof CHILDREN)[number]; row: Row };
/** One copy of an idea, in the phone's own rows. */
interface Copy { folder: Row; children: Child[] }
const key = (table: string, id: unknown) => `${table}\u0001${id}`;

/** One copy as the server has it, in a Space (server id). */
function copyIn(pulled: Pulled, f: string, space: string): Copy {
  const live = (r: Row) => !dead(r) && r.space_id === space;
  return {
    folder: phoneRow('folders', pulled.folders.find((r) => r.id === f && live(r))!),
    children: CHILDREN.flatMap((table) => pulled[table].filter((r) => r.folder_id === f && live(r)).map((r) => ({ table, row: phoneRow(table, r) }))),
  };
}

/** Columns that don't say anything of themselves (see `says`). */
const SILENT: ReadonlySet<string> = new Set(['id', 'folder_id', 'created_at', 'touched_at', 'edited_at', 'color', 'position', 'block_id', 'schedule_id', 'assigned_to']);
const said = (table: Synced, row: Row) => PHONE_COLUMNS[table].filter((c) => !SILENT.has(c)).map((c) => row[c] ?? null);

/** Whether a row still says the same, whenever it was touched. */
const sameRow = (table: Synced, a: Row, b: Row) => PHONE_COLUMNS[table].every((c) => c === 'touched_at' || c === 'edited_at' || (a[c] ?? null) === (b[c] ?? null));

/**
 * What a copy says, to compare it with another: not its ids, nor when it was made or changed. The colour goes with the
 * urgency. A line's position counts as its place among the others; the line a time is for, and the time a check-in is
 * for, as what those say; and who one is for, as it would in a Space of their own: this person, or anyone.
 */
function says({ folder, children }: Copy, me: string): string {
  const of = (table: Child['table']) => children.filter((c) => c.table === table).map((c) => c.row);
  const whose = (r: Row) => r.assigned_to === me;
  const lines = of('blocks').sort((a, b) => Number(a.position) - Number(b.position) || (String(a.id) < String(b.id) ? -1 : 1));
  const times = new Map(of('schedules').map((t) => [t.id, JSON.stringify([said('schedules', t), whose(t), lines.findIndex((l) => l.id === t.block_id)])]));
  const checkIns = of('occurrences').map((o) => JSON.stringify([said('occurrences', o), whose(o), times.get(o.schedule_id) ?? null]));
  return JSON.stringify([said('folders', folder), lines.map((l) => said('blocks', l)), [...times.values()].sort(), checkIns.sort()]);
}

/** What the idea says as this phone shows it, or null if it isn't here. */
export function saysNow(view: Pick<View, 'get' | 'childrenOf'>, f: string, me: string): string | null {
  const folder = view.get('folders', f);
  return folder && says({ folder, children: view.childrenOf(f) as Child[] }, me);
}

// ── New ids ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** An old id → the new one. A check-in made from a time has that time's id and the day (occurrenceId), and keeps the day. */
type Rename = (id: string) => string;
const renaming = (make: (id: string) => string): Rename => (id) => {
  const day = id.indexOf('@');
  return day < 0 ? make(id) : make(id.slice(0, day)) + id.slice(day);
};
/** Random ones: nobody else makes these. */
function anew(newId: () => string): Rename {
  const made = new Map<string, string>();
  return renaming((id) => made.get(id) ?? made.set(id, newId()).get(id)!);
}
/**
 * Ones made for one parting of an idea, from the Space (server id) the copy was in and since when the copy that stays
 * has been live: so every phone that parts the same two copies gives the new idea the same ids. `n` if those are taken.
 */
const madeFrom = (f: string, space: string, since: unknown, n = 0): Rename => parting(hashed([f, space, since, n].join('\u0000')).slice(0, HALF));
/** The first half of a new id says what it was made of, the second which parting it was. */
const HALF = 14;
export const madeOf = (id: string) => hashed(id).slice(0, HALF);
/** Whether an idea has the id of one made like that. (Ids made any other way are shorter: data/ids.ts.) */
const isMade = (id: string) => id.length === 2 * HALF;
const madeOfIt = (r: Row, f: string) => isMade(String(r.id)) && String(r.id).slice(0, HALF) === madeOf(f);
const parting = (which: string): Rename => renaming((id) => madeOf(id) + which);
/** 28 characters from any text (cyrb128, a public-domain hash): plenty never to meet another, and not a secret. */
function hashed(text: string): string {
  let [a, b, c, d] = [1779033703, 3144134277, 1013904242, 2773480762];
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i);
    a = b ^ Math.imul(a ^ k, 597399067);
    b = c ^ Math.imul(b ^ k, 2869860233);
    c = d ^ Math.imul(c ^ k, 951274213);
    d = a ^ Math.imul(d ^ k, 2716044179);
  }
  a = Math.imul(c ^ (a >>> 18), 597399067);
  b = Math.imul(d ^ (b >>> 22), 2869860233);
  c = Math.imul(a ^ (c >>> 17), 951274213);
  d = Math.imul(b ^ (d >>> 19), 2716044179);
  a ^= b ^ c ^ d;
  return [a, b ^ a, c ^ a, d ^ a].map((x) => (x >>> 0).toString(36).padStart(7, '0')).join('');
}

/** The same fields, for the same row under its new id. */
function renamed(row: Row, id: Rename): Row {
  const out = { ...row };
  for (const c of ['id', 'folder_id', 'block_id', 'schedule_id']) if (typeof out[c] === 'string') out[c] = id(out[c]);
  return out;
}
/** The same idea as one of its own, this person's alone: new ids throughout, each still pointing at its own. (A pin stays.) */
function another({ folder, children }: Copy, me: string, id: Rename): Copy {
  const has = new Set(children.map(({ row }) => row.id));
  return {
    folder: { ...renamed(folder, id), pinned: 0, pin_order: null },
    children: children.map(({ table, row }) => {
      const own = { ...row };
      for (const c of ['block_id', 'schedule_id']) if (c in own && !has.has(own[c])) own[c] = null;
      if ('assigned_to' in own && own.assigned_to !== me) own.assigned_to = null;
      return { table, row: renamed(own, id) };
    }),
  };
}

// ── On the server ───────────────────────────────────────────────────────────────────────────────────────────────────

/** One idea to be two: the new one's writes, and those that take the old copies away, sent once all of `make` landed. */
export interface Parting { make: BatchOp[]; then: BatchOp[] }

/** Whether what's in a Space of theirs is an idea of its own already, that says the same: then that copy only waits to be deleted. */
function madeOfThis(pulled: Pulled, spaces: ReadonlyMap<string, boolean>, f: string, space: string, me: string): boolean {
  const its = pulled.folders.filter((r) => madeOfIt(r, f) && !dead(r) && spaces.get(String(r.space_id)));
  const words = its.length && says(copyIn(pulled, f, space), me);
  return its.some((r) => says(copyIn(pulled, String(r.id), String(r.space_id)), me) === words);
}

/**
 * What it takes so that no idea is live in a Space of this person's own and in a shared one, nor in one that's `going`
 * and in another. The copy that stays keeps the id; each other version becomes an idea of its own, in the Spaces of
 * theirs it was in. If one is there already (an earlier try, or another phone), only what it lacks is sent: what it has
 * may be newer.
 */
export function apart(input: {
  /** Everything this person can see (a pull from the very start). */
  pulled: Pulled;
  state: SyncState;
  whole: boolean;
  me: string;
  /** Spaces (server ids) about to go from the server. */
  going?: ReadonlySet<string>;
  /** Those that are gone from the phone too: what was in one is in no Space. */
  lost?: ReadonlySet<string>;
  /**
   * The writes still waiting to go: a copy of their own that this phone is moving or deleting counts as gone already,
   * and one it's putting in a shared Space (back, for an edit) as there.
   */
  queue?: readonly Push[];
  /** The phone: what it's putting in a shared Space is what it says here. */
  view?: View;
}): Parting[] {
  const { pulled, state, whole, me, going = new Set(), lost = new Set(), queue = [], view } = input;
  const { on, spaces } = syncedIn(pulled, state, whole);
  const unsorted = on ? pulled.spaces.find((s) => !!s.unsorted)?.id : undefined;
  // (An idea of its own that's in one of `lost` goes with it: that's no reason to let the old copy go.)
  const staysIn = new Map([...spaces].filter(([s]) => !lost.has(s)));
  const leaving = new Set(queue.filter((p) => p.table === 'folders' && p.kind === 'tombstone' && state.spaces[p.spaceId]?.personal).map((p) => key(state.spaces[p.spaceId].server, p.id)));
  const others = new Set(Object.values(state.spaces).filter((s) => !s.personal && !going.has(s.server)).map((s) => s.server));
  const coming = new Set(queue.filter((p) => p.table === 'folders' && p.kind === 'whole' && others.has(state.spaces[p.spaceId]?.server)).map((p) => p.id));
  const copiesOf = new Map<string, Row[]>();
  for (const r of pulled.folders) if (!dead(r) && spaces.has(String(r.space_id)) && !leaving.has(key(String(r.space_id), r.id))) copiesOf.set(String(r.id), [...(copiesOf.get(String(r.id)) ?? []), r]);
  /** Only this person can have made it: it's in a Space of theirs, or in a shared one that goes and by their own hand (the server says whose). */
  const theirs = (r: Row) => spaces.get(String(r.space_id)) || (going.has(String(r.space_id)) && r.created_by === me);
  const rowsOf = (f: string, space: string) => [...pulled.folders.filter((r) => r.id === f), ...CHILDREN.flatMap((t) => pulled[t].filter((r) => r.folder_id === f))].filter((r) => r.space_id === space);

  const out: Parting[] = [];
  for (const [f, rows] of copiesOf) {
    const where = rows.map((r) => String(r.space_id)).sort();
    const shared = where.filter((s) => !spaces.get(s) && !going.has(s));
    // (One that's an idea of its own already goes, also if hers isn't there any more: else it would be back beside that.)
    const rest = where.filter((s) => !spaces.get(s) || !madeOfThis(pulled, staysIn, f, s, me));
    const staying = shared.length ? shared : rest.some((s) => !going.has(s)) ? rest.filter((s) => !going.has(s)) : rest.slice(0, coming.has(f) ? 0 : 1);
    const old = where.filter((s) => !staying.includes(s));
    if (!old.length) continue;
    const since = rows.find((r) => r.space_id === staying[0])?.live_since ?? null;
    const enough = new Set(staying.map((s) => says(copyIn(pulled, f, s), me)));
    const sends = coming.has(f) && view ? saysNow(view, f, me) : null;
    if (sends !== null) enough.add(sends);
    // Two that are only theirs come from one: what's all in the one that stays needs no idea of its own.
    const kept = shared.length ? [] : staying.map((s) => copyIn(pulled, f, s));
    const inIt = (c: Copy) => kept.some((k) => String(said('folders', k.folder)) === String(said('folders', c.folder))
      && c.children.every((x) => k.children.some((y) => y.table === x.table && y.row.id === x.row.id && String(said(x.table, y.row)) === String(said(x.table, x.row)))));
    const versions = new Map<string, string[]>(); // each one, once, and the Spaces it's in
    const same: string[] = [];
    for (const s of old) {
      const words = says(copyIn(pulled, f, s), me);
      if (enough.has(words) || inIt(copyIn(pulled, f, s))) same.push(s);
      else versions.set(words, [...(versions.get(words) ?? []), s]);
    }
    const left = [...versions.values()].flat();
    // An idea that's still shared stays only there: another Space of theirs it was put in has this version from now on.
    const also = !on || !left.length || !shared.length ? [] : (pulled.placements ?? [])
      .filter((p) => !dead(p) && p.folder_id === f && spaces.get(String(p.space_id)) && !old.includes(String(p.space_id))).map((p) => String(p.space_id)).sort();
    const make: BatchOp[] = [];
    for (const from of versions.values()) {
      // (One in a Space of theirs that says the same is it, whatever its id: hers may have moved since, or the old copy
      // been sent again.)
      if (madeOfThis(pulled, staysIn, f, from[0], me)) continue;
      // The first id that's free, or that already is this version: made, and nothing has changed in the old copy since.
      // (Only one that's theirs: whatever else has that id isn't it.)
      let id = madeFrom(f, from[0], since);
      let has: Row | undefined;
      for (let n = 1; ; n++) {
        const taken = pulled.folders.filter((r) => r.id === id(f));
        has = taken.find((r) => !dead(r) && theirs(r));
        const made = taken.filter(theirs).map((r) => String(r.live_since ?? '')).sort()[0];
        if (!taken.length || (has && !rowsOf(f, from[0]).some((r) => String(r.updated_at ?? '') > made))) break;
        id = madeFrom(f, from[0], since, n);
      }
      const { folder, children } = another(copyIn(pulled, f, from[0]), me, id);
      // (It lives where that did: another phone may be taking it out of one of the others.)
      const into = [...from, ...(left[0] === from[0] ? also : [])].filter((s) => s !== unsorted && !lost.has(s));
      const space_id = String(has?.space_id ?? into[0] ?? unsorted ?? from[0]);
      if (!has) make.push({ op: 'upsert', table: 'folders', rows: [{ ...serverRow('folders', folder), space_id, deleted_at: null }] });
      for (const table of ['schedules', 'blocks', 'occurrences'] as const) {
        const lacks = children.filter((c) => c.table === table && !pulled[table].some((r) => r.id === c.row.id && theirs(r)));
        if (lacks.length) make.push({ op: 'upsert', table, rows: lacks.map(({ row }) => ({ ...serverRow(table, row), space_id, deleted_at: null })) });
      }
      if (on && !has && into.length) make.push({ op: 'place', rows: into.map((s) => ({ space_id: s, folder_id: String(folder.id) })) });
    }
    const then: BatchOp[] = [];
    if (on && left.length) then.push({ op: 'unplace', space_ids: [...left, ...also], folder_ids: [f] });
    for (const s of old) then.push({ op: 'tombstone', table: 'folders', space_id: s, ids: [f] });
    // The same words: it's one idea, and still in that Space. (Said again, for the phones that hear that copy is gone.)
    const stays = on ? same.filter((s) => s !== unsorted && !lost.has(s)) : [];
    if (stays.length) then.push({ op: 'place', rows: stays.map((s) => ({ space_id: s, folder_id: f })) });
    for (const s of old) for (const table of CHILDREN) {
      const ids = pulled[table].filter((r) => r.folder_id === f && r.space_id === s && !dead(r)).map((r) => String(r.id));
      if (ids.length) then.push({ op: 'tombstone', table, space_id: s, ids });
    }
    out.push({ make, then });
  }
  return out;
}

// ── On this phone ───────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * What was pulled, where an idea is halfway to being two: the new one made of theirs is there, and the old copy only waits
 * to be deleted (`apart` was cut off), whether hers is still there or not. A phone that showed both of those would show two
 * alike, and what they wrote in the one could go with the other. So one that says the same as the new one is taken for
 * deleted already; and in a pull that doesn't have it, the new one waits till the next. (The caller sees to it that all is
 * read then.)
 */
export function halfway(input: { pull: Pulled; full: boolean; queue: readonly Push[]; view: View; state: SyncState; whole: boolean; homes: Homes; had: ReadonlySet<string>; me: string }): Pulled {
  const { pull, full, queue, view, state, whole, homes, had, me } = input;
  const { spaces } = syncedIn(pull, state, whole);
  const live = pull.folders.filter((r) => !dead(r) && spaces.has(String(r.space_id)));
  const made = live.filter((r) => isMade(String(r.id)) && spaces.get(String(r.space_id)));
  if (!made.length) return pull;
  const gone = new Map<string, unknown>(); // the old copy → since when the new one is there: it went no earlier
  for (const r of live) {
    const [f, space] = [String(r.id), String(r.space_id)];
    const its = spaces.get(space) ? made.filter((n) => madeOfIt(n, f)) : [];
    const words = its.length && says(copyIn(pull, f, space), me);
    const n = its.find((x) => says(copyIn(pull, String(x.id), String(x.space_id)), me) === words);
    if (n) gone.set(key(f, space), n.live_since ?? n.updated_at);
  }
  const waits = new Set<string>();
  if (!full) {
    const early = made.filter((n) => !had.has(String(n.id)) && !view.get('folders', String(n.id)));
    // (Where the server has the idea: a move from here may still be to go.)
    const at = new Map(early.length ? homes : []);
    for (const p of [...queue].reverse()) if (at.has(p.id) && p.table === 'folders') at.set(p.id, p.spaceId);
    for (const [f, s] of at) {
      if (!spaces.get(state.spaces[s]?.server ?? '') || !view.get('folders', f) || pull.folders.some((r) => r.id === f && spaces.get(String(r.space_id)))) continue;
      for (const n of early) if (madeOfIt(n, f)) waits.add(String(n.id));
    }
  }
  if (!gone.size && !waits.size) return pull;
  const without = (rows: Row[], idea: string) => rows.filter((r) => !waits.has(String(r[idea]))).map((r) => {
    const at = dead(r) ? undefined : gone.get(key(String(r[idea]), r.space_id));
    return at === undefined ? r : { ...r, deleted_at: at } as Row;
  });
  return {
    ...pull, folders: without(pull.folders, 'id'), blocks: without(pull.blocks, 'folder_id'), schedules: without(pull.schedules, 'folder_id'),
    occurrences: without(pull.occurrences, 'folder_id'), ...(pull.placements ? { placements: without(pull.placements, 'folder_id') } : {}),
  };
}

/**
 * The ideas that another phone of theirs has made (`apart`) of versions this one shows, and that this one hears of just
 * now: idea → the new one, and the Space (server id) it's in, or was in last. The ids say what it was made of; but anyone
 * who shares the idea can make one with such an id, so it has to have been in a Space of this person's own, where nobody
 * else can write. And it was made of this phone's version only if that has gone since from where it was.
 * (Moved, deleted or had back later, it's no news any more: this phone remembers which it has had, as no row says that.)
 */
function partedElsewhere({ folders, spaces, known, own, had, full }: {
  folders: readonly Row[];
  spaces: ReadonlyMap<string, boolean>;
  /** Idea → where the copy this phone shows was. */
  known: ReadonlyMap<string, string>;
  own: ReadonlySet<string>;
  /** This phone has it, or has had it. */
  had: (idea: string) => boolean;
  full: boolean;
}): Map<string, { id: string; at: string }> {
  const news = new Map<string, Row[]>();
  for (const r of folders) if (spaces.get(String(r.space_id)) && !had(String(r.id))) news.set(String(r.id), [...(news.get(String(r.id)) ?? []), r]);
  const madeOne = new Map<string, { id: string; at: string; made: string }[]>();
  for (const [id, rows] of news) {
    const last = rows.find((r) => !dead(r)) ?? rows.reduce((a, b) => (String(a.deleted_at) > String(b.deleted_at) ? a : b));
    // (That can be long ago. But not if it's only that they've put it in a Space they share since.)
    if (full && dead(last) && !folders.some((r) => r.id === id && spaces.has(String(r.space_id)) && !dead(r))) continue;
    const made = rows.map((r) => String(r.live_since ?? '')).sort()[0];
    madeOne.set(id.slice(0, HALF), [...(madeOne.get(id.slice(0, HALF)) ?? []), { id, at: String(last.space_id), made }]);
  }
  const out = new Map<string, { id: string; at: string }>();
  if (madeOne.size) for (const [f, home] of known) {
    const its = own.has(home) ? madeOne.get(madeOf(f)) : undefined;
    if (!its?.length) continue;
    its.sort((a, b) => (a.made < b.made ? -1 : 1));
    const rows = folders.filter((r) => r.id === f && spaces.has(String(r.space_id)));
    const was = rows.find((r) => r.space_id === home);
    const end = was && moves(was, rows);
    // The first one, if what's there now came after it; else the last one made before this phone's version went.
    const one = !was ? (spaces.has(home) && !full ? undefined : its[0])
      : its.find((x) => x.made < String(was.live_since ?? '')) ?? (dead(end!) ? its.filter((x) => x.made <= String(end!.deleted_at)).pop() : undefined);
    if (one) out.set(f, one);
  }
  return out;
}

type PhoneView = View & { foldersIn(spaceId: string): readonly string[] };

/** The phone with these changes made. */
export function changed(view: PhoneView, made: Iterable<Change>): PhoneView {
  const changes = new Map([...made].map((c) => [key(c.table, c.key), c]));
  if (!changes.size) return view;
  const links = [...changes.values()].filter((c) => c.table === 'folder_spaces').map((c) => ({ of: c.key.split('\u0000'), on: !!c.row }));
  const after = (had: readonly string[], mine: 0 | 1, x: string) => {
    const out = new Set(had);
    for (const { of, on } of links) if (of[mine] === x) on ? out.add(of[1 - mine]) : out.delete(of[1 - mine]);
    return [...out];
  };
  return {
    get: (table, id) => (changes.has(key(table, id)) ? changes.get(key(table, id))!.row : view.get(table, id)),
    spacesOf: (f) => after(view.spacesOf(f), 0, f),
    foldersIn: (s) => after(view.foldersIn(s), 1, s),
    childrenOf: (f) => [
      ...view.childrenOf(f).filter((c) => !changes.has(key(c.table, c.row.id))),
      ...[...changes.values()].flatMap((c) => (c.row?.folder_id === f && c.table !== 'folder_spaces' ? [{ table: c.table as Child['table'], row: c.row }] : [])),
    ],
  };
}

/** What a pull finds of the ideas this phone has, and what's to be done before it's taken (engine.ts `pull`). */
export interface Aside {
  /** Which copy of each idea in the pull this phone shows from now on (copies.ts). */
  shown: ReadonlyMap<string, Shown>;
  /** Some idea is live in a Space of this person's own and in a shared one as well, or somewhere else than it's going. */
  twice: boolean;
  /** The phone, and where its ideas live, once this person's own versions are ideas of their own. */
  view: PhoneView;
  homes: Homes;
  changes: Change[];
  /** What's still to be sent then, or can't be with sync off: a row waiting here keeps this phone's fields. */
  queue: Push[];
  /** Writes (by seq) that leave the queue… */
  drop: number[];
  /** …and those that take their place, each for the copy in this Space (server id). */
  follow: { push: Push; to: string }[];
  /** The new ideas the server doesn't have. */
  made: string[];
  /** Ideas whose id shows another copy from now on: what Undo remembers of the last one no longer fits. */
  swapped: Set<string>;
  /** Idea → the one that has this person's own version now. */
  became: Map<string, string>;
  /** Its lines, times and check-ins → what those are there. */
  lines: Map<string, string>;
  /** Every idea made of another (`isMade`) that this phone has had by now, deleted ones too: to be saved with this. */
  had: ReadonlySet<string>;
}

/**
 * Before a pull is taken: what this phone hasn't sent yet, where the copy it shows is gone.
 * - The idea moved: it follows, to that exact copy.
 * - It didn't, and another copy was there all along: the version on this phone, with all that, becomes a private idea in
 *   the Spaces of this person's own it was in, and the id takes the other copy as the server has it. (If another phone
 *   of theirs has parted the two already, that private idea is on the server, and what's unsent here goes to it.)
 * - So too for one that's only in their own Spaces here and not on the server (whole-Budge sync is off, or it hasn't
 *   gone up yet), when a shared one arrives with other words.
 */
export function setAside(input: {
  pull: Pulled;
  /** What the server sent, with the Spaces that this phone has deleted, and whose copy there is still to go. */
  sent?: Pulled;
  /** The pull is everything there is. */
  full: boolean;
  /** The writes still waiting to go, oldest first. */
  queue: readonly Pending[];
  view: PhoneView;
  state: SyncState;
  whole: boolean;
  /** Idea → the phone's Space it lives in. */
  homes: Homes;
  /** The ideas made of another that this phone has had: what the last pull's `Aside.had` was. */
  had: ReadonlySet<string>;
  me: string;
  /** There's a note half written on this idea. */
  drafted: (idea: string) => boolean;
  newId: () => string;
}): Aside {
  const { pull, sent = pull, full, queue, view, state, whole, homes, me, drafted, newId } = input;
  // (One that came with an import and is on its way up has a home here before the server has said it back.)
  const hadIt = (f: string) => input.had.has(f) || homes.has(f);
  const { on, spaces } = syncedIn(pull, state, whole);
  const off = !on || (!!state.spaces[UNSORTED] && !pull.spaces.some((s) => !!s.unsorted));
  const server = (space: string | undefined) => (space === undefined ? undefined : state.spaces[space]?.server);

  // Each idea's writes, and where the server has it as this phone last knew: before any move here that's not sent yet.
  // (Where one deleted here lived counts only while that delete is still to go: after it, the idea is new here.)
  const ideaOf = new Map<string, string>();
  for (const table of CHILDREN) for (const r of pull[table]) ideaOf.set(key(table, r.id), String(r.folder_id));
  for (const p of queue) if (p.row?.folder_id) ideaOf.set(key(p.table, p.id), String(p.row.folder_id)); // (a delete says only its id)
  const writes = new Map<string, Pending[]>();
  const from = new Map([...homes].filter(([f]) => view.get('folders', f)));
  const drop = new Set<number>();
  const unsent: [string, Push][] = [];
  for (const p of [...queue].reverse()) {
    if (p.table === 'spaces') continue;
    const f = p.table === 'folders' || p.table === 'placements' ? p.id : String(view.get(p.table, p.id)?.folder_id ?? ideaOf.get(key(p.table, p.id)));
    if (off && (!state.spaces[p.spaceId] || state.spaces[p.spaceId].personal)) {
      drop.add(p.seq); // for their own Spaces: never sent now
      unsent.push([f, p]);
      continue;
    }
    writes.set(f, [p, ...(writes.get(f) ?? [])]);
    if (p.table === 'folders' && p.kind !== 'patch') from.set(f, p.spaceId);
  }
  const own = new Set(Object.values(state.spaces).filter((s) => s.personal).map((s) => s.server));
  // Whether this person's own phones put a copy where it is, or have since: nobody else is in a Space of theirs, or can say so.
  const placed = new Map((pull.placements ?? []).filter((p) => !dead(p)).map((p) => [key(String(p.folder_id), p.space_id), String(p.updated_at)]));
  const put = (r: Row) => !!spaces.get(String(r.space_id)) || (typeof r.live_since === 'string' && (placed.get(key(String(r.id), r.space_id)) ?? '') >= r.live_since);
  const part = (of: ReadonlyMap<string, string>) => partedElsewhere({ folders: pull.folders, spaces, known: of, own, full, had: hadIt });
  const follow: Aside['follow'] = [];
  // A move from here that got there though this phone never heard so: it's done, and that's where the idea is. (Or was, if
  // another phone has made an idea of it since.) A copy that's live where it left came after that, and is another.
  for (const r of pull.folders) {
    const f = String(r.id);
    if (!state.sent?.includes(key(f, r.space_id)) || String(r.live_since ?? '') <= (state.heard ?? '')) continue;
    const its = writes.get(f) ?? [];
    const went = its.filter((p) => p.table === 'folders' && p.kind === 'whole' && server(p.spaceId) === r.space_id).at(-1);
    if (!went || from.get(f) === went.spaceId || (dead(r) ? !part(new Map([[f, String(r.space_id)]])).has(f) : !put(r))) continue;
    const on = its.find((p) => p.table === 'folders' && p.kind !== 'patch' && p.seq > went.seq)?.seq ?? Infinity; // (his next move)
    const over = (p: Pending) => p.table !== 'placements' && p.spaceId !== went.spaceId && p.seq < on;
    for (const p of its) {
      if (!over(p)) continue;
      drop.add(p.seq);
      // (A line they deleted here goes from there, too: else what another phone still has of it would look new.)
      if (p.kind === 'tombstone' && view.get('folders', f) && !view.get(p.table as Synced, p.id)) follow.push({ push: { ...p, spaceId: went.spaceId } as Push, to: String(r.space_id) });
    }
    writes.set(f, its.filter((p) => !over(p)));
    from.set(f, went.spaceId);
  }
  const known = new Map([...from].flatMap(([f, s]) => (server(s) === undefined ? [] : [[f, server(s)!] as const])));
  // (Turned off and on again, sync knows no home of an idea in a Space of their own. One that's another by now was where its
  // old copy went from.)
  const old = new Map<string, string>();
  for (const r of pull.folders) if (spaces.get(String(r.space_id)) && !from.has(String(r.id)) && view.get('folders', String(r.id))) old.set(String(r.id), String(r.space_id));
  for (const r of pull.folders) if (!dead(r) && spaces.get(String(r.space_id))) old.delete(String(r.id));
  for (const s of old.values()) own.add(s);
  for (const f of part(old).keys()) known.set(f, old.get(f)!);
  const parted = part(known);
  // What was written with sync off never waited to be sent, and nothing says which is newer. So if such a one says something
  // else than the copy that went, and than the new idea, it stays one of its own, whole. (Had sync a home for it again before
  // that copy went, it may only be behind: then it's one if it has a row that no copy of their own ever had.)
  const differs = new Set<string>();
  for (const [f, { id }] of parted) {
    const its = (r: Row) => CHILDREN.flatMap((table) => pull[table].filter((c) => c.folder_id === r.id && c.space_id === r.space_id && (!dead(c) || (dead(r) && String(c.deleted_at) >= String(r.deleted_at)))).map((c) => ({ table, row: phoneRow(table, c) })));
    const same = pull.folders.some((r) => (r.id === f ? !!spaces.get(String(r.space_id)) : r.id === id && !dead(r)) && says({ folder: phoneRow('folders', r), children: its(r) }, me) === saysNow(view, f, me));
    const never = () => pull.folders.some((r) => r.id === f && r.space_id === known.get(f)) && view.childrenOf(f).some(({ table, row }) => !pull[table as Child['table']].some((r) => r.id === row.id && spaces.get(String(r.space_id))) && !writes.get(f)?.some((p) => p.id === row.id));
    if (!same && (old.has(f) || never())) differs.add(f);
  }
  const lived = new Map([...[...known].filter(([f]) => !parted.has(f)), ...[...parted.values()].map(({ id, at }) => [id, at] as const)]);
  const news = isNews(state);
  // What hasn't synced stays private: a shared copy that another phone of theirs made of an idea in a Space of their own is
  // another idea if this phone has anything of it that may not have got to the server: a note half written, or a write that
  // still waits to a row that isn't as it is here in the shared one (`to`, where its ids are `id`), or is still in there and
  // deleted here. (Also one that's back as it was: put over what that says by now, it would share what this said when it was
  // theirs alone. That it was opened, or moved with nothing else, says nothing.)
  const rowAt = (table: Synced, id: string, at: unknown) => pull[table].find((r) => r.id === id && r.space_id === at);
  const unsaid = (f: string, to: unknown, id: Rename = (x) => x) => drafted(f) || !!writes.get(f)?.some((p) => {
    if (p.table === 'placements' || (p.kind === 'patch' && Object.keys(p.row).every((c) => c === 'touched_at'))) return false;
    const table = p.table as Synced;
    const [row, there] = [view.get(table, p.id), rowAt(table, id(p.id), to)];
    const live = !!there && !dead(there);
    return row ? !live || !sameRow(table, renamed(row, id), phoneRow(table, there)) : live;
  });
  // So is it (`late`) if the shared one never had a row that's here, unless that's been deleted where it was: it got to the
  // server just as that phone moved the idea, which didn't know of it. (Deleted here, an idea has nothing to keep. That goes
  // for the shared one, too, but only if it's sure to be this one: the copy this phone had heard of went straight there.)
  const late = new Set<string>();
  const kept = (to: Row, was?: Row) => {
    const f = String(to.id);
    if (!view.get('folders', f)) return writes.has(f) && (!was || (state.heard === undefined ? !!was.live_since : String(was.live_since ?? '') > state.heard));
    const at = (c: { table: string; row: Row }, space: unknown) => rowAt(c.table as Synced, String(c.row.id), space);
    if (view.childrenOf(f).some((c) => !at(c, to.space_id) && !dead(at(c, known.get(f)) ?? { deleted_at: null }))) late.add(f);
    return late.has(f) || unsaid(f, to.space_id);
  };
  // (Turned off, sync takes their own Spaces' copies with it: an idea in one of them hasn't moved.)
  const { shown, twice } = copies({ folders: pull.folders, spaces, homes: lived, wasOwn: (s) => own.has(s), full, news, put: off ? undefined : put, kept });

  const changes = new Map<string, Change>();
  const set = (table: Change['table'], id: string, row: Row | null) => changes.set(key(table, id), { table, key: id, row });
  const setLink = (f: string, s: string, on: boolean) => set('folder_spaces', `${f}\u0000${s}`, on ? { folder_id: f, space_id: s } : null);
  /** An idea as this phone has it. */
  const here = (f: string): Copy | null => {
    const folder = view.get('folders', f);
    return folder && { folder, children: view.childrenOf(f) as Child[] };
  };
  const made: string[] = [];
  const swapped = new Set<string>();
  const became = new Map<string, string>();
  const homesNow = new Map(homes);
  const lines: Aside['lines'] = new Map();
  const inPull = (f: string) => pull.folders.some((r) => r.id === f);
  /**
   * Where an idea of this person's own is by now: only one that was theirs alone, or anyone could have made it. (With
   * sync off, they have no such Space there: one they made themselves, as the server says.) One they're moving here, with
   * that still to go, is where it's going.
   */
  const nowAt = (f: string): string | undefined => {
    const [home, now] = [lived.get(f), shown.get(f)];
    if (view.get('folders', f) && homes.get(f) !== from.get(f) && own.has(home ?? '')) return server(homes.get(f));
    if (now && now.how !== 'other' && (spaces.get(now.at) || (off && pull.folders.some((r) => r.id === f && r.space_id === now.at && !dead(r) && r.created_by === me)))) return now.at;
    if (home === undefined || !(own.has(home) || spaces.get(home))) return undefined;
    return now ? (now.how === 'moved' ? now.at : undefined) : view.get('folders', f) && !inPull(f) && spaces.get(home) ? home : undefined;
  };
  for (const [f, { id }] of parted) if (shown.has(f) || nowAt(id)) shown.set(f, { at: shown.get(f)?.at ?? '', how: 'other' });
  for (const [f, { at: to, how, last }] of shown) {
    const next = homes.get(f);
    // (Put somewhere and taken away again here, with none of that sent: a copy that's there is someone else's, and stays.
    // With sync off nothing says whose it is. And so does one in a Space of his own that another phone of his has put there
    // since, if this is on its way between Spaces that aren't: that phone didn't know of this one, and has his own version.)
    const copyAt = (s: string | undefined) => pull.folders.find((r) => r.id === f && r.space_id === s && !dead(r));
    const inOut = (s: string) => (writes.get(f) ?? []).filter((p) => p.table === 'folders' && p.kind !== 'patch' && p.spaceId === s);
    const between = known.has(f) && !own.has(known.get(f)!) && !own.has(server(next) ?? '');
    const passed = new Set(off ? [] : (writes.get(f) ?? []).map((p) => p.spaceId).filter((s) => {
      const there = copyAt(server(s));
      const his = !!there && between && !!spaces.get(String(there.space_id)) && news(there);
      return there && (!put(there) || his) && server(s) !== known.get(f) && inOut(s)[0]?.kind === 'whole' && inOut(s).at(-1)!.kind === 'tombstone';
    }));
    for (const p of writes.get(f) ?? []) if (passed.has(p.spaceId)) drop.add(p.seq);
    const all = (writes.get(f) ?? []).filter((p) => !drop.has(p.seq));
    const mine = all.filter((p) => p.table !== 'placements');
    const moving = next !== from.get(f) && !!view.get('folders', f);
    // (A Space of their own that another phone has deleted is no place to be on its way to. With another copy under this id by
    // now, what's here is set aside as ever: once sync is off, nothing would say any more that it's not that copy.)
    const nowhere = how === 'other' && own.has(server(next) ?? '') && !spaces.has(server(next)!);
    if (moving && !parted.has(f) && !nowhere) {
      // On its way elsewhere, or out of every Space that syncs, by a move here that's still to go: that stands, whatever
      // became of the copy it left. (Till then it's that one, unless this pull has only the one that's where it's going.
      // If the Space it left isn't here any more, no copy is that one: what one of their own says stays out of this.)
      const at = server(next) ?? '';
      const live = (s: string) => pull.folders.some((r) => r.id === f && r.space_id === s && !dead(r));
      if (how !== 'same' || !at || !known.has(f) || (live(at) && !live(to))) shown.set(f, { at, how: 'same' });
      // (Out of them all, it takes along what was added there just before, that this phone hadn't heard of. Nothing else: what
      // he does with it from now on isn't waiting to be sent, so nothing would say that it's newer than theirs.)
      if (!at && to === known.get(f)) for (const table of CHILDREN) for (const r of pull[table]) {
        if (r.folder_id === f && r.space_id === to && !dead(r) && !view.get(table, String(r.id)) && !mine.some((p) => p.table === table && p.id === r.id)) set(table, String(r.id), phoneRow(table, r));
      }
      // (Another phone has taken it to the same place, with a line that's deleted here: that's deleted there, too.)
      for (const p of mine) {
        if (p.kind === 'tombstone' && p.table !== 'folders' && !view.get(p.table as Child['table'], p.id) && pull[p.table as Child['table']].some((r) => r.id === p.id && r.space_id === at && !dead(r))) follow.push({ push: p, to: at });
      }
      // Another copy that's there: read again before this is sent, or a delete here meanwhile wouldn't know of it.
      if (pull.folders.some((r) => r.id === f && !dead(r) && spaces.has(String(r.space_id)) && r.space_id !== known.get(f) && r.space_id !== at)) twice.add(f);
      continue;
    }
    const was = known.get(f);
    if (how === 'moved') {
      for (const p of all) {
        if (p.table === 'placements' && server(p.spaceId) !== was) continue;
        drop.add(p.seq);
        // (It isn't in the Space it left any more, so what was said about that goes. Deleted here, it's in none.)
        if (p.table !== 'placements' || (!view.get('folders', f) && to !== server(UNSORTED))) follow.push({ push: p, to });
      }
      // A line from here that got there just as another phone was moving it, which didn't know of it: still live where the
      // idea was, and never heard of where it is. It goes along, or making two of them would leave it behind. (Not to a
      // Space they share: they didn't write it there.)
      if (spaces.get(to)) {
        for (const { table, row } of view.childrenOf(f)) {
          const rows = pull[table].filter((r) => r.id === row.id);
          if (!rows.some((r) => r.space_id === was && !dead(r)) || rows.some((r) => r.space_id === to) || mine.some((p) => p.table === table && p.id === row.id)) continue;
          follow.push({ push: { kind: 'whole', table, id: String(row.id), spaceId: next!, row }, to });
        }
      }
      continue;
    }
    const shared = !spaces.get(to);
    // Not on the server, as far as this phone knows: only here, in Spaces of their own. (Or in none, put in one they share
    // by whole-Budge sync, which is off now: it lives in none, and that Space never had it from here.)
    const alone = shared && (was === undefined ? homes.has(f) || !view.spacesOf(f).some((s) => state.spaces[s] && !state.spaces[s].personal) : off && own.has(was));
    // Its Space was deleted on another phone of theirs. That says nothing of what was in it (alone, it would stay, in none).
    const emptied = was !== undefined && own.has(was) && !spaces.has(was);
    if (how === 'same' && !(alone && was === undefined)) continue;
    const version = here(f);
    const words = version && says(version, me);
    const other = parted.has(f) || (shared && drafted(f)) || (!!version && words !== says(copyIn(pull, f, to), me));
    swapped.add(f); // (the same words, too: an older one, or a line deleted since, may still be in an Undo step)
    // (But if they put it here where that copy is, in a Space of their own, and then deleted it, that goes, as they said.)
    for (const p of mine) if (version || parted.has(f) || !spaces.get(to) || server(p.spaceId) !== to) drop.add(p.seq);
    // What this phone showed was in a Space they share, and that copy's gone: what has its id now is their own, that says
    // something else. It was the other that they put in another they share, so this one is taken out of there, or turning
    // sync off and on would share it. (Nor is it in one of their own, once it's an idea of its own already: they can share that.)
    if (version && other && !shared && was !== undefined && !own.has(was)) {
      const two = [...pull.folders, ...[...lived].map(([id, space_id]) => ({ id, space_id }) as Row)].some((r) => madeOfIt(r, f) && !dead(r) && spaces.get(String(r.space_id)));
      for (const s of view.spacesOf(f)) if (server(s) !== undefined && server(s) !== to && server(s) !== was && (two || spaces.get(server(s)!) === false)) {
        setLink(f, s, false);
        follow.push({ push: { kind: 'tombstone', table: 'placements', id: f, spaceId: s, row: null }, to: server(s)! });
      }
    }
    if (!version || !other) continue;

    // This person's own version, under new ids: the ones it has already, if another phone (or this one) parted the two.
    // (One that's only here was in no Space the ids could be made from, and another phone may have a version of its own:
    // they're made from what it says, so two that say the same are one, and two that don't never meet.)
    const since = pull.folders.find((r) => r.id === f && r.space_id === to && !dead(r))?.live_since ?? null;
    const ids = parted.has(f) ? [parting(parted.get(f)!.id.slice(HALF))] : (last ?? [words!]).map((s) => madeFrom(f, s, since));
    // (Not with sync off and work here that can't be sent: all of that version stays here, or this would be lost.)
    // (Nor if this phone has had both, and that one is in a Space they share by now, or on its way there: then this is
    // the one they kept to themselves, and it stays so. Unless this was in that very Space.)
    // (One of their own that says the same is it: turned off and on again, sync has each phone make one of what it had.)
    const same = pull.folders.filter((r) => !dead(r) && madeOfIt(r, f)
      && pull.spaces.some((s) => s.id === r.space_id && (s.personal || s.unsorted)) && says(copyIn(pull, String(r.id), String(r.space_id)), me) === words)
      .map((r) => parting(String(r.id).slice(HALF))).find((x) => !here(x(f)));
    const there = differs.has(f) || unsent.some(([x]) => x === f) ? undefined : [...ids, ...(same ? [same] : [])].find((x) => {
      const at = nowAt(x(f));
      return at !== undefined && (!!spaces.get(at) || at === was || (!hadIt(x(f)) && !unsaid(f, at, x)));
    });
    // (A private Space the server knows nothing of keeps showing that version, too. And one they've put it in here, with
    // that still to send, gets that version, not the other.)
    if (!(alone || emptied || mine.length || there || differs.has(f) || late.has(f) || (shared && drafted(f)))) continue;
    const id = there ?? same ?? (mine.length || inPull(ids[0](f)) || here(ids[0](f)) ? anew(newId) : ids[0]);
    const copy = another(version, me, id);
    const n = String(copy.folder.id);
    became.set(f, n);
    homesNow.delete(f);
    // If they're moving that version here, with that still to send, it's the new idea that goes there, and only that.
    // (Not to a Space that's been deleted on another phone: then it stays where it is.)
    const goes = there && moving && (server(next) === undefined || spaces.has(server(next)!)) ? next : undefined;
    // (Beside another of their own, both are in a Space they've put it in here: that still goes for the one that stays.)
    for (const p of all) if (shared || moving || p.table !== 'placements' || server(p.spaceId) === was) drop.add(p.seq);
    for (const { table, row } of version.children) {
      set(table, String(row.id), null);
      lines.set(String(row.id), id(String(row.id)));
    }
    for (const s of view.spacesOf(f)) {
      // Their own: a private one, one of theirs on the server, or one they were sharing that's gone from there.
      if (s !== goes && state.spaces[s] && (!state.spaces[s].owner || spaces.get(state.spaces[s].server) === false)) {
        // (One they share, which they've put this version in too, with that still to send: the other was never in it.)
        if (server(s) !== to && all.some((p) => p.table === 'placements' && p.spaceId === s && p.kind === 'whole' && !isRestamp(p))) setLink(f, s, false);
        continue;
      }
      if (!there || !state.spaces[s]) setLink(n, s, true);
      if (shared || moving) setLink(f, s, false);
    }
    if (!to) set('folders', f, null);
    if (!there) {
      made.push(n);
      set('folders', n, copy.folder);
      for (const { table, row } of copy.children) set(table, String(row.id), row);
      continue;
    }
    // It's there as the server has it; what's unsent here is an edit to it.
    const inSpace = Object.keys(state.spaces).find((s) => server(s) === nowAt(n));
    if (goes) homesNow.set(n, goes);
    else if (inSpace && inSpace !== UNSORTED) setLink(n, inSpace, true);
    // (Moved away and back, all of it waits, changed or not. What's just as it was in the copy that went is no edit, and
    // never goes over what's been written in the new idea since. But one that had been deleted there before that, and is back
    // here, is. So is one that's live there though that copy is deleted: it got there after, so no new idea was made of it.)
    const wentAt = rowAt('folders', f, was)?.deleted_at;
    const asItWas = (p: Pending) => {
      const [row, old] = p.table === 'placements' || goes ? [] : [view.get(p.table as Synced, p.id), rowAt(p.table as Synced, p.id, was)];
      return !!row && !!old && sameRow(p.table as Synced, row, phoneRow(p.table as Synced, old)) && (dead(old) ? String(old.deleted_at) >= String(wentAt) : !wentAt);
    };
    const edits = waitingFrom(mine.filter((p) => !asItWas(p)).map((p) => ({ ...p, id: id(p.id) })));
    for (const { table, row } of [{ table: 'folders' as const, row: copy.folder }, ...copy.children]) {
      const fields = edits.get(key(table, row.id));
      const had = view.get(table, String(row.id));
      const has = table === 'folders' || had?.folder_id === n ? had : null;
      if (fields && fields !== 'all' && has) set(table, String(row.id), { ...has, ...pick(row, [...fields]) });
      else if (fields) set(table, String(row.id), row);
    }
    // (With an edit to something in it goes that the idea itself was touched, and only that: if another phone deletes it
    // just before, that's how this one learns it has to send all of it, or the edit would be lost with it.)
    const edited = mine.some((p) => p.table !== 'folders' && !asItWas(p));
    for (const p of all) {
      if (asItWas(p)) {
        if (edited && p.table === 'folders' && p.kind !== 'tombstone') follow.push({ push: { kind: 'patch', table: 'folders', id: n, spaceId: p.spaceId, row: { touched_at: copy.folder.touched_at } }, to: nowAt(n)! });
        continue;
      }
      const left = server(p.spaceId) === was;
      if (p.table === 'placements') {
        if ((left && !goes) || !server(p.spaceId)) continue;
        // (It can be in a Space that's news too, which will have the server's id here. It leaves that one all the same.)
        const space = left ? inSpace ?? nowAt(n) : p.spaceId;
        if (!space || space === UNSORTED || (left && space === goes)) continue;
        setLink(n, space, p.kind !== 'tombstone');
        follow.push({ push: { ...p, id: n, spaceId: space, row: p.row && { ...p.row, folder_id: n } } as Push, to: server(space) ?? space });
        continue;
      }
      const to = goes && !left ? server(p.spaceId) : nowAt(n);
      if (!to || (p.kind === 'tombstone' && goes && to === server(goes) && (p.table === 'folders' || copy.children.some((c) => c.row.id === id(p.id))))) continue; // (it's there already)
      if (p.kind === 'tombstone' && !copy.children.some((c) => c.row.id === id(p.id)) && p.table !== 'folders') set(p.table as Child['table'], id(p.id), null);
      follow.push({ push: { ...p, id: id(p.id), row: p.row && renamed(p.row, id) } as Push, to });
    }
  }
  // (A new idea that's on its way elsewhere here, with that still to go, hasn't moved to where another phone has put it.)
  for (const n of became.values()) if (homesNow.has(n) && shown.has(n)) shown.set(n, { ...shown.get(n)!, how: 'same' });
  // What another phone added to it in another place of theirs goes along to where an idea is, or is going: that place goes
  // by what this phone has still to send (it took the idea on from there, or deleted the Space), or, between two of their
  // own, is just where that phone put it. (Else nobody would have that; or only that phone.) Not what's been deleted since
  // where the idea is, nor what they've just deleted here. (Nor if the idea is going to a Space they share: they put it there
  // on a phone that never showed that, so it stays private, in an idea of its own on the phone that has it.)
  const elsewhere = new Map<string, Set<string>>();
  for (const r of sent.folders) {
    const [f, at] = [String(r.id), String(r.space_id)];
    const next = homes.get(f);
    const to = next === from.get(f) ? shown.get(f)?.at : server(next);
    if (dead(r) || !(spaces.get(at) || own.has(at)) || to === undefined || to === at || became.has(f) || !view.get('folders', f)) continue;
    const took = writes.get(f)?.filter((p) => p.table === 'folders' && p.kind !== 'patch' && server(p.spaceId) === at).at(-1)?.kind === 'tombstone';
    if (spaces.get(to) && (took || news(r))) elsewhere.set(f, (elsewhere.get(f) ?? new Set([to])).add(at));
  }
  if (elsewhere.size) for (const table of CHILDREN) for (const r of sent[table]) {
    const [f, id] = [String(r.folder_id), String(r.id)];
    const [to, ...there] = elsewhere.get(f) ?? [];
    if (!there.includes(String(r.space_id)) || dead(r) || view.get(table, id) || queue.some((p) => p.table === table && p.id === id) || pull[table].some((x) => x.id === id && x.space_id === to && (!dead(x) || String(x.deleted_at) > String(r.updated_at)))) continue;
    set(table, id, phoneRow(table, r));
    follow.push({ push: { kind: 'whole', table, id, spaceId: homes.get(f)!, row: phoneRow(table, r) }, to });
  }
  // Of an idea in a Space, only the last word follows (put in it and taken out again, say): one write's are queued with
  // what's taken out first (outgoing.ts `inOrder`), so of two, "in" would always win.
  const lastWords = new Map<unknown, Aside['follow'][number]>();
  for (const x of follow) {
    const link = x.push.table === 'placements' ? key(x.push.id, x.to) : x;
    if (!isRestamp(x.push) || !lastWords.has(link)) lastWords.set(link, x);
  }
  const followed = [...lastWords.values()];
  // (What can't be sent any more stays here, whatever this pull still has of theirs; but not over another copy.)
  const stays = unsent.flatMap(([f, p]) => (swapped.has(f) ? [] : [p]));
  return {
    shown, twice: twice.size > 0, view: changed(view, changes.values()), changes: [...changes.values()],
    homes: homesNow, had: new Set([...input.had, ...pull.folders.filter((r) => spaces.has(String(r.space_id))).map((r) => String(r.id)), ...became.values()].filter(isMade)),
    queue: [...queue.filter((p) => !drop.has(p.seq)), ...stays, ...followed.map((x) => x.push)], drop: [...drop], follow: followed, made, swapped, became, lines,
  };
}
