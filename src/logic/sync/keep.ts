/**
 * Budge 2 — what this phone keeps when a Space of this person's goes from the server but stays here: every one of their
 * own when they turn whole-Budge sync off, or one they stop sharing with it off.
 *
 * An idea can be live there and in another Space they share, each copy with words of its own, and the phone shows only
 * one. Taking the Space off the server would then lose the words of its copy, or let this phone send them over the
 * other. So before anything is deleted there, that copy becomes an idea of its own here, with new ids, in the Space it
 * was in; and the idea itself stays only where it's still shared, with that copy's words. It doesn't matter which of
 * the two the phone was showing. Two that say the same need no second idea. (One live in two Spaces that both go is
 * kept the same way: the idea has the words this phone shows, and the other version becomes its own.)
 *
 * It's sent like any change (the new idea whole, the copy it's made from deleted), so if the Space doesn't go after all,
 * the server and this person's other phones have the same two ideas; and trying again finds nothing left to keep.
 *
 * Pure: given everything on the server, the queue and the phone's rows, it returns the row changes, and the writes.
 */
import type { Row } from '../../data/rows';
import { CHILDREN, PHONE_COLUMNS, phoneRow, type Change, type Pulled, type SyncState } from './incoming';
import { homeSpace, homesAfter, serverRow, UNSORTED, type Homes, type Push, type SharedMap, type View } from './outgoing';

type Synced = keyof typeof PHONE_COLUMNS;
type Child = { table: (typeof CHILDREN)[number]; row: Row };
/** One copy of an idea, in the phone's own rows. */
interface Copy { folder: Row; children: Child[] }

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

/** The same idea as one of its own, this person's alone: new ids throughout, each still pointing at its own. */
function another({ folder, children }: Copy, me: string, newId: () => string): Copy {
  const f = newId();
  const ids = new Map(children.map(({ table, row }) => [`${table}\u0001${row.id}`, newId()]));
  const to = (table: string, id: unknown) => ids.get(`${table}\u0001${id}`) ?? null;
  // A check-in made from a time is found by that time's id and the day (services/schedules.ts occurrenceId).
  for (const { table, row } of children) {
    const time = to('schedules', row.schedule_id);
    if (table === 'occurrences' && time && row.id === `${row.schedule_id}@${row.date}`) ids.set(`${table}\u0001${row.id}`, `${time}@${row.date}`);
  }
  return {
    folder: { ...folder, id: f, pinned: 0, pin_order: null },
    children: children.map(({ table, row }) => ({
      table,
      row: {
        ...row,
        id: to(table, row.id),
        folder_id: f,
        ...('block_id' in row ? { block_id: to('blocks', row.block_id) } : {}),
        ...('schedule_id' in row ? { schedule_id: to('schedules', row.schedule_id) } : {}),
        ...('assigned_to' in row ? { assigned_to: row.assigned_to === me ? me : null } : {}),
      },
    })),
  };
}

