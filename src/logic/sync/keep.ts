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
import { copies, dead, type Shown } from './copies';
import { CHILDREN, PHONE_COLUMNS, phoneRow, pick, syncedIn, waitingFrom, type Change, type Pulled, type SyncState } from './incoming';
import { serverRow, UNSORTED, type Homes, type Push, type View } from './outgoing';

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
 * Ones made from the old id, the Space (server id) the copy was in, and since when the copy that stays has been live: so
 * every phone that parts the same two copies gives the new idea the same ids. `n` if those are taken.
 */
const madeFrom = (space: string, since: unknown, n = 0): Rename => renaming((id) => hashed([id, space, since, n].join('\u0000')));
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
}): Parting[] {
  const { pulled, state, whole, me, going = new Set(), lost = new Set(), queue = [] } = input;
  const { on, spaces } = syncedIn(pulled, state, whole);
  const unsorted = on ? pulled.spaces.find((s) => !!s.unsorted)?.id : undefined;
  const leaving = new Set(queue.filter((p) => p.table === 'folders' && p.kind === 'tombstone' && state.spaces[p.spaceId]?.personal).map((p) => key(state.spaces[p.spaceId].server, p.id)));
  const others = new Set(Object.values(state.spaces).filter((s) => !s.personal && !going.has(s.server)).map((s) => s.server));
  const coming = new Set(queue.filter((p) => p.table === 'folders' && p.kind === 'whole' && others.has(state.spaces[p.spaceId]?.server)).map((p) => p.id));
  const copiesOf = new Map<string, Row[]>();
  for (const r of pulled.folders) if (!dead(r) && spaces.has(String(r.space_id)) && !leaving.has(key(String(r.space_id), r.id))) copiesOf.set(String(r.id), [...(copiesOf.get(String(r.id)) ?? []), r]);
  const rowsOf = (f: string, space: string) => [...pulled.folders.filter((r) => r.id === f), ...CHILDREN.flatMap((t) => pulled[t].filter((r) => r.folder_id === f))].filter((r) => r.space_id === space);

  const out: Parting[] = [];
  for (const [f, rows] of copiesOf) {
    const where = rows.map((r) => String(r.space_id)).sort();
    const shared = where.filter((s) => !spaces.get(s) && !going.has(s));
    const staying = shared.length ? shared : where.some((s) => !going.has(s)) ? where.filter((s) => !going.has(s)) : where.slice(0, coming.has(f) ? 0 : 1);
    const old = where.filter((s) => !staying.includes(s));
    if (!old.length) continue;
    const since = rows.find((r) => r.space_id === staying[0])?.live_since ?? null;
    const enough = new Set(staying.map((s) => says(copyIn(pulled, f, s), me)));
    const versions = new Map<string, string[]>(); // each one, once, and the Spaces it's in
    const same: string[] = [];
    for (const s of old) {
      const words = says(copyIn(pulled, f, s), me);
      if (enough.has(words)) same.push(s);
      else versions.set(words, [...(versions.get(words) ?? []), s]);
    }
    const left = [...versions.values()].flat();
    // An idea that's still shared stays only there: another Space of theirs it was put in has this version from now on.
    const also = !on || !left.length || !shared.length ? [] : (pulled.placements ?? [])
      .filter((p) => !dead(p) && p.folder_id === f && spaces.get(String(p.space_id)) && !old.includes(String(p.space_id))).map((p) => String(p.space_id)).sort();
    const make: BatchOp[] = [];
    for (const from of versions.values()) {
      // The first id that's free, or that already is this version: made, and nothing has changed in the old copy since.
      let id = madeFrom(from[0], since);
      let has: Row[] = [];
      for (let n = 1; ; n++) {
        has = pulled.folders.filter((r) => r.id === id(f));
        const made = has.map((r) => String(r.live_since ?? '')).sort()[0];
        if (!has.length || (has.some((r) => !dead(r)) && !rowsOf(f, from[0]).some((r) => String(r.updated_at ?? '') > made))) break;
        id = madeFrom(from[0], since, n);
      }
      const { folder, children } = another(copyIn(pulled, f, from[0]), me, id);
      // (It lives where that did: another phone may be taking it out of one of the others.)
      const into = [...from, ...(left[0] === from[0] ? also : [])].filter((s) => s !== unsorted && !lost.has(s));
      const space_id = String(has.find((r) => !dead(r))?.space_id ?? into[0] ?? unsorted ?? from[0]);
      if (!has.length) make.push({ op: 'upsert', table: 'folders', rows: [{ ...serverRow('folders', folder), space_id, deleted_at: null }] });
      for (const table of ['schedules', 'blocks', 'occurrences'] as const) {
        const lacks = children.filter((c) => c.table === table && !pulled[table].some((r) => r.id === c.row.id));
        if (lacks.length) make.push({ op: 'upsert', table, rows: lacks.map(({ row }) => ({ ...serverRow(table, row), space_id, deleted_at: null })) });
      }
      if (on && !has.length && into.length) make.push({ op: 'place', rows: into.map((s) => ({ space_id: s, folder_id: String(folder.id) })) });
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
  /** What's still to be sent then: a row waiting here keeps this phone's fields. */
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
  /** The pull is everything there is. */
  full: boolean;
  /** The writes still waiting to go, oldest first. */
  queue: readonly Pending[];
  view: PhoneView;
  state: SyncState;
  whole: boolean;
  /** Idea → the phone's Space it lives in. */
  homes: Homes;
  me: string;
  /** There's a note half written on this idea. */
  drafted: (idea: string) => boolean;
  newId: () => string;
}): Aside {
  const { pull, full, queue, view, state, whole, homes, me, drafted, newId } = input;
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
  for (const p of [...queue].reverse()) {
    if (p.table === 'spaces') continue;
    if (off && (!state.spaces[p.spaceId] || state.spaces[p.spaceId].personal)) {
      drop.add(p.seq); // for their own Spaces: never sent now
      continue;
    }
    const f = p.table === 'folders' || p.table === 'placements' ? p.id : String(view.get(p.table, p.id)?.folder_id ?? ideaOf.get(key(p.table, p.id)));
    writes.set(f, [p, ...(writes.get(f) ?? [])]);
    if (p.table === 'folders' && p.kind !== 'patch') from.set(f, p.spaceId);
  }
  const known = new Map([...from].flatMap(([f, s]) => (server(s) === undefined ? [] : [[f, server(s)!] as const])));
  const own = new Set(Object.values(state.spaces).filter((s) => s.personal).map((s) => s.server));
  const { shown, twice } = copies({ folders: pull.folders, spaces, homes: known, wasOwn: (s) => own.has(s), full });

  const changes = new Map<string, Change>();
  const set = (table: Change['table'], id: string, row: Row | null) => changes.set(key(table, id), { table, key: id, row });
  const setLink = (f: string, s: string, on: boolean) => set('folder_spaces', `${f}\u0000${s}`, on ? { folder_id: f, space_id: s } : null);
  /** An idea as this phone has it. */
  const here = (f: string): Copy | null => {
    const folder = view.get('folders', f);
    return folder && { folder, children: view.childrenOf(f) as Child[] };
  };
  const follow: Aside['follow'] = [];
  const made: string[] = [];
  const swapped = new Set<string>();
  const became = new Map<string, string>();
  for (const [f, { at: to, how, last }] of shown) {
    const all = writes.get(f) ?? [];
    const mine = all.filter((p) => p.table !== 'placements');
    const next = homes.get(f);
    if (next !== from.get(f) && view.get('folders', f)) {
      // On its way elsewhere, or out of every Space that syncs, by a move here that's still to go: that stands, whatever
      // became of the copy it left.
      const at = server(next) ?? '';
      if (how !== 'same' || !at) shown.set(f, { at, how: 'same' });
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
      continue;
    }
    const shared = !spaces.get(to);
    // Not on the server, as far as this phone knows: only here, in Spaces of their own.
    const alone = shared && (was === undefined ? !view.spacesOf(f).some((s) => state.spaces[s] && !state.spaces[s].personal) : off && own.has(was));
    if (how === 'same' && !(alone && was === undefined)) continue;
    const version = here(f);
    const words = version && says(version, me);
    const other = !!version && words !== says(copyIn(pull, f, to), me);
    if (how === 'other' || !version || other) swapped.add(f);
    for (const p of mine) if (swapped.has(f)) drop.add(p.seq);
    if (!version || !other) continue;

    // This person's own version, under new ids: the ones it has already, if another phone (or this one) parted the two.
    // (One that's only here was in no Space the ids could be made from, and another phone may have a version of its own:
    // they're made from what it says, so two that say the same are one, and two that don't never meet.)
    const since = pull.folders.find((r) => r.id === f && r.space_id === to && !dead(r))!.live_since ?? null;
    const ids = (last ?? [words!]).map((s) => madeFrom(s, since));
    const inPull = (n: string) => pull.folders.some((r) => r.id === n);
    const at = (n: string) => shown.get(n)?.at ?? (view.get('folders', n) && !inPull(n) ? known.get(n) : undefined);
    const parted = ids.find((x) => at(x(f)));
    // (A private Space the server knows nothing of keeps showing that version, too. And one they've put it in here, with
    // that still to send, gets that version, not the other.)
    const inPrivate = view.spacesOf(f).some((s) => !state.spaces[s]);
    if (!(alone || mine.length || (parted && (inPrivate || all.length)) || (shared && drafted(f)))) continue;
    const id = parted ?? (mine.length || inPull(ids[0](f)) || here(ids[0](f)) ? anew(newId) : ids[0]);
    const copy = another(version, me, id);
    const n = String(copy.folder.id);
    became.set(f, n);
    // (Beside another of their own, both are in a Space they've put it in here: that still goes for the one that stays.)
    for (const p of all) if (shared || p.table !== 'placements' || server(p.spaceId) === was) drop.add(p.seq);
    for (const { table, row } of version.children) set(table, String(row.id), null);
    for (const s of view.spacesOf(f)) {
      // Their own: a private one, one of theirs on the server, or one they were sharing that's gone from there.
      if (state.spaces[s] && (!state.spaces[s].owner || spaces.get(state.spaces[s].server) === false)) continue;
      if (!parted || !state.spaces[s]) setLink(n, s, true);
      if (shared) setLink(f, s, false);
    }
    if (!parted) {
      made.push(n);
      set('folders', n, copy.folder);
      for (const { table, row } of copy.children) set(table, String(row.id), row);
      continue;
    }
    // It's there as the server has it; what's unsent here is an edit to it.
    const inSpace = Object.keys(state.spaces).find((s) => server(s) === at(n));
    if (inSpace && inSpace !== UNSORTED) setLink(n, inSpace, true);
    const unsent = waitingFrom(mine.map((p) => ({ ...p, id: id(p.id) })));
    for (const { table, row } of [{ table: 'folders' as const, row: copy.folder }, ...copy.children]) {
      const fields = unsent.get(key(table, row.id));
      const has = view.get(table, String(row.id));
      if (fields && fields !== 'all' && has) set(table, String(row.id), { ...has, ...pick(row, [...fields]) });
      else if (fields) set(table, String(row.id), row);
    }
    for (const p of all) {
      if (p.table === 'placements') {
        if (server(p.spaceId) === was || !server(p.spaceId)) continue;
        setLink(n, p.spaceId, p.kind !== 'tombstone');
        follow.push({ push: { ...p, id: n, row: p.row && { ...p.row, folder_id: n } } as Push, to: server(p.spaceId)! });
        continue;
      }
      if (p.kind === 'tombstone' && !copy.children.some((c) => c.row.id === id(p.id)) && p.table !== 'folders') set(p.table as Child['table'], id(p.id), null);
      follow.push({ push: { ...p, id: id(p.id), row: p.row && renamed(p.row, id) } as Push, to: at(n)! });
    }
  }
  return {
    shown, twice: twice.size > 0, view: changed(view, changes.values()), changes: [...changes.values()],
    homes: new Map([...homes].filter(([f]) => !became.has(f))),
    queue: [...queue.filter((p) => !drop.has(p.seq)), ...follow.map((x) => x.push)], drop: [...drop], follow, made, swapped, became,
  };
}