export function keepOwn(input: {
  /** Everything on the server that this person can see (a pull from the very start). */
  pulled: Pulled;
  /** The writes still waiting to go, oldest first. */
  queue: readonly Push[];
  view: View;
  state: SyncState;
  /** The Spaces that sync, and which of them are this person's own. */
  shared: SharedMap;
  personal: ReadonlySet<string>;
  homes: Homes;
  /** The Spaces (phone ids, `UNSORTED` too) about to go from the server. */
  going: ReadonlySet<string>;
  me: string;
  newId: () => string;
}): { changes: Change[]; pushes: Push[]; homes: Homes } {
  const { pulled, queue, view, state, shared, personal, going, me, newId } = input;
  const phoneId = new Map(Object.entries(state.spaces).map(([id, s]) => [s.server, id]));
  const key = (table: string, id: unknown) => `${table}\u0001${id}`;

  // The ideas live in more than one Space on the server. Each one's rows, by Space: as the server has them…
  type Rows = Map<string, { table: Synced; row: Row }>;
  const copies = new Map<string, Map<string, Rows>>();
  const live = [...(['folders', ...CHILDREN] as const)].flatMap((table) =>
    pulled[table].flatMap((r) => {
      const space = phoneId.get(String(r.space_id));
      return space === undefined || (r.deleted_at ?? null) !== null ? [] : [{ table, space, row: r }];
    }),
  );
  for (const { table, space, row } of live) if (table === 'folders') copies.set(String(row.id), (copies.get(String(row.id)) ?? new Map()).set(space, new Map()));
  for (const [f, at] of copies) if (at.size < 2) copies.delete(f);
  const ideaOf = new Map<string, string>(); // a line, time or check-in → its idea
  const put = (table: Synced, space: string, row: Row) => {
    const f = String(table === 'folders' ? row.id : row.folder_id);
    const at = copies.get(f);
    if (!at) return;
    ideaOf.set(key(table, row.id), f);
    at.set(space, (at.get(space) ?? new Map()).set(key(table, row.id), { table, row: phoneRow(table, row) }));
  };
  for (const { table, space, row } of live) put(table, space, row);
  // …with what's still to be sent there. (A change to a line that Space doesn't have sends it whole, as it is here.)
  for (const p of queue) {
    if (p.table === 'spaces' || p.table === 'placements') continue;
    if (p.kind === 'whole') {
      put(p.table, p.spaceId, p.row);
      continue;
    }
    const k = key(p.table, p.id);
    const here = view.get(p.table, p.id);
    const rows = copies.get(ideaOf.get(k) ?? String(here?.folder_id))?.get(p.spaceId);
    if (p.kind === 'tombstone') rows?.delete(k);
    else if (rows && (rows.has(k) || (here && p.table !== 'folders'))) put(p.table, p.spaceId, { ...(rows.get(k)?.row ?? here), ...p.row });
  }

  const changes = new Map<string, Change>(); // one for each row: the last said
  const pushes: Push[] = [];
  const homes = new Map(input.homes);
  const set = (table: Change['table'], id: string, row: Row | null) => changes.set(key(table, id), { table, key: id, row });
  const link = (f: string, space: string, on: boolean) => set('folder_spaces', `${f}\u0000${space}`, on ? { folder_id: f, space_id: space } : null);
  const whole = (space: string, { folder, children }: Copy) => {
    pushes.push({ kind: 'whole', table: 'folders', id: String(folder.id), spaceId: space, row: serverRow('folders', folder) });
    for (const { table, row } of children) pushes.push({ kind: 'whole', table, id: String(row.id), spaceId: space, row: serverRow(table, row) });
  };

  for (const [f, at] of copies) {
    const versions = new Map<string, Copy>(); // by Space
    for (const [space, rows] of at) {
      const folder = rows.get(key('folders', f))?.row;
      if (folder) versions.set(space, { folder, children: [...rows.values()].filter((x): x is Child => x.table !== 'folders') });
    }
    // The version the idea keeps: the one that's still shared; else the one this phone shows, wherever that is.
    const staying = [...versions.keys()].filter((s) => !going.has(s) && !personal.has(s));
    const was = homes.get(f);
    const home = staying.length ? homeSpace(staying, shared, was, personal) : was !== undefined && versions.has(was) ? was : null;
    const here = view.get('folders', f);
    const kept = home !== null ? versions.get(home)! : here && { folder: here, children: view.childrenOf(f) as Child[] };
    const enough = new Set([...staying.map((s) => versions.get(s)!), ...(kept ? [kept] : [])].map((c) => says(c, me)));
    // Each other one, once, and the Spaces it's in.
    const own = new Map<string, string[]>();
    const same = new Set<string>();
    for (const [space, copy] of versions) {
      if (!going.has(space)) continue;
      const words = says(copy, me);
      if (enough.has(words)) same.add(space);
      else own.set(words, [...(own.get(words) ?? []), space]);
    }
    if (!own.size && !same.size) continue;

    // An idea that's still shared stays only there: another Space of theirs it was put in has this version from now on.
    const left = new Set([...own.values()].flat());
    const also = own.size && staying.length ? view.spacesOf(f).filter((s) => !same.has(s) && !left.has(s) && (going.has(s) || !shared.has(s))) : [];
    for (const [i, spaces] of [...own.values()].entries()) {
      const copy = another(versions.get(spaces[0])!, me, newId);
      const id = String(copy.folder.id);
      const links = [...spaces, ...(i ? [] : also)].filter((s) => view.get('spaces', s));
      set('folders', id, copy.folder);
      for (const c of copy.children) set(c.table, String(c.row.id), c.row);
      for (const s of links) link(id, s, true);
      const to = homeSpace(links, shared, spaces[0], personal);
      if (to !== null) whole(to, copy);
      if (shared.has(UNSORTED)) for (const s of links) if (shared.has(s)) pushes.push({ kind: 'whole', table: 'placements', id, spaceId: s, row: { folder_id: id } });
    }
    for (const s of left) {
      pushes.push({ kind: 'tombstone', table: 'folders', id: f, spaceId: s, row: null });
      for (const c of versions.get(s)!.children) pushes.push({ kind: 'tombstone', table: c.table, id: String(c.row.id), spaceId: s, row: null });
    }
    for (const s of [...left, ...also]) {
      if (view.spacesOf(f).includes(s)) link(f, s, false);
      if (shared.has(UNSORTED) && shared.has(s) && s !== UNSORTED) pushes.push({ kind: 'tombstone', table: 'placements', id: f, spaceId: s, row: null });
    }
    if (home === null) continue;

    // What it says here now is that version (and a line in none of them, if this phone has one, is left as it is).
    set('folders', f, { ...kept!.folder, pinned: here?.pinned ?? 0, pin_order: here?.pin_order ?? null });
    const others = new Set([...versions.values()].flatMap((v) => v.children.map((c) => key(c.table, c.row.id))));
    for (const { table, row } of view.childrenOf(f)) if (others.has(key(table, row.id))) set(table, String(row.id), null);
    for (const c of kept!.children) set(c.table, String(c.row.id), c.row);
    if (home !== UNSORTED) link(f, home, true);
    homes.set(f, home);
  }
  // (The home of an idea that's still somewhere is never a Space it's deleted from above.)
  return { changes: [...changes.values()], pushes, homes: homesAfter(homes, pushes) };
}
