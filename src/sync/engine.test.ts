import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openNodeSql } from '../data/sqlNode';
import { createStore, type Store } from '../data/store';
import { UNSORTED, type Push, type SharedMap } from '../logic/sync/outgoing';
import type { Row } from '../data/rows';
import type { Sql } from '../data/sql';
import type { Pulled } from '../logic/sync/incoming';
import {
  createSync, deleteEverything, fold, HOMES_KEY, isPermanent, readMembers, replaceEverything, syncHook, wholeOn, WHOLE_KEY,
  type BatchOp, type BatchResult, type Remote, type Sync,
} from './engine';

/**
 * An in-memory stand-in for the server: membership-checked, txid-stamped, tombstones, invites. Like PostgREST's
 * upsert, an overwrite changes only the fields it's given; a patch changes only its fields of an existing row.
 *
 * Whole-Budge sync (supabase/migrations/20261219000001_whole_budge.sql): personal Spaces can't be invited to or joined;
 * one unsorted Space per person (a second is refused, 23505); only the owner changes `personal`, never to true while
 * anyone else is in it; placements are the owner's own; leaving or being removed takes that person's placements;
 * disable_whole() deletes all your placements and personal Spaces at once.
 *
 * Follow-ups (20261221000001_whole_followups.sql): one personal Space per owner and tag (`client_ref`, the phone Space
 * it was made from); a second is refused, 23505. A phone's batch of writes is one call (push_batch), all or nothing: its
 * writes share one txid, a pull never sees half of one, an op refused for good is undone alone and reported (an upsert
 * or place of several rows is tried again row by row), and any other error undoes the whole call. So does something it
 * doesn't know yet (an op, a table, a column: `columns`), so the phone holds it rather than dropping it.
 */
class FakeServer {
  txid = 1;
  /** A test's hook: the error an op meets on the server (refused for good, or anything else), or null. */
  trip: ((op: BatchOp) => Error | null) | null = null;
  /** As the server sends them (personal and unsorted are booleans). */
  spaces = new Map<string, Record<string, unknown>>();
  members: { space_id: string; user_id: string; role: string; display_name: string; joined: number }[] = [];
  rows: Record<string, Map<string, Row>> = { folders: new Map(), blocks: new Map(), schedules: new Map(), occurrences: new Map() };
  invites = new Map<string, { space: string; used: boolean }>();
  /** owner|space|folder → the placement. */
  placements = new Map<string, Row>();
  n = 0;
  down = false;
  /**
   * The server's columns (its migrations'). push_batch holds a whole call with a key that isn't one of them, as it does
   * an op or a table it doesn't know: a test stands for a server a step behind the phone by taking one away.
   */
  columns: Record<'folders' | 'blocks' | 'schedules' | 'occurrences' | 'spaces' | 'placements', Set<string>> = (() => {
    const stamps = ['space_id', 'id', 'created_by', 'updated_at', 'updated_by', 'txid', 'deleted_at'];
    return {
      folders: new Set([...stamps, 'title', 'color', 'symbol', 'gravity', 'created_at', 'touched_at', 'completed_at', 'kind', 'notes_custom']),
      blocks: new Set([...stamps, 'folder_id', 'kind', 'body', 'checked', 'position', 'created_at', 'edited_at', 'pinned']),
      schedules: new Set([...stamps, 'folder_id', 'recur', 'days', 'date', 'start_minute', 'duration_minutes', 'travel_minutes', 'travel_source', 'assigned_to', 'block_id']),
      occurrences: new Set([...stamps, 'folder_id', 'schedule_id', 'date', 'start_minute', 'duration_minutes', 'origin', 'status', 'completed_at', 'recovery_choice', 'assigned_to']),
      spaces: new Set(['id', 'name', 'color', 'symbol', 'owner_id', 'created_by', 'updated_at', 'updated_by', 'txid', 'client_ref', 'personal', 'unsorted', 'shared_txid']),
      placements: new Set(['owner_id', 'space_id', 'folder_id', 'deleted_at', 'updated_at', 'txid']),
    };
  })();
  /** createSpace makes the Space, then throws to the caller (a lost answer) — once, for the first one this matches. */
  lose: ((f: Parameters<Remote['createSpace']>[0]) => boolean) | null = null;

  /** A Space goes, with everything in it (the database's cascades). */
  drop(id: string) {
    this.spaces.delete(id);
    this.members = this.members.filter((m) => m.space_id !== id);
    for (const t of Object.values(this.rows)) for (const [k, r] of t) if (r.space_id === id) t.delete(k);
    for (const [k, p] of this.placements) if (p.space_id === id) this.placements.delete(k);
  }
  /** A member row goes (leave, or the owner removes them): their placements there go with it. */
  unmember(space: string, user: string) {
    this.members = this.members.filter((m) => !(m.space_id === space && m.user_id === user));
    // on delete set null (assigned_to): their times and check-ins there are everyone's again.
    for (const t of [this.rows.schedules, this.rows.occurrences]) {
      for (const [k, r] of t) if (r.space_id === space && r.assigned_to === user) t.set(k, { ...r, assigned_to: null, txid: this.txid++ });
    }
    for (const [k, p] of this.placements) if (p.space_id === space && p.owner_id === user) this.placements.delete(k);
  }
  /**
   * The database's foreign keys (refused with 23503, like Postgres): a line, time or check-in needs its idea in the
   * same Space; a check-in's time, if it has one, too; and whoever a time or check-in is assigned to must be a member
   * of that Space. (A tombstoned row still counts: the key is there.)
   */
  foreignKeys(table: string, r: Row) {
    const fk = (what: string) => {
      throw Object.assign(new Error(`violates foreign key: ${what}`), { code: '23503' });
    };
    const space = String(r.space_id);
    if (table !== 'folders' && !this.rows.folders.has(`${space}|${r.folder_id}`)) fk(`${table}.folder_id`);
    if (table === 'occurrences' && r.schedule_id != null && !this.rows.schedules.has(`${space}|${r.schedule_id}`)) fk('occurrences.schedule_id');
    if ((table === 'schedules' || table === 'occurrences') && r.assigned_to != null && !this.members.some((m) => m.space_id === space && m.user_id === r.assigned_to)) fk(`${table}.assigned_to`);
  }
  own(me: string) {
    return [...this.spaces.values()].filter((s) => s.owner_id === me);
  }
  /** What a write can change (rows are replaced, never changed in place, so copying the maps is enough). */
  snapshot() {
    return {
      rows: Object.fromEntries(Object.entries(this.rows).map(([t, m]) => [t, new Map(m)])),
      placements: new Map(this.placements),
      spaces: new Map(this.spaces),
    };
  }
  /** Back as it was (a rolled-back savepoint or transaction), keeping the same maps. */
  restore(s: ReturnType<FakeServer['snapshot']>) {
    const put = <V>(to: Map<string, V>, from: Map<string, V>) => {
      to.clear();
      for (const [k, v] of from) to.set(k, v);
    };
    for (const [t, m] of Object.entries(s.rows)) put(this.rows[t], m);
    put(this.placements, s.placements);
    put(this.spaces, s.spaces);
  }

  remote(me: string): Remote {
    const srv = this;
    const member = (space: string) => srv.members.some((m) => m.space_id === space && m.user_id === me);
    const guard = () => {
      if (srv.down) throw new Error('offline');
    };
    const refuse = (code: string, msg = code) => Object.assign(new Error(msg), { code });
    /** Each row on its own: one refused for good is undone and its index listed; anything else fails the call. */
    const rowByRow = <R>(rows: readonly R[], one: (r: R) => void): number[] => {
      const refused: number[] = [];
      rows.forEach((r, i) => {
        const before = srv.snapshot();
        try {
          one(r);
        } catch (e) {
          if (!isPermanent(e)) throw e;
          srv.restore(before);
          refused.push(i);
        }
      });
      return refused;
    };
    /** Several rows in one statement; if that's refused for good, again one by one (push_batch does the same). */
    const allOrRowByRow = <R>(rows: readonly R[], one: (r: R) => void): BatchResult => {
      const before = srv.snapshot();
      try {
        for (const r of rows) one(r);
        return { ok: true };
      } catch (e) {
        if (!isPermanent(e) || rows.length < 2) throw e;
        srv.restore(before);
        return { ok: true, refused: rowByRow(rows, one) };
      }
    };
    /** Something the server doesn't know yet: not a refusal, so the whole call fails (the phone keeps it all queued). */
    const held = (msg: string) => Object.assign(new Error(msg), { code: '0A000' });
    /** One op of a batch, at this call's txid. */
    const write = (op: BatchOp, tx: number): BatchResult => {
      const tripped = srv.trip?.(op);
      if (tripped) throw tripped;
      if (!['upsert', 'patch', 'tombstone', 'space', 'place', 'restamp', 'unplace'].includes(op.op)) throw held(`push_batch: no op ${op.op}`);
      if ('table' in op && !['folders', 'blocks', 'schedules', 'occurrences'].includes(op.table)) throw held(`push_batch: no writes to ${op.table}`);
      const table = 'table' in op ? op.table : op.op === 'space' ? 'spaces' : 'placements';
      const keyed: object[] = op.op === 'upsert' || op.op === 'place' || op.op === 'restamp' ? op.rows : op.op === 'patch' || op.op === 'space' ? [op.fields] : [];
      for (const r of keyed) {
        const k = Object.keys(r).find((c) => !srv.columns[table].has(c));
        if (k !== undefined) throw held(`push_batch: ${table} has no column ${k}`);
      }
      switch (op.op) {
        case 'upsert': {
          const t = srv.rows[op.table];
          return allOrRowByRow(op.rows, (r) => {
            if (!member(String(r.space_id))) throw refuse('42501', 'rls');
            const k = `${r.space_id}|${r.id}`;
            srv.foreignKeys(op.table, { ...t.get(k), ...r });
            t.set(k, { deleted_at: null, ...t.get(k), ...r, txid: tx, updated_by: me });
          });
        }
        case 'patch': {
          if (!member(op.space_id)) throw refuse('42501', 'rls');
          const k = `${op.space_id}|${op.id}`;
          const r = srv.rows[op.table].get(k);
          if (!r || r.deleted_at !== null) return { ok: true, count: 0 };
          srv.foreignKeys(op.table, { ...r, ...op.fields });
          srv.rows[op.table].set(k, { ...r, ...op.fields, txid: tx, updated_by: me });
          return { ok: true, count: 1 };
        }
        case 'tombstone': {
          let count = 0;
          if (member(op.space_id)) {
            for (const id of op.ids) {
              const r = srv.rows[op.table].get(`${op.space_id}|${id}`);
              if (!r) continue;
              srv.rows[op.table].set(`${op.space_id}|${id}`, { ...r, deleted_at: 'now', txid: tx });
              count++;
            }
          }
          return { ok: true, count };
        }
        case 'space': {
          if (Object.keys(op.fields).some((k) => !['name', 'color', 'symbol'].includes(k))) throw refuse('42501', 'only a Space’s name, color and symbol');
          if (!member(op.id)) throw refuse('42501', 'rls');
          if ('name' in op.fields && [...String(op.fields.name)].length > 200) throw refuse('23514', 'spaces_name_check');
          srv.spaces.set(op.id, { ...srv.spaces.get(op.id)!, ...op.fields });
          return { ok: true, count: 1 };
        }
        case 'place':
          return allOrRowByRow(op.rows, (r) => {
            if (!member(r.space_id)) throw refuse('42501', 'rls');
            srv.placements.set(`${me}|${r.space_id}|${r.folder_id}`, { owner_id: me, space_id: r.space_id, folder_id: r.folder_id, deleted_at: null, txid: tx });
          });
        case 'restamp': {
          // Only a live one: never made, never brought back.
          let count = 0;
          for (const r of op.rows) {
            const k = `${me}|${r.space_id}|${r.folder_id}`;
            const p = srv.placements.get(k);
            if (!p || p.deleted_at !== null || !member(r.space_id)) continue;
            srv.placements.set(k, { ...p, txid: tx });
            count++;
          }
          return { ok: true, count };
        }
        case 'unplace': {
          let count = 0;
          for (const space of op.space_ids) for (const f of op.folder_ids) {
            const k = `${me}|${space}|${f}`;
            const p = srv.placements.get(k);
            if (!p || !member(space)) continue;
            srv.placements.set(k, { ...p, deleted_at: 'now', txid: tx });
            count++;
          }
          return { ok: true, count };
        }
      }
    };
    return {
      me: () => me,
      async pushBatch(ops) {
        guard();
        // One transaction: one txid, and nothing in between for a pull to see (no await from here on).
        const tx = srv.txid++;
        const start = srv.snapshot();
        const results: BatchResult[] = [];
        try {
          for (const op of ops) {
            const before = srv.snapshot();
            try {
              results.push(write(op, tx));
            } catch (e) {
              if (!isPermanent(e)) throw e;
              srv.restore(before);
              results.push({ ok: false, code: String((e as { code: string }).code) });
            }
          }
        } catch (e) {
          srv.restore(start);
          throw e;
        }
        return JSON.parse(JSON.stringify(results)) as BatchResult[];
      },
      async pull(cursor) {
        guard();
        const lo = Number(cursor);
        const mine = srv.members.filter((m) => m.user_id === me);
        const fresh = new Set(mine.filter((m) => m.joined >= lo).map((m) => m.space_id));
        const ids = new Set(mine.map((m) => m.space_id));
        const content = (t: string) => [...srv.rows[t].values()].filter((r) => ids.has(String(r.space_id)) && (Number(r.txid) >= lo || fresh.has(String(r.space_id))));
        const out: Pulled = {
          cursor: String(srv.txid),
          spaces: [...srv.spaces.values()].filter((s) => ids.has(String(s.id))) as Row[],
          members: srv.members.filter((m) => ids.has(m.space_id)).map((m) => ({ space_id: m.space_id, user_id: m.user_id, role: m.role, display_name: m.display_name })),
          folders: content('folders'), blocks: content('blocks'), schedules: content('schedules'), occurrences: content('occurrences'),
          placements: [...srv.placements.values()].filter((p) => p.owner_id === me && ids.has(String(p.space_id)) && (Number(p.txid) >= lo || fresh.has(String(p.space_id)))),
        };
        return JSON.parse(JSON.stringify(out));
      },
      async createSpace(f) {
        guard();
        if ([...f.name].length > 200) throw refuse('23514', 'spaces_name_check'); // check (length(name) <= 200)
        if (f.unsorted && !f.personal) throw refuse('23514');
        if (f.unsorted && srv.own(me).some((s) => s.unsorted)) throw refuse('23505', 'spaces_one_unsorted');
        if (f.personal && f.client_ref != null && srv.own(me).some((s) => s.personal && s.client_ref === f.client_ref)) throw refuse('23505', 'spaces_personal_ref');
        const id = `srv${++srv.n}`;
        srv.spaces.set(id, { id, ...f, personal: !!f.personal, unsorted: !!f.unsorted, owner_id: me });
        srv.members.push({ space_id: id, user_id: me, role: 'owner', display_name: '', joined: srv.txid++ });
        if (srv.lose?.(f)) {
          srv.lose = null;
          throw new Error('timeout');
        }
        return id;
      },
      async updateSpace(id, f) {
        guard();
        if (!member(id)) throw Object.assign(new Error('rls'), { code: '42501' });
        const was = srv.spaces.get(id)!;
        if (!!f.personal !== !!was.personal) {
          if (was.owner_id !== me) throw refuse('42501', 'only the owner can change personal');
          if (!f.personal) throw refuse('42501', 'share it with share_personal');
          if (srv.members.filter((m) => m.space_id === id).length > 1) throw refuse('42501', 'space has other members');
          for (const [code, inv] of srv.invites) if (inv.space === id) srv.invites.delete(code); // none survive
        }
        srv.spaces.set(id, { ...was, ...f });
      },
      async sharePersonal(id) {
        guard();
        const was = srv.spaces.get(id);
        if (!was || was.owner_id !== me) throw refuse('42501', 'only the owner can change personal');
        if (was.unsorted) throw refuse('42501', 'unsorted cannot change');
        if (!was.personal) return;
        // What was deleted there is blanked (keys, folder, deleted_at and stamp kept), then it's shared.
        const keep = ['space_id', 'id', 'folder_id', 'schedule_id', 'deleted_at', 'txid', 'updated_by', 'created_by'];
        for (const t of Object.values(srv.rows)) {
          for (const [k, r] of t) {
            if (r.space_id !== id || r.deleted_at === null) continue;
            t.set(k, Object.fromEntries(Object.entries(r).map(([c, v]) => [c, keep.includes(c) ? v : typeof v === 'number' ? 0 : typeof v === 'string' ? '' : null])));
          }
        }
        srv.spaces.set(id, { ...was, personal: false });
      },
      async deleteSpace(id) {
        guard();
        srv.drop(id);
      },
      async disableWhole() {
        guard();
        // One transaction: all your placements, then every personal Space you own (unsorted included).
        for (const [k, p] of srv.placements) if (p.owner_id === me) srv.placements.delete(k);
        for (const s of srv.own(me)) if (s.personal) srv.drop(String(s.id));
      },
      async removeOthers(space) {
        guard();
        if (!srv.members.some((m) => m.space_id === space && m.user_id === me && m.role === 'owner')) return; // RLS: nothing to delete
        for (const m of srv.members.filter((x) => x.space_id === space && x.user_id !== me)) srv.unmember(space, m.user_id);
      },
      async invite(space) {
        if (srv.spaces.get(space)?.personal) throw refuse('42501');
        const code = `code${++srv.n}`;
        srv.invites.set(code, { space, used: false });
        return code;
      },
      async join(code, name) {
        guard();
        const inv = srv.invites.get(code);
        if (!inv || inv.used || srv.spaces.get(inv.space)?.personal) throw Object.assign(new Error('invite not valid'), { code: 'P0001' });
        inv.used = true;
        srv.members.push({ space_id: inv.space, user_id: me, role: 'editor', display_name: name, joined: srv.txid++ });
        return inv.space;
      },
      async leave(space) {
        srv.unmember(space, me);
      },
    };
  }
}

function phone(
  server: FakeServer,
  me: string,
  remote: Remote = server.remote(me),
  opts: { backup?: () => void; sql?: Sql } = {},
): { store: Store; sync: Sync } {
  let shared: SharedMap = new Map();
  let personal: ReadonlySet<string> = new Set();
  const store = createStore(opts.sql ?? openNodeSql(':memory:'), { outgoing: syncHook(() => shared, () => personal) });
  const sync = createSync(store, remote, (m, p) => {
    shared = m;
    personal = p;
  }, { backup: opts.backup });
  return { store, sync };
}
const titles = (s: Store) => Object.values(s.getState().folders).map((f) => f.title).sort();

test('two phones: share, join, edit both ways', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const home = olive.store.createSpace('Home', '#111111')!;
  const groceries = olive.store.createFolder({ title: 'Groceries' })!;
  olive.store.addToSpace([groceries.id], home.id);
  const milk = olive.store.addBlock(groceries.id, 'check')!;
  olive.store.updateBlock(milk.id, { body: 'Milk' });
  const secret = olive.store.createFolder({ title: 'Diary' })!; // in no Space: never leaves her phone

  const code = await olive.sync.share(home.id);
  assert.deepEqual(olive.store.pendingPushes(10), [], 'all sent');
  const edHome = await ed.sync.join(code, 'Ed');
  assert.deepEqual(titles(ed.store), ['Groceries']);
  assert.equal(ed.store.getState().spaces[edHome].name, 'Home');
  assert.equal(Object.values(ed.store.getState().blocks)[0].body, 'Milk');
  assert.deepEqual(readMembers(ed.store.getState().kv).map((m) => [m.role, m.name]).sort(), [['editor', 'Ed'], ['owner', '']]);
  assert.equal(ed.store.getState().folders[secret.id], undefined);

  // Ed ticks the milk and adds a line; Olive sees both.
  ed.store.updateBlock(milk.id, { checked: true });
  const eggs = ed.store.addBlock(groceries.id, 'check', milk.id)!;
  ed.store.updateBlock(eggs.id, { body: 'Eggs' });
  await ed.sync.now();
  await olive.sync.now();
  const ob = olive.store.getState().blocks;
  assert.equal(ob[milk.id].checked, true);
  assert.equal(ob[eggs.id].body, 'Eggs');
  assert.equal(olive.store.canUndo(), true, 'her own undo history is still hers');

  // Olive deletes Eggs; it goes from Ed's phone.
  olive.store.deleteBlock(eggs.id);
  await olive.sync.now();
  await ed.sync.now();
  assert.equal(ed.store.getState().blocks[eggs.id], undefined);

  // Olive renames the Space; Ed sees it.
  olive.store.updateSpace(home.id, { name: 'The Smiths' });
  await olive.sync.now();
  await ed.sync.now();
  assert.equal(ed.store.getState().spaces[edHome].name, 'The Smiths');
});

test('offline: edits wait on the phone and go when the server is back', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolder({ title: 'Trip' })!;
  olive.store.addToSpace([f.id], home.id);
  await olive.sync.share(home.id);
  srv.down = true;
  olive.store.updateFolder(f.id, { title: 'Trip to Rome' });
  assert.equal(await olive.sync.now(), false);
  assert.ok(olive.store.pendingPushes(10).length > 0, 'still queued');
  srv.down = false;
  assert.equal(await olive.sync.now(), true);
  assert.deepEqual(olive.store.pendingPushes(10), []);
  assert.equal([...srv.rows.folders.values()][0].title, 'Trip to Rome');
});

test('both edit the same line: the one that reaches the server last wins on both phones', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolder({ title: 'List' })!;
  olive.store.addToSpace([f.id], home.id);
  const b = olive.store.addBlock(f.id, 'text')!;
  await ed.sync.join(await olive.sync.share(home.id), 'Ed');
  olive.store.updateBlock(b.id, { body: 'Olive’s' });
  ed.store.updateBlock(b.id, { body: 'Ed’s' });
  await olive.sync.now(); // Olive's arrives first…
  await ed.sync.now(); // …Ed's last: Ed's own unsent edit was kept through his pull, then sent
  await olive.sync.now();
  assert.equal(olive.store.getState().blocks[b.id].body, 'Ed’s');
  assert.equal(ed.store.getState().blocks[b.id].body, 'Ed’s');
});

test('Ed leaves: the Space goes from his phone; Olive stops sharing: hers keeps everything', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolder({ title: 'List' })!;
  olive.store.addToSpace([f.id], home.id);
  const edHome = await ed.sync.join(await olive.sync.share(home.id), 'Ed');
  await ed.sync.leave(edHome);
  assert.deepEqual(titles(ed.store), []);
  assert.equal(ed.store.getState().spaces[edHome], undefined);
  await olive.sync.leave(home.id);
  assert.deepEqual(titles(olive.store), ['List']);
  assert.equal(olive.store.getState().spaces[home.id].name, 'Home');
  // Private again: her edits no longer queue.
  olive.store.updateFolder(f.id, { title: 'Mine now' });
  assert.deepEqual(olive.store.pendingPushes(10), []);
});

test('a row the server refuses for good doesn’t hold up the rest', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolder({ title: 'A' })!;
  olive.store.addToSpace([f.id], home.id);
  await olive.sync.share(home.id);
  // Simulate losing membership on the server for one Space while another still works.
  const work = olive.store.createSpace('Work', '#222222')!;
  const g = olive.store.createFolder({ title: 'B' })!;
  olive.store.addToSpace([g.id], work.id);
  await olive.sync.share(work.id);
  srv.members = srv.members.filter((m) => m.space_id !== 'srv1');
  olive.store.updateFolder(f.id, { title: 'A2' });
  olive.store.updateFolder(g.id, { title: 'B2' });
  assert.equal(await olive.sync.now(), true);
  assert.deepEqual(olive.store.pendingPushes(10), []);
  assert.equal([...srv.rows.folders.values()].find((r) => r.id === g.id)!.title, 'B2');
});

// ── The phone-side review's cases (2026-10-20), each once a way to lose someone's work ─────────────────────────

const live = (srv: FakeServer, id: string) => [...srv.rows.folders.values()].filter((r) => r.id === id && r.deleted_at === null).map((r) => r.space_id);

test('pinning or reordering on one phone never undoes another person’s rename', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolder({ title: 'Groceries' })!;
  olive.store.addToSpace([f.id], home.id);
  const edHome = await ed.sync.join(await olive.sync.share(home.id), 'Ed');
  ed.store.createSpace('Mine', '#333333');
  olive.store.updateFolder(f.id, { title: 'Weekly shop' });
  olive.store.updateSpace(home.id, { name: 'The Smiths' });
  await olive.sync.now();
  ed.store.setPinned(f.id, true);
  ed.store.moveSpace(edHome, null);
  const line = ed.store.addBlock(f.id, 'text')!; // touches the folder, which Ed has with its old title
  ed.store.updateBlock(line.id, { body: 'Bread' });
  await ed.sync.now();
  await olive.sync.now();
  assert.equal(olive.store.getState().folders[f.id].title, 'Weekly shop');
  assert.equal(olive.store.getState().spaces[home.id].name, 'The Smiths');
  assert.equal(ed.store.getState().folders[f.id].title, 'Weekly shop');
  assert.equal(ed.store.getState().folders[f.id].pinned, true, 'Ed’s pin is still his');
});

test('Undo after someone else’s edit puts back only my change', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolder({ title: 'L' })!;
  olive.store.addToSpace([f.id], home.id);
  const b = olive.store.addBlock(f.id, 'text')!;
  await ed.sync.join(await olive.sync.share(home.id), 'Ed');
  olive.store.updateBlock(b.id, { checked: true });
  await olive.sync.now();
  await ed.sync.now();
  ed.store.updateBlock(b.id, { body: 'Ed wrote this' });
  await ed.sync.now();
  await olive.sync.now();
  assert.equal(olive.store.getState().blocks[b.id].body, 'Ed wrote this');
  olive.store.undo();
  assert.deepEqual([olive.store.getState().blocks[b.id].checked, olive.store.getState().blocks[b.id].body], [false, 'Ed wrote this']);
  await olive.sync.now();
  await ed.sync.now();
  assert.deepEqual([ed.store.getState().blocks[b.id].checked, ed.store.getState().blocks[b.id].body], [false, 'Ed wrote this']);
});

test('moving a folder between shared Spaces leaves one live copy (also as two separate steps)', async () => {
  for (const twoSteps of [false, true]) {
    const srv = new FakeServer();
    const olive = phone(srv, 'u-olive');
    const a = olive.store.createSpace('A', '#111111')!;
    const b = olive.store.createSpace('B', '#222222')!;
    const f = olive.store.createFolder({ title: 'F' })!;
    olive.store.addToSpace([f.id], a.id);
    await olive.sync.share(a.id);
    await olive.sync.share(b.id);
    if (twoSteps) olive.store.setFolderSpaces(f.id, []);
    olive.store.setFolderSpaces(f.id, [b.id]);
    await olive.sync.now();
    const bServer = [...srv.spaces.values()].find((x) => x.name === 'B')!.id;
    assert.deepEqual(live(srv, f.id), [bServer], twoSteps ? 'two steps' : 'one step');
  }
});

test('a share whose answer was lost doesn’t make a second Space; a double tap doesn’t either', async () => {
  const srv = new FakeServer();
  const r = srv.remote('u-olive');
  const real = r.createSpace;
  let lose = true;
  r.createSpace = async (f) => {
    const id = await real(f);
    if (lose) {
      lose = false;
      throw new Error('timeout');
    }
    return id;
  };
  const olive = phone(srv, 'u-olive', r);
  const a = olive.store.createSpace('Home', '#111111')!;
  await assert.rejects(olive.sync.share(a.id));
  await olive.sync.now();
  assert.deepEqual(Object.values(olive.store.getState().spaces).map((s) => s.name), ['Home']);
  const [c1, c2] = await Promise.all([olive.sync.share(a.id), olive.sync.share(a.id)]);
  assert.equal(c1, c2);
  assert.equal(srv.spaces.size, 1);
});

test('removed while offline: my unsent work stays on my phone', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const home = olive.store.createSpace('Home', '#111111')!;
  const edHome = await ed.sync.join(await olive.sync.share(home.id), 'Ed');
  srv.down = true;
  const g = ed.store.createFolderWith({ title: 'Ed’s plan', lines: [{ kind: 'text', body: 'important' }], spaceIds: [edHome] }, 'Made')!;
  await ed.sync.now();
  srv.down = false;
  srv.members = srv.members.filter((m) => m.user_id !== 'u-ed');
  await ed.sync.now();
  assert.equal(ed.store.getState().folders[g.id].title, 'Ed’s plan');
  assert.ok(ed.store.getState().spaces[edHome], 'in the Space, now private');
  assert.deepEqual(ed.store.pendingPushes(10), []);
});

test('check-ins whose schedule was removed still reach the Space', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolder({ title: 'Gym' })!;
  olive.store.addToSpace([f.id], home.id);
  olive.store.setSchedule(f.id, { recur: 'weekly', days: [1], date: null, startMinute: 600, durationMinutes: 60 });
  const sid = Object.keys(olive.store.getState().schedules)[0];
  const blk = { id: `${sid}@2026-10-19`, goalId: f.id, scheduleId: sid, date: '2026-10-19', startMinute: 600, durationMinutes: 60, origin: 'user', status: 'pending', completedAt: null };
  assert.ok(olive.store.checkIn(blk as never, 'done'));
  olive.store.removeSchedule(sid);
  await olive.sync.share(home.id);
  const occ = [...srv.rows.occurrences.values()];
  assert.equal(occ.length, 1);
  assert.equal(occ[0].schedule_id, null);
});

test('an undone delete comes back for everyone (not left deleted on the server)', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolder({ title: 'L' })!;
  olive.store.addToSpace([f.id], home.id);
  const b = olive.store.addBlock(f.id, 'text')!;
  olive.store.updateBlock(b.id, { body: 'keep me' });
  await ed.sync.join(await olive.sync.share(home.id), 'Ed');
  olive.store.deleteBlock(b.id);
  await olive.sync.now();
  await ed.sync.now();
  assert.equal(ed.store.getState().blocks[b.id], undefined);
  olive.store.undo();
  await olive.sync.now();
  await ed.sync.now();
  assert.equal(ed.store.getState().blocks[b.id]?.body, 'keep me');
});

test('a Space change the server refuses doesn’t stop sync in either direction', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolder({ title: 'L' })!;
  olive.store.addToSpace([f.id], home.id);
  const edHome = await ed.sync.join(await olive.sync.share(home.id), 'Ed');
  srv.members = srv.members.filter((m) => !(m.user_id === 'u-ed')); // Ed's writes to Home are now refused…
  ed.store.updateSpace(edHome, { name: 'x' });
  assert.equal(await ed.sync.now(), true); // …but that's permanent, not a retry-forever
  assert.deepEqual(ed.store.pendingPushes(10), []);
});

test('a sync asked for while one is running runs again after it (joining shows the Space at once)', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const home = olive.store.createSpace('Home', '#111111')!;
  const code = await olive.sync.share(home.id);
  const busy = ed.sync.now(); // already running when Ed joins
  const id = await ed.sync.join(code, 'Ed');
  await busy;
  assert.equal(ed.store.getState().spaces[id]?.name, 'Home');
});

// ── The second phone-side review's cases (2026-10-20) ─────────────────────────────────────────────────────────

const liveRows = (srv: FakeServer, t: string, id: string) => [...srv.rows[t].values()].filter((r) => r.id === id && r.deleted_at === null);

test('a share whose answer was lost: once found, its folders go up and later edits arrive', async () => {
  const srv = new FakeServer();
  const r = srv.remote('u-olive');
  const real = r.createSpace;
  let lose = true;
  r.createSpace = async (f) => { const id = await real(f); if (lose) { lose = false; throw new Error('timeout'); } return id; };
  const olive = phone(srv, 'u-olive', r);
  const a = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolder({ title: 'Groceries' })!;
  olive.store.addToSpace([f.id], a.id);
  const b = olive.store.addBlock(f.id, 'text')!;
  await assert.rejects(olive.sync.share(a.id));
  await olive.sync.now(); // the background loop adopts it
  olive.store.updateBlock(b.id, { body: 'Milk' });
  olive.store.updateFolder(f.id, { title: 'Weekly shop' });
  const code = await olive.sync.share(a.id);
  await olive.sync.now();
  const ed = phone(srv, 'u-ed');
  await ed.sync.join(code, 'Ed');
  assert.deepEqual(titles(ed.store), ['Weekly shop']);
});

test('sharing a second Space a folder is also in keeps it where it lives (one live copy)', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const a = olive.store.createSpace('A', '#111111')!;
  const p = olive.store.createSpace('P', '#222222')!;
  const f = olive.store.createFolder({ title: 'F' })!;
  olive.store.addToSpace([f.id], a.id);
  olive.store.addToSpace([f.id], p.id);
  // make the second shared Space get the lower server id
  srv.n = 5;
  await olive.sync.share(a.id); // srv6
  srv.n = 0;
  await olive.sync.share(p.id); // srv1 < srv6
  olive.store.updateFolder(f.id, { title: 'F2' });
  await olive.sync.now();
  assert.equal(liveRows(srv, 'folders', f.id).length, 1);
});

test('deleted there while my edit was waiting: it stays, and comes back for everyone with my edit', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolder({ title: 'L' })!;
  olive.store.addToSpace([f.id], home.id);
  const b = olive.store.addBlock(f.id, 'text')!;
  await ed.sync.join(await olive.sync.share(home.id), 'Ed');
  olive.store.deleteFolders([f.id]);
  await olive.sync.now();
  ed.store.updateBlock(b.id, { body: 'a paragraph Ed typed offline' });
  await ed.sync.now();
  assert.equal(ed.store.getState().blocks[b.id]?.body, 'a paragraph Ed typed offline');
  await olive.sync.now();
  assert.equal(olive.store.getState().blocks[b.id]?.body, 'a paragraph Ed typed offline');
  assert.ok(olive.store.getState().folders[f.id], 'the folder came back with it');
});

test('Undo of “added a line” after someone typed in it leaves their line alone', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolder({ title: 'L' })!;
  olive.store.addToSpace([f.id], home.id);
  await ed.sync.join(await olive.sync.share(home.id), 'Ed');
  const b = olive.store.addBlock(f.id, 'text')!;
  const mark = olive.store.undoMark(); // what the “Added a line” toast’s Undo holds
  await olive.sync.now();
  await ed.sync.now();
  ed.store.updateBlock(b.id, { body: 'Ed’s important note' });
  await ed.sync.now();
  await olive.sync.now();
  assert.equal(olive.store.undo(mark), null, 'that step is retired: its Undo does nothing');
  await olive.sync.now();
  await ed.sync.now();
  assert.equal(ed.store.getState().blocks[b.id]?.body, 'Ed’s important note');
  assert.equal(olive.store.getState().blocks[b.id]?.body, 'Ed’s important note');
});

test('a row the server once refused arrives whole with the next edit to it', async () => {
  const srv = new FakeServer();
  let refuse = true;
  // Every upsert of lines is refused for good (23503) while `refuse` holds.
  srv.trip = (op) => (refuse && op.op === 'upsert' && op.table === 'blocks' ? Object.assign(new Error('fk'), { code: '23503' }) : null);
  const olive = phone(srv, 'u-olive');
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolder({ title: 'L' })!;
  olive.store.addToSpace([f.id], home.id);
  await olive.sync.share(home.id);
  const b = olive.store.addBlock(f.id, 'text')!;
  await olive.sync.now();
  refuse = false; // transient-looking cause gone (e.g. folder now there)
  olive.store.updateBlock(b.id, { body: 'later edit' });
  await olive.sync.now();
  assert.deepEqual(liveRows(srv, 'blocks', b.id).map((r) => r.body), ['later edit']);
});

test('a Space shared from my other device is never mistaken for this phone’s lost share', async () => {
  const srv = new FakeServer();
  const r = srv.remote('u-olive');
  r.createSpace = async () => { throw new Error('offline'); }; // never reaches the server
  const phoneA = phone(srv, 'u-olive', r);
  const y = phoneA.store.createSpace('Y family', '#111111')!;
  const fy = phoneA.store.createFolder({ title: 'Y stuff' })!;
  phoneA.store.addToSpace([fy.id], y.id);
  await assert.rejects(phoneA.sync.share(y.id));
  const ipad = phone(srv, 'u-olive');
  const x = ipad.store.createSpace('X work', '#222222')!;
  const fx = ipad.store.createFolder({ title: 'X stuff' })!;
  ipad.store.addToSpace([fx.id], x.id);
  await ipad.sync.share(x.id);
  await phoneA.sync.now();
  const st = JSON.parse(phoneA.store.getState().kv['sync.v1']);
  assert.equal(st.spaces[y.id], undefined, 'Y must not be adopted as X');
});

test('stopping sharing a folder’s home Space moves it to its other shared Space', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const a = olive.store.createSpace('A', '#111111')!;
  const b = olive.store.createSpace('B', '#222222')!;
  const f = olive.store.createFolder({ title: 'F' })!;
  olive.store.addToSpace([f.id], a.id);
  olive.store.addToSpace([f.id], b.id);
  await olive.sync.share(a.id); // srv1: home
  const code = await olive.sync.share(b.id); // srv3
  await ed.sync.join(code, 'Ed');
  await olive.sync.leave(a.id); // stop sharing A
  olive.store.updateFolder(f.id, { title: 'F renamed' });
  await olive.sync.now();
  await ed.sync.now();
  assert.deepEqual(titles(ed.store), ['F renamed']);
});

test('Leave is my choice: the Space goes even with edits still waiting', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolder({ title: 'L' })!;
  olive.store.addToSpace([f.id], home.id);
  const edHome = await ed.sync.join(await olive.sync.share(home.id), 'Ed');
  srv.down = true;
  ed.store.updateFolder(f.id, { title: 'typed offline' });
  srv.down = false;
  await ed.sync.leave(edHome);
  assert.equal(ed.store.getState().spaces[edHome], undefined);
  assert.deepEqual(titles(ed.store), []);
});

test('assigning a time: it reaches the other phone, and Undo takes it back', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolder({ title: 'Pick up the kids' })!;
  olive.store.addToSpace([f.id], home.id);
  olive.store.setSchedule(f.id, { recur: 'weekly', days: [1], date: null, startMinute: 900, durationMinutes: 30 });
  const sid = Object.keys(olive.store.getState().schedules)[0];
  await ed.sync.join(await olive.sync.share(home.id), 'Ed');
  assert.equal(ed.store.getState().kv['sync.me'], 'u-ed');
  assert.ok(olive.store.assignSchedule(sid, 'u-ed'));
  await olive.sync.now();
  await ed.sync.now();
  assert.equal(ed.store.getState().schedules[sid].assignedTo, 'u-ed');
  olive.store.undo();
  await olive.sync.now();
  await ed.sync.now();
  assert.equal(ed.store.getState().schedules[sid].assignedTo, undefined);
});

// ── The third phone-side review's cases (2026-10-20) ──────────────────────────────────────────────────────────

test('adding someone else’s folder to my own shared Space never takes it out of theirs', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  srv.n = 5;
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolder({ title: 'Olive’s plans' })!;
  olive.store.addToSpace([f.id], home.id);
  await ed.sync.join(await olive.sync.share(home.id), 'Ed'); // srv6
  srv.n = 0;
  const mine = ed.store.createSpace('Ed work', '#222222')!;
  await ed.sync.share(mine.id); // srv1, lower than Home's
  ed.store.addToSpace([f.id], mine.id); // "also show it in my Space"
  ed.store.updateFolder(f.id, { title: 'Olive’s plans, with Ed’s note' });
  await ed.sync.now();
  await olive.sync.now();
  assert.deepEqual(titles(olive.store), ['Olive’s plans, with Ed’s note']);
  assert.deepEqual(liveRows(srv, 'folders', f.id).map((r) => r.space_id), ['srv6']);
});

test('Undo of “Made a folder” after someone changed it is retired, not half-done', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const home = olive.store.createSpace('Home', '#111111')!;
  await ed.sync.join(await olive.sync.share(home.id), 'Ed');
  const made = olive.store.createFolderWith({ title: 'New', lines: [], spaceIds: [home.id] }, 'Made')!;
  const mark = olive.store.undoMark();
  await olive.sync.now();
  await ed.sync.now();
  ed.store.updateFolder(made.id, { title: 'Ed renamed' });
  await ed.sync.now();
  await olive.sync.now();
  assert.equal(olive.store.undo(mark), null);
  await olive.sync.now();
  await ed.sync.now();
  assert.deepEqual(titles(ed.store), ['Ed renamed']);
  assert.deepEqual(olive.store.getState().folderSpaces[made.id], [home.id]);
});

test('a folder the server never got arrives with its lines on the next edit to it', async () => {
  const srv = new FakeServer();
  let refuse = true;
  // Every upsert is refused for good (23514) while `refuse` holds.
  srv.trip = (op) => (refuse && op.op === 'upsert' ? Object.assign(new Error('x'), { code: '23514' }) : null);
  const olive = phone(srv, 'u-olive');
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolderWith({ title: 'F', lines: [{ kind: 'text', body: 'one' }, { kind: 'text', body: 'two' }], spaceIds: [home.id] }, 'Made')!;
  await olive.sync.share(home.id); // every whole refused for good
  refuse = false;
  olive.store.updateFolder(f.id, { title: 'F2' });
  await olive.sync.now();
  assert.deepEqual(liveRows(srv, 'folders', f.id).map((x) => x.title), ['F2']);
  assert.deepEqual([...srv.rows.blocks.values()].map((x) => x.body).sort(), ['one', 'two']);
});

test('a change made just as someone deleted the row brings it back (never silently lost)', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolder({ title: 'L' })!;
  olive.store.addToSpace([f.id], home.id);
  const b = olive.store.addBlock(f.id, 'text')!;
  await ed.sync.join(await olive.sync.share(home.id), 'Ed');
  // Ed has the line; Olive's delete lands before Ed's edit goes up.
  await ed.sync.now();
  olive.store.deleteBlock(b.id);
  await olive.sync.now();
  ed.store.updateBlock(b.id, { body: 'typed just then' });
  await ed.sync.now();
  await olive.sync.now();
  assert.equal(olive.store.getState().blocks[b.id]?.body, 'typed just then');
});

// ── The fourth phone-side review's case (2026-10-20) ──────────────────────────────────────────────────────────

test('a folder moved between two shared Spaces stays on the phone of someone in both — in either server order', async () => {
  for (const reverse of [false, true]) {
    const srv = new FakeServer();
    const olive = phone(srv, 'u-olive');
    const r = srv.remote('u-kim');
    const pull = r.pull;
    r.pull = async (c) => {
      const p = await pull(c);
      if (reverse) p.folders.reverse();
      return p;
    };
    const kim = phone(srv, 'u-kim', r);
    const a = olive.store.createSpace('A', '#111111')!;
    const b = olive.store.createSpace('B', '#222222')!;
    const f = olive.store.createFolderWith({ title: 'Trip', lines: [{ kind: 'text', body: 'passport' }], spaceIds: [b.id] }, 'Made')!;
    await kim.sync.join(await olive.sync.share(a.id), 'Kim');
    await kim.sync.join(await olive.sync.share(b.id), 'Kim');
    olive.store.setFolderSpaces(f.id, [a.id]); // B → A
    await olive.sync.now();
    await kim.sync.now();
    olive.store.setFolderSpaces(f.id, [b.id]); // A → B
    await olive.sync.now();
    await kim.sync.now();
    assert.deepEqual(titles(kim.store), ['Trip'], reverse ? 'tombstone first' : 'live row first');
    assert.deepEqual(Object.values(kim.store.getState().blocks).map((x) => x.body), ['passport']);
  }
});

test('changing a time keeps who it’s for', () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const f = olive.store.createFolder({ title: 'Kids' })!;
  olive.store.setSchedule(f.id, { recur: 'weekly', days: [1], date: null, startMinute: 900, durationMinutes: 30 });
  const sid = Object.keys(olive.store.getState().schedules)[0];
  olive.store.assignSchedule(sid, 'u-sam');
  olive.store.setSchedule(f.id, { recur: 'weekly', days: [2], date: null, startMinute: 930, durationMinutes: 30 });
  assert.deepEqual(Object.values(olive.store.getState().schedules).map((x) => [x.days, x.assignedTo]), [[[2], 'u-sam']]);
});

test('a retired Undo step is known as retired (the toast says why it can’t undo)', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolder({ title: 'L' })!;
  olive.store.addToSpace([f.id], home.id);
  await ed.sync.join(await olive.sync.share(home.id), 'Ed');
  const b = olive.store.addBlock(f.id, 'text')!;
  const mark = olive.store.undoMark();
  assert.equal(olive.store.undoRetired(mark), false);
  await olive.sync.now();
  await ed.sync.now();
  ed.store.updateBlock(b.id, { body: 'Ed’s' });
  await ed.sync.now();
  await olive.sync.now();
  assert.equal(olive.store.undoRetired(mark), true);
});

// ── Whole-Budge sync (AI station part 1): turn on, keep up, turn off ─────────────────────────────────────────────

const syncState = (s: Store) => JSON.parse(s.getState().kv['sync.v1'] ?? '{"spaces":{}}') as { spaces: Record<string, { server: string; personal?: true }>; sharing?: { space: string } };
const spaceNamed = (s: Store, name: string) => Object.values(s.getState().spaces).find((x) => x.name === name)!;
const serverOf = (s: Store, phoneId: string) => syncState(s).spaces[phoneId]?.server;
const livePlacements = (srv: FakeServer, folder: string) => [...srv.placements.values()].filter((p) => p.folder_id === folder && p.deleted_at === null).map((p) => String(p.space_id)).sort();
/** One live copy of each idea on the server. (A move leaves its lines' old copies behind, as with shared Spaces.) */
const everyLiveOnce = (srv: FakeServer) => {
  const ids = [...srv.rows.folders.values()].filter((r) => r.deleted_at === null).map((r) => String(r.id));
  assert.equal(new Set(ids).size, ids.length, 'one live copy of each idea');
};

/** Phone A: Spaces Work and Home, an idea in both, one only in Home, one in none (with a time and a check-in). */
function wholeSetup(srv: FakeServer, opts: Parameters<typeof phone>[3] = {}, remote?: Remote) {
  const a = phone(srv, 'u-a', remote ?? srv.remote('u-a'), opts);
  const work = a.store.createSpace('Work', '#111111')!;
  const home = a.store.createSpace('Home', '#222222')!;
  const both = a.store.createFolderWith({ title: 'Both', lines: [{ kind: 'text', body: 'in both' }], spaceIds: [work.id, home.id] }, 'Made')!;
  const homeOnly = a.store.createFolderWith({ title: 'Home only', lines: [{ kind: 'check', body: 'mop' }], spaceIds: [home.id] }, 'Made')!;
  const loose = a.store.createFolderWith({ title: 'Loose', lines: [{ kind: 'text', body: 'in none' }], spaceIds: [] }, 'Made')!;
  a.store.setSchedule(loose.id, { recur: 'weekly', days: [1], date: null, startMinute: 600, durationMinutes: 60 });
  const sid = Object.keys(a.store.getState().schedules)[0];
  const blk = { id: `${sid}@2026-12-14`, goalId: loose.id, scheduleId: sid, date: '2026-12-14', startMinute: 600, durationMinutes: 60, origin: 'user', status: 'pending', completedAt: null };
  assert.ok(a.store.checkIn(blk as never, 'done'));
  return { a, work, home, both, homeOnly, loose, sid };
}

test('whole: turning on sends everything — 2 personal Spaces, 1 unsorted, every row, a placement per link; a backup first', async () => {
  const srv = new FakeServer();
  let backups = 0;
  let a!: { store: Store; sync: Sync };
  const w = wholeSetup(srv, {
    backup: () => {
      backups++;
      assert.equal(wholeOn(a.store.getState().kv), false, 'before it turns on');
      assert.deepEqual(a.store.pendingPushes(10), [], 'before the first write is queued');
      assert.equal(srv.spaces.size, 0);
    },
  });
  a = w.a;
  assert.deepEqual(a.store.pendingPushes(10), [], 'off: nothing queued');
  await a.sync.enableWhole();
  await a.sync.now();
  assert.equal(backups, 1);
  assert.equal(wholeOn(a.store.getState().kv), true);
  const mine = srv.own('u-a');
  assert.equal(mine.length, 3);
  assert.deepEqual(mine.filter((s) => s.personal && !s.unsorted).map((s) => s.name).sort(), ['Home', 'Work']);
  assert.equal(mine.filter((s) => s.unsorted && s.personal).length, 1);
  const unsorted = String(mine.find((s) => s.unsorted)!.id);
  assert.deepEqual(live(srv, w.loose.id), [unsorted], 'the idea in no Space lives in unsorted');
  assert.deepEqual(live(srv, w.homeOnly.id), [serverOf(a.store, w.home.id)]);
  assert.equal(live(srv, w.both.id).length, 1);
  assert.equal(liveRows(srv, 'blocks', Object.values(a.store.getState().blocks).find((b) => b.body === 'in none')!.id).length, 1);
  assert.equal([...srv.rows.blocks.values()].filter((r) => r.deleted_at === null).length, 3);
  assert.deepEqual(liveRows(srv, 'schedules', w.sid).map((r) => r.space_id), [unsorted]);
  assert.equal([...srv.rows.occurrences.values()].filter((r) => r.deleted_at === null).length, 1);
  assert.deepEqual(livePlacements(srv, w.both.id), [serverOf(a.store, w.home.id), serverOf(a.store, w.work.id)].sort());
  assert.deepEqual(livePlacements(srv, w.loose.id), []);
  assert.deepEqual(a.store.pendingPushes(10), []);
  everyLiveOnce(srv);
});

test('whole: a fresh phone gets it all back (also one that synced with it off first); still 3 Spaces', async () => {
  const srv = new FakeServer();
  const w = wholeSetup(srv);
  await w.a.sync.enableWhole();
  const b = phone(srv, 'u-a');
  await b.sync.now(); // off on B: personal Spaces are ignored, as if not there
  assert.deepEqual(Object.keys(b.store.getState().spaces), []);
  assert.deepEqual(titles(b.store), []);
  await b.sync.enableWhole();
  await b.sync.now();
  const st = b.store.getState();
  assert.deepEqual(Object.values(st.spaces).map((s) => s.name).sort(), ['Home', 'Work']);
  assert.deepEqual(titles(b.store), ['Both', 'Home only', 'Loose']);
  assert.deepEqual([...st.folderSpaces[w.both.id]].sort(), [spaceNamed(b.store, 'Home').id, spaceNamed(b.store, 'Work').id].sort());
  assert.deepEqual(st.folderSpaces[w.homeOnly.id], [spaceNamed(b.store, 'Home').id]);
  assert.equal((st.folderSpaces[w.loose.id] ?? []).length, 0, 'the unsorted idea is in no Space');
  assert.deepEqual(Object.values(st.schedules).map((s) => [s.id, s.folderId, s.startMinute]), [[w.sid, w.loose.id, 600]]);
  assert.equal(Object.values(st.occurrences).length, 1);
  assert.deepEqual(Object.values(st.blocks).map((x) => x.body).sort(), ['in both', 'in none', 'mop']);
  assert.equal(srv.own('u-a').length, 3);
  assert.deepEqual(b.store.pendingPushes(10), []);
  everyLiveOnce(srv);
});

test('whole: keeping up — a new Space and links reach the other phone; deleting a Space deletes its server copy, no idea lost', async () => {
  const srv = new FakeServer();
  const w = wholeSetup(srv);
  const { a } = w;
  await a.sync.enableWhole();
  const b = phone(srv, 'u-a');
  await b.sync.enableWhole();

  const trip = a.store.createSpace('Trip', '#333333')!;
  const packing = a.store.createFolderWith({ title: 'Packing', lines: [], spaceIds: [trip.id] }, 'Made')!;
  a.store.addToSpace([w.loose.id], w.work.id);
  await a.sync.now();
  await b.sync.now();
  assert.equal(srv.own('u-a').length, 4);
  assert.deepEqual(b.store.getState().folderSpaces[packing.id], [spaceNamed(b.store, 'Trip').id]);
  assert.deepEqual(b.store.getState().folderSpaces[w.loose.id], [spaceNamed(b.store, 'Work').id]);

  a.store.setFolderSpaces(w.loose.id, []); // a placement tombstone
  await a.sync.now();
  await b.sync.now();
  assert.equal((b.store.getState().folderSpaces[w.loose.id] ?? []).length, 0);

  const homeServer = serverOf(a.store, w.home.id)!;
  a.store.deleteSpace(w.home.id);
  await a.sync.now();
  assert.equal(srv.spaces.has(homeServer), false, 'its server copy is gone');
  assert.equal(syncState(a.store).spaces[w.home.id], undefined);
  const unsorted = serverOf(a.store, UNSORTED)!;
  assert.deepEqual(live(srv, w.homeOnly.id), [unsorted]);
  assert.deepEqual(live(srv, w.both.id), [serverOf(a.store, w.work.id)]);
  await b.sync.now();
  assert.equal(Object.values(b.store.getState().spaces).some((s) => s.name === 'Home'), false);
  assert.deepEqual(titles(b.store), ['Both', 'Home only', 'Loose', 'Packing']);
  assert.deepEqual(b.store.getState().folderSpaces[w.both.id], [spaceNamed(b.store, 'Work').id]);
  assert.deepEqual(b.store.pendingPushes(10), []);
  everyLiveOnce(srv);
});

test('whole: an idea in a Space shared with others and a personal one stays in the shared one for them (Review Focus 2)', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const s = olive.store.createSpace('S', '#111111')!;
  const work = olive.store.createSpace('Work', '#222222')!;
  srv.n = 50; // S's server id sorts after the personal ones'
  const edS = await ed.sync.join(await olive.sync.share(s.id), 'Ed');
  srv.n = 0;
  const x = olive.store.createFolderWith({ title: 'X', lines: [{ kind: 'text', body: 'x' }], spaceIds: [s.id, work.id] }, 'Made')!;
  await olive.sync.now();
  await olive.sync.enableWhole();
  await olive.sync.now();
  await ed.sync.now();
  assert.deepEqual(live(srv, x.id), [serverOf(olive.store, s.id)]);
  assert.deepEqual(ed.store.getState().folderSpaces[x.id], [edS]);
  assert.deepEqual(titles(ed.store), ['X']);
  assert.deepEqual(livePlacements(srv, x.id), [serverOf(olive.store, s.id), serverOf(olive.store, work.id)].sort());
  everyLiveOnce(srv);
});

test('whole: a lost answer for a personal Space is found by its tag — one copy of each Space', async () => {
  const srv = new FakeServer();
  srv.lose = (f) => !!f.personal && !f.unsorted;
  const w = wholeSetup(srv);
  await w.a.sync.enableWhole(); // Work is made, but the phone never hears
  await w.a.sync.now();
  const mine = srv.own('u-a');
  assert.deepEqual(mine.map((s) => s.name).sort(), ['Home', 'Unsorted', 'Work']);
  assert.equal(serverOf(w.a.store, w.work.id), String(mine.find((s) => s.name === 'Work')!.id));
  assert.equal(live(srv, w.both.id).length, 1);
  assert.deepEqual(livePlacements(srv, w.both.id).length, 2);
  assert.deepEqual(live(srv, w.loose.id), [serverOf(w.a.store, UNSORTED)]);
  assert.deepEqual(w.a.store.pendingPushes(10), []);
  everyLiveOnce(srv);
});

test('whole: unsorted — a lost answer is adopted, and a duplicate (23505) is pulled and adopted; never by the share tag (Review Focus 3)', async () => {
  for (const how of ['lost', 'duplicate'] as const) {
    const srv = new FakeServer();
    const r = srv.remote('u-a');
    const make = r.createSpace;
    const tags: (string | undefined)[] = [];
    let a!: { store: Store; sync: Sync };
    r.createSpace = async (f) => {
      if (f.unsorted) {
        tags.push(syncState(a.store).sharing?.space);
        // Another phone of the same person turns it on just now.
        if (how === 'duplicate' && !srv.own('u-a').some((s) => s.unsorted)) await srv.remote('u-a').createSpace({ name: 'Unsorted', color: '', symbol: null, personal: true, unsorted: true });
      }
      return make(f);
    };
    if (how === 'lost') srv.lose = (f) => !!f.unsorted;
    a = wholeSetup(srv, {}, r).a;
    await a.sync.enableWhole();
    await a.sync.now();
    const un = srv.own('u-a').filter((s) => s.unsorted);
    assert.equal(un.length, 1, how);
    assert.equal(serverOf(a.store, UNSORTED), String(un[0].id), how);
    assert.ok(tags.every((t) => t !== UNSORTED), `${how}: the share tag is never the unsorted Space's`);
    assert.equal(livePlacements(srv, Object.values(a.store.getState().folders).find((f) => f.title === 'Both')!.id).length, 2);
    assert.deepEqual(live(srv, Object.values(a.store.getState().folders).find((f) => f.title === 'Loose')!.id), [String(un[0].id)], how);
    assert.equal(srv.own('u-a').length, 3, how);
    assert.deepEqual(a.store.pendingPushes(10), [], how);
    everyLiveOnce(srv);
  }
});

test('two phones turning it on at once end with one personal Space, linked on both', async () => {
  const srv = new FakeServer();
  // Each phone's first pull finds the server empty; then both make what's missing. B's unsorted Space is made first
  // (A finds it by its 23505); B's Work and Home are tried only once A has made them, so B is refused (23505) for each.
  let bUnsortedMade!: () => void;
  const bUnsorted = new Promise<void>((res) => (bUnsortedMade = res));
  let aDone!: () => void;
  const aFinished = new Promise<void>((res) => (aDone = res));
  const spacesAtFirstPull: Record<string, number> = {};
  const refusedB: string[] = [];
  const ra = srv.remote('u-a');
  const rb = srv.remote('u-a');
  const [pullA, pullB, makeA, makeB] = [ra.pull, rb.pull, ra.createSpace, rb.createSpace];
  ra.pull = async (c) => {
    spacesAtFirstPull.a ??= srv.spaces.size;
    return pullA(c);
  };
  rb.pull = async (c) => {
    spacesAtFirstPull.b ??= srv.spaces.size;
    return pullB(c);
  };
  ra.createSpace = async (f) => {
    if (f.unsorted) await bUnsorted;
    return makeA(f);
  };
  rb.createSpace = async (f) => {
    if (!f.unsorted) await aFinished;
    try {
      return await makeB(f);
    } catch (e) {
      refusedB.push(`${f.name} ${(e as { code?: string }).code}`);
      throw e;
    } finally {
      if (f.unsorted) bUnsortedMade();
    }
  };
  const w = wholeSetup(srv, {}, ra);
  const { a } = w;
  // Phone B: the same Budge, Space ids and all (A's export, imported).
  const b = phone(srv, 'u-a', rb);
  assert.deepEqual(b.store.importAll(a.store.exportAll()), { ok: true });
  assert.deepEqual(Object.keys(b.store.getState().spaces).sort(), [w.work.id, w.home.id].sort());

  await Promise.all([a.sync.enableWhole().then(aDone), b.sync.enableWhole()]);
  assert.deepEqual(spacesAtFirstPull, { a: 0, b: 0 }, 'both pulled before anything was made');
  assert.ok(refusedB.includes('Work 23505'), 'B was refused a second Work');

  const mine = srv.own('u-a');
  assert.deepEqual(mine.map((s) => s.name).sort(), ['Home', 'Unsorted', 'Work'], 'one server copy of each');
  for (const sp of [w.work, w.home]) {
    const copies = mine.filter((s) => s.client_ref === sp.id);
    assert.equal(copies.length, 1, `one server Space for ${sp.name}`);
    assert.equal(serverOf(a.store, sp.id), String(copies[0].id), `A links ${sp.name}`);
    assert.equal(serverOf(b.store, sp.id), String(copies[0].id), `B links ${sp.name}`);
  }
  assert.equal(serverOf(a.store, UNSORTED), serverOf(b.store, UNSORTED));
  // Every idea is on the server once, where it lives.
  assert.deepEqual(live(srv, w.homeOnly.id), [serverOf(a.store, w.home.id)]);
  assert.equal(live(srv, w.both.id).length, 1);
  assert.deepEqual(live(srv, w.loose.id), [serverOf(a.store, UNSORTED)]);
  assert.deepEqual(livePlacements(srv, w.both.id), [serverOf(a.store, w.home.id), serverOf(a.store, w.work.id)].sort());
  everyLiveOnce(srv);
  for (const p of [a, b]) assert.deepEqual(p.store.pendingPushes(10), []);
  // And it stays so.
  for (let i = 0; i < 2; i++) {
    await a.sync.now();
    await b.sync.now();
  }
  assert.equal(srv.own('u-a').length, 3);
  for (const p of [a, b]) {
    assert.deepEqual(titles(p.store), ['Both', 'Home only', 'Loose']);
    assert.deepEqual(Object.values(p.store.getState().spaces).map((s) => s.name).sort(), ['Home', 'Work']);
    assert.deepEqual(p.store.pendingPushes(10), []);
  }
  everyLiveOnce(srv);
});

test('whole: killed halfway through turning on — the next sync finishes it, with no duplicates (Review Focus 5)', async () => {
  for (const made of [false, true]) {
    const dir = mkdtempSync(join(tmpdir(), 'budge-whole-'));
    try {
      const file = join(dir, 'budge2.db');
      const srv = new FakeServer();
      const r = srv.remote('u-a');
      const make = r.createSpace;
      let reached!: () => void;
      const there = new Promise<void>((res) => (reached = res));
      r.createSpace = async (f) => {
        if (f.name !== 'Home') return make(f);
        if (made) await make(f); // the server made it; the app died before the answer
        reached();
        return new Promise<string>(() => {}); // never answers: the app is killed here
      };
      const w = wholeSetup(srv, { sql: openNodeSql(file) }, r);
      void w.a.sync.enableWhole();
      await there;
      // The app starts again on the same database.
      const again = phone(srv, 'u-a', srv.remote('u-a'), { sql: openNodeSql(file) });
      assert.equal(wholeOn(again.store.getState().kv), true);
      assert.ok(serverOf(again.store, w.work.id), 'Work was mapped');
      assert.equal(serverOf(again.store, w.home.id), undefined, 'Home was not');
      await again.sync.now();
      const mine = srv.own('u-a');
      assert.deepEqual(mine.map((s) => s.name).sort(), ['Home', 'Unsorted', 'Work'], made ? 'made' : 'not made');
      assert.equal(serverOf(again.store, w.home.id), String(mine.find((s) => s.name === 'Home')!.id));
      assert.deepEqual(live(srv, w.homeOnly.id), [serverOf(again.store, w.home.id)]);
      assert.deepEqual(live(srv, w.loose.id), [serverOf(again.store, UNSORTED)]);
      assert.equal(live(srv, w.both.id).length, 1);
      assert.equal(livePlacements(srv, w.both.id).length, 2);
      assert.equal(livePlacements(srv, w.homeOnly.id).length, 1);
      assert.deepEqual(again.store.pendingPushes(10), []);
      everyLiveOnce(srv);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('whole: turning off deletes the server copy in one step; everything stays on the phone; later edits send nothing', async () => {
  const srv = new FakeServer();
  const w = wholeSetup(srv);
  const { a } = w;
  await a.sync.enableWhole();
  srv.down = true;
  await assert.rejects(a.sync.disableWhole());
  assert.equal(wholeOn(a.store.getState().kv), true, 'a failure leaves it on, to try again');
  assert.equal(srv.own('u-a').length, 3);
  srv.down = false;
  await a.sync.disableWhole();
  assert.equal(srv.own('u-a').length, 0);
  assert.equal(srv.spaces.size, 0);
  for (const t of Object.values(srv.rows)) assert.equal(t.size, 0);
  assert.equal([...srv.placements.values()].filter((p) => p.owner_id === 'u-a').length, 0);
  assert.equal(wholeOn(a.store.getState().kv), false);
  assert.deepEqual(syncState(a.store).spaces, {});
  assert.deepEqual(Object.values(a.store.getState().spaces).map((s) => s.name).sort(), ['Home', 'Work']);
  assert.deepEqual(titles(a.store), ['Both', 'Home only', 'Loose']);
  assert.equal(Object.values(a.store.getState().occurrences).length, 1);
  assert.equal(Object.values(a.store.getState().schedules).length, 1);
  a.store.updateFolder(w.both.id, { title: 'Both, renamed' });
  a.store.createSpace('Later', '#444444');
  assert.deepEqual(a.store.pendingPushes(10), []);
  await a.sync.now();
  assert.equal(srv.spaces.size, 0);
});

test('whole: turned off on one phone — the other keeps everything and turns off itself (Review Focus 4)', async () => {
  const srv = new FakeServer();
  const w = wholeSetup(srv);
  await w.a.sync.enableWhole();
  const b = phone(srv, 'u-a');
  await b.sync.enableWhole();
  b.store.updateFolder(w.loose.id, { title: 'Loose, edited on B' }); // waiting when it turns off
  await w.a.sync.disableWhole();
  assert.equal(await b.sync.now(), true);
  assert.equal(wholeOn(b.store.getState().kv), false);
  assert.deepEqual(Object.values(b.store.getState().spaces).map((s) => s.name).sort(), ['Home', 'Work']);
  assert.deepEqual(titles(b.store), ['Both', 'Home only', 'Loose, edited on B']);
  assert.deepEqual(syncState(b.store).spaces, {});
  assert.deepEqual(b.store.pendingPushes(10), []);
  b.store.updateFolder(w.both.id, { title: 'B again' });
  assert.deepEqual(b.store.pendingPushes(10), []);
  await b.sync.now();
  assert.equal(srv.spaces.size, 0);
});

test('whole: turning on needs someone signed in', async () => {
  const srv = new FakeServer();
  const r = srv.remote('u-a');
  r.me = () => null;
  const a = phone(srv, 'u-a', r);
  await assert.rejects(a.sync.enableWhole(), /not signed in/);
  assert.equal(wholeOn(a.store.getState().kv), false);
});

test('whole: sharing one of your own Spaces flips its server copy — no second Space; its ideas come home to it', async () => {
  const srv = new FakeServer();
  const w = wholeSetup(srv);
  const { a } = w;
  await a.sync.enableWhole();
  const homeServer = serverOf(a.store, w.home.id);
  assert.equal(live(srv, w.both.id)[0], serverOf(a.store, w.work.id), 'Both lived in Work (lower server id)');
  const code = await a.sync.share(w.home.id);
  assert.equal(serverOf(a.store, w.home.id), homeServer, 'the same server Space');
  assert.equal(syncState(a.store).spaces[w.home.id].personal, undefined);
  assert.equal(srv.spaces.get(homeServer!)!.personal, false);
  assert.equal(srv.own('u-a').length, 3);
  assert.deepEqual(live(srv, w.both.id), [homeServer], 'an idea in a shared and a personal Space lives in the shared one');
  const ed = phone(srv, 'u-ed');
  await ed.sync.join(code, 'Ed');
  assert.deepEqual(titles(ed.store), ['Both', 'Home only']);
  everyLiveOnce(srv);
});

test('whole: sharing a Space not yet on the server makes it once, then shares it', async () => {
  const srv = new FakeServer();
  const w = wholeSetup(srv);
  await w.a.sync.enableWhole();
  const trip = w.a.store.createSpace('Trip', '#333333')!;
  const code = await w.a.sync.share(trip.id);
  assert.equal(srv.own('u-a').length, 4);
  assert.equal(srv.spaces.get(serverOf(w.a.store, trip.id)!)!.personal, false);
  assert.ok(code);
});

test('whole: invites and joins are refused for a personal Space', async () => {
  const srv = new FakeServer();
  const w = wholeSetup(srv);
  await w.a.sync.enableWhole();
  const r = srv.remote('u-a');
  await assert.rejects(r.invite(serverOf(w.a.store, w.work.id)!));
  srv.invites.set('made-by-the-database', { space: serverOf(w.a.store, w.work.id)!, used: false });
  const ed = phone(srv, 'u-ed');
  await assert.rejects(ed.sync.join('made-by-the-database', 'Ed'));
  assert.deepEqual(Object.keys(ed.store.getState().spaces), []);
});

test('whole: the owner stops sharing — the others go, the server copy stays as hers (off: today’s behaviour)', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const s = olive.store.createSpace('S', '#111111')!;
  const x = olive.store.createFolderWith({ title: 'X', lines: [], spaceIds: [s.id] }, 'Made')!;
  const edS = await ed.sync.join(await olive.sync.share(s.id), 'Ed');
  await olive.sync.enableWhole();
  await ed.sync.now();
  const sServer = serverOf(olive.store, s.id)!;
  await olive.sync.leave(s.id);
  assert.equal(srv.spaces.get(sServer)!.personal, true);
  assert.deepEqual(srv.members.filter((m) => m.space_id === sServer).map((m) => m.user_id), ['u-olive']);
  assert.equal(syncState(olive.store).spaces[s.id].personal, true);
  assert.deepEqual(live(srv, x.id), [sServer], 'still on the server, in its own Space');
  assert.equal(olive.store.getState().spaces[s.id].name, 'S');
  await ed.sync.now();
  assert.equal(ed.store.getState().spaces[edS], undefined);
  assert.deepEqual(titles(ed.store), []);
  // A later edit still syncs (it's one of hers now).
  olive.store.updateFolder(x.id, { title: 'X2' });
  await olive.sync.now();
  assert.deepEqual(liveRows(srv, 'folders', x.id).map((r) => r.title), ['X2']);
});

test('whole: writes queued for a Space deleted on another phone don’t loop — an edit goes to where the idea lives now', async () => {
  const srv = new FakeServer();
  const w = wholeSetup(srv);
  await w.a.sync.enableWhole();
  const b = phone(srv, 'u-a');
  await b.sync.enableWhole();
  b.store.updateFolder(w.homeOnly.id, { title: 'Home only, edited on B' }); // queued for Home
  w.a.store.deleteSpace(w.home.id);
  await w.a.sync.now();
  assert.equal(await b.sync.now(), true);
  assert.deepEqual(b.store.pendingPushes(10), []);
  assert.equal(await b.sync.now(), true);
  assert.equal(b.store.getState().folders[w.homeOnly.id].title, 'Home only, edited on B');
  assert.deepEqual(liveRows(srv, 'folders', w.homeOnly.id).map((r) => [r.space_id, r.title]), [[serverOf(b.store, UNSORTED), 'Home only, edited on B']]);
  await w.a.sync.now();
  assert.equal(w.a.store.getState().folders[w.homeOnly.id].title, 'Home only, edited on B');
});

test('whole: a change the server never got goes whole to the shared home, not a personal one (personal passed through)', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const s = olive.store.createSpace('S', '#111111')!;
  const work = olive.store.createSpace('Work', '#222222')!;
  srv.n = 50;
  await olive.sync.share(s.id); // srv51
  srv.n = 0; // the personal ones get lower server ids
  const x = olive.store.createFolderWith({ title: 'X', lines: [], spaceIds: [s.id, work.id] }, 'Made')!;
  await olive.sync.enableWhole();
  const sServer = serverOf(olive.store, s.id)!;
  assert.deepEqual(live(srv, x.id), [sServer]);
  srv.rows.folders.delete(`${sServer}|${x.id}`); // the server lost it
  olive.store.applyRemote([], { [HOMES_KEY]: '{}' }); // and the phone has no home on record
  olive.store.updateFolder(x.id, { title: 'X2' });
  await olive.sync.now();
  assert.deepEqual(liveRows(srv, 'folders', x.id).map((r) => [r.space_id, r.title]), [[sServer, 'X2']]);
});

test('whole: the switch is its own key, on or off', () => {
  assert.equal(WHOLE_KEY, 'sync.whole');
  assert.equal(wholeOn({}), false);
  assert.equal(wholeOn({ [WHOLE_KEY]: 'on' }), true);
  assert.equal(wholeOn({ [WHOLE_KEY]: 'off' }), false);
});

test('whole: leaving a Space someone else shared — an idea of theirs I also keep in my own Space stays in my server copy', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const s = olive.store.createSpace('S', '#111111')!;
  const x = olive.store.createFolderWith({ title: 'X', lines: [{ kind: 'text', body: 'olive’s line' }], spaceIds: [s.id] }, 'Made')!;
  const edS = await ed.sync.join(await olive.sync.share(s.id), 'Ed');
  const mine = ed.store.createSpace('Ed work', '#222222')!;
  ed.store.addToSpace([x.id], mine.id);
  await ed.sync.enableWhole();
  await ed.sync.leave(edS);
  assert.deepEqual(ed.store.getState().folderSpaces[x.id], [mine.id], 'still in his own Space');
  assert.ok(live(srv, x.id).includes(serverOf(ed.store, mine.id)), 'and in his server copy');
  const edPad = phone(srv, 'u-ed');
  await edPad.sync.enableWhole();
  assert.deepEqual(titles(edPad.store), ['X']);
  assert.deepEqual(Object.values(edPad.store.getState().blocks).map((b) => b.body), ['olive’s line']);
});

// ── Each once a way to lose something, or to leave it on the server ─────────────────────────────────────────────

test('whole: a Space that fails to be made (an error, not a crash) — its ideas still go up on the next sync', async () => {
  const srv = new FakeServer();
  const r = srv.remote('u-a');
  const make = r.createSpace;
  let fail = true;
  r.createSpace = async (f) => {
    if (f.name === 'Home' && fail) {
      fail = false;
      throw new Error('offline');
    }
    return make(f);
  };
  const w = wholeSetup(srv, {}, r);
  await w.a.sync.enableWhole();
  await w.a.sync.now();
  assert.deepEqual(w.a.store.pendingPushes(10), []);
  assert.equal(live(srv, w.both.id).length, 1, 'the idea in Work and Home is on the server');
  const c = phone(srv, 'u-a');
  await c.sync.enableWhole();
  assert.deepEqual(titles(c.store), ['Both', 'Home only', 'Loose']);
  assert.deepEqual(Object.values(c.store.getState().blocks).map((b) => b.body).sort(), ['in both', 'in none', 'mop']);
  everyLiveOnce(srv);
});

test('whole: turned off and on again elsewhere — this phone keeps its own Spaces and ideas, and goes off', async () => {
  const srv = new FakeServer();
  const w = wholeSetup(srv);
  await w.a.sync.enableWhole();
  const b = phone(srv, 'u-a');
  await b.sync.enableWhole();
  const garden = b.store.createSpace('Garden', '#333333')!;
  const seeds = b.store.createFolderWith({ title: 'Seeds', lines: [{ kind: 'text', body: 'tomatoes' }], spaceIds: [garden.id] }, 'Made')!;
  await b.sync.now();
  await w.a.sync.disableWhole();
  await w.a.sync.enableWhole(); // a new unsorted Space
  const aServer = srv.own('u-a').length;
  assert.ok(aServer >= 3);
  assert.equal(await b.sync.now(), true);
  assert.equal(wholeOn(b.store.getState().kv), false);
  assert.deepEqual(b.store.getState().folderSpaces[seeds.id], [garden.id]);
  assert.deepEqual(Object.values(b.store.getState().spaces).map((s) => s.name).sort(), ['Garden', 'Home', 'Work']);
  assert.deepEqual(titles(b.store), ['Both', 'Home only', 'Loose', 'Seeds']);
  assert.equal(srv.own('u-a').length, aServer, 'A’s new server copy is left alone');
});

test('whole: a stray Space made in a race with turning off is swept; a failed sweep is retried until it’s on again', async () => {
  for (const sweepFails of [false, true]) {
    const srv = new FakeServer();
    const w = wholeSetup(srv);
    await w.a.sync.enableWhole();
    const r = srv.remote('u-a');
    const pull = r.pull;
    let race = false;
    r.pull = async (c) => {
      const p = await pull(c);
      if (race) {
        race = false;
        await w.a.sync.disableWhole(); // A's turn-off commits just after B's pull
      }
      return p;
    };
    const dis = r.disableWhole;
    let fails = sweepFails ? 1 : 0;
    let sweeps = 0;
    r.disableWhole = async () => {
      sweeps++;
      if (fails-- > 0) throw new Error('offline');
      return dis();
    };
    const b = phone(srv, 'u-a', r);
    await b.sync.enableWhole();
    const trip = b.store.createSpace('Trip', '#333333')!;
    b.store.createFolderWith({ title: 'Passport', lines: [{ kind: 'text', body: 'renew' }], spaceIds: [trip.id] }, 'Made');
    race = true;
    await b.sync.now(); // B makes Trip and sends Passport after A's turn-off
    assert.ok(srv.own('u-a').some((s) => s.name === 'Trip'), 'the stray is there');
    await b.sync.now(); // B sees unsorted gone
    assert.equal(wholeOn(b.store.getState().kv), false);
    assert.equal(sweeps, 1);
    if (sweepFails) {
      assert.ok(srv.own('u-a').some((s) => s.name === 'Trip'), 'the sweep failed');
      await b.sync.now();
      assert.equal(sweeps, 2, 'retried');
      await b.sync.now();
      assert.equal(sweeps, 2, 'once it worked, not again');
    }
    assert.equal(srv.own('u-a').length, 0, sweepFails ? 'swept on retry' : 'swept');
    assert.deepEqual([...srv.rows.folders.values()].filter((x) => x.title === 'Passport'), []);
    assert.deepEqual(titles(b.store), ['Both', 'Home only', 'Loose', 'Passport']);
  }
});

test('whole: a failed sweep is never retried once the person has turned it on again elsewhere', async () => {
  const srv = new FakeServer();
  const w = wholeSetup(srv);
  await w.a.sync.enableWhole();
  const r = srv.remote('u-a');
  let sweeps = 0;
  r.disableWhole = async () => {
    sweeps++;
    throw new Error('offline');
  };
  const b = phone(srv, 'u-a', r);
  await b.sync.enableWhole();
  await w.a.sync.disableWhole();
  await b.sync.now();
  assert.equal(sweeps, 1);
  await w.a.sync.enableWhole(); // on again, from A
  const mine = srv.own('u-a').length;
  await b.sync.now();
  await b.sync.now();
  assert.equal(sweeps, 1);
  assert.equal(srv.own('u-a').length, mine);
});

test('whole: a fresh phone after a move gets the current line, and a line deleted after the move stays deleted — either server order', async () => {
  for (const reverse of [false, true]) {
    const srv = new FakeServer();
    const w = wholeSetup(srv);
    await w.a.sync.enableWhole();
    w.a.store.addToSpace([w.loose.id], w.work.id); // unsorted → Work
    w.a.store.addToSpace([w.homeOnly.id], w.work.id); // Home stays its home; Work sorts first? either way, a move or not
    await w.a.sync.now();
    const line = Object.values(w.a.store.getState().blocks).find((x) => x.body === 'in none')!;
    w.a.store.updateBlock(line.id, { body: 'edited after the move' });
    const extra = w.a.store.addBlock(w.loose.id, 'text')!;
    w.a.store.updateBlock(extra.id, { body: 'to delete' });
    await w.a.sync.now();
    w.a.store.setFolderSpaces(w.loose.id, []); // back to unsorted…
    await w.a.sync.now();
    w.a.store.setFolderSpaces(w.loose.id, [w.work.id]); // …and into Work again
    w.a.store.deleteBlock(extra.id);
    await w.a.sync.now();
    const r = srv.remote('u-a');
    const pull = r.pull;
    r.pull = async (c) => {
      const p = await pull(c);
      if (reverse) for (const t of ['blocks', 'schedules', 'occurrences'] as const) p[t].reverse();
      return p;
    };
    const c = phone(srv, 'u-a', r);
    await c.sync.enableWhole();
    assert.equal(c.store.getState().blocks[line.id]?.body, 'edited after the move', reverse ? 'reversed' : 'as stored');
    assert.equal(c.store.getState().blocks[extra.id], undefined, 'the deleted line stays deleted');
    assert.equal(Object.values(c.store.getState().schedules).length, 1);
    assert.equal(Object.values(c.store.getState().occurrences).length, 1);
    // And the phone that moved it still has its own lines.
    assert.equal(w.a.store.getState().blocks[line.id]?.body, 'edited after the move');
    await w.a.sync.now();
    assert.equal(w.a.store.getState().blocks[line.id]?.body, 'edited after the move');
  }
});

test('whole off: sharing a Space left over as personal shares it as today (no flip of the old server copy)', async () => {
  const srv = new FakeServer();
  const w = wholeSetup(srv);
  await w.a.sync.enableWhole();
  const old = serverOf(w.a.store, w.work.id)!;
  w.a.store.applyRemote([], { [WHOLE_KEY]: 'off' }); // off, with the entries left (as after an import)
  const n = srv.spaces.size;
  await w.a.sync.share(w.work.id);
  assert.equal(srv.spaces.get(old)!.personal, true, 'the old server copy isn’t touched');
  assert.equal(srv.spaces.size, n + 1);
  const now = serverOf(w.a.store, w.work.id)!;
  assert.notEqual(now, old);
  assert.equal(srv.spaces.get(now)!.personal, false);
});

test('whole off: placements left in the queue are never sent', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const s = olive.store.createSpace('S', '#111111')!;
  const x = olive.store.createFolderWith({ title: 'X', lines: [], spaceIds: [s.id] }, 'Made')!;
  await olive.sync.share(s.id);
  await olive.sync.enableWhole();
  await olive.sync.disableWhole();
  olive.store.queuePushes([{ kind: 'whole', table: 'placements', id: x.id, spaceId: s.id, row: { folder_id: x.id } }]);
  await olive.sync.now();
  assert.deepEqual([...srv.placements.values()].filter((p) => p.owner_id === 'u-olive'), []);
  assert.deepEqual(olive.store.pendingPushes(10), []);
});

test('whole: a Space deleted here but shared meanwhile from my other phone is never deleted on the server', async () => {
  const srv = new FakeServer();
  const w = wholeSetup(srv);
  await w.a.sync.enableWhole();
  const b = phone(srv, 'u-a');
  await b.sync.enableWhole();
  const workServer = serverOf(w.a.store, w.work.id)!;
  w.a.store.deleteSpace(w.work.id); // not synced yet
  const code = await b.sync.share(spaceNamed(b.store, 'Work').id);
  const ed = phone(srv, 'u-ed');
  await ed.sync.join(code, 'Ed');
  await w.a.sync.now();
  await w.a.sync.now();
  assert.ok(srv.spaces.has(workServer), 'still on the server');
  assert.equal(srv.spaces.get(workServer)!.personal, false);
  assert.ok(srv.members.some((m) => m.space_id === workServer && m.user_id === 'u-ed'), 'Ed still has it');
  await ed.sync.now();
  assert.ok(Object.values(ed.store.getState().spaces).some((s) => s.name === 'Work'));
});

// ── Ideas someone else moves, takes out or deletes, that I keep ──────────────────────────────────────────────────

test('whole: a Space that failed to be made and is then deleted (or left) — its ideas still go up; its to-do is dropped', async () => {
  for (const variant of ['delete', 'unlink'] as const) {
    const srv = new FakeServer();
    const r = srv.remote('u-a');
    const make = r.createSpace;
    let fail = true;
    r.createSpace = async (f) => {
      if (f.name === 'Home' && fail) {
        fail = false;
        throw new Error('offline');
      }
      return make(f);
    };
    const w = wholeSetup(srv, {}, r);
    await w.a.sync.enableWhole();
    if (variant === 'unlink') w.a.store.setFolderSpaces(w.both.id, [w.work.id]);
    else w.a.store.deleteSpace(w.home.id);
    await w.a.sync.now();
    await w.a.sync.now();
    assert.equal(live(srv, w.both.id).length, 1, `${variant}: Both is on the server`);
    assert.equal(live(srv, w.homeOnly.id).length, 1, `${variant}: Home only is on the server`);
    assert.equal(w.a.store.getState().kv['sync.whole.todo'], '[]', variant);
    assert.deepEqual(w.a.store.pendingPushes(10), []);
    const c = phone(srv, 'u-a');
    await c.sync.enableWhole();
    assert.deepEqual(titles(c.store), ['Both', 'Home only', 'Loose'], variant);
    assert.deepEqual(Object.values(c.store.getState().blocks).map((b) => b.body).sort(), ['in both', 'in none', 'mop'], variant);
    everyLiveOnce(srv);
  }
});

test('someone moves an idea I also keep in my own Space to a Space I’m not in — I keep it, with its lines', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const s1 = olive.store.createSpace('S1', '#111111')!;
  const s2 = olive.store.createSpace('S2', '#222222')!;
  const x = olive.store.createFolderWith({ title: 'X', lines: [{ kind: 'text', body: 'olive line' }], spaceIds: [s1.id] }, 'Made')!;
  await olive.sync.share(s2.id);
  await ed.sync.join(await olive.sync.share(s1.id), 'Ed');
  const mine = ed.store.createSpace('Mine', '#333333')!;
  ed.store.addToSpace([x.id], mine.id);
  olive.store.setFolderSpaces(x.id, [s2.id]);
  await olive.sync.now();
  await ed.sync.now();
  assert.deepEqual(ed.store.getState().folderSpaces[x.id], [mine.id]);
  assert.deepEqual(Object.values(ed.store.getState().blocks).map((b) => b.body), ['olive line']);
});

test('the owner (whole on) takes an idea out of the shared Space; Ed kept it in his own — he keeps its lines, and with whole on so does his server copy', async () => {
  for (const edWhole of [false, true]) {
    const srv = new FakeServer();
    const olive = phone(srv, 'u-olive');
    const ed = phone(srv, 'u-ed');
    const s1 = olive.store.createSpace('S1', '#111111')!;
    const x = olive.store.createFolderWith({ title: 'X', lines: [{ kind: 'text', body: 'olive line' }], spaceIds: [s1.id] }, 'Made')!;
    const edS1 = await ed.sync.join(await olive.sync.share(s1.id), 'Ed');
    await olive.sync.enableWhole();
    const mine = ed.store.createSpace('Mine', '#333333')!;
    ed.store.addToSpace([x.id], mine.id);
    if (edWhole) await ed.sync.enableWhole();
    olive.store.setFolderSpaces(x.id, []); // to her unsorted: a move
    await olive.sync.now();
    await ed.sync.now();
    await ed.sync.now();
    const tag = edWhole ? 'Ed on' : 'Ed off';
    assert.deepEqual(ed.store.getState().folderSpaces[x.id], [mine.id], tag);
    assert.deepEqual(Object.values(ed.store.getState().blocks).map((b) => b.body), ['olive line'], tag);
    if (!edWhole) continue;
    assert.ok(live(srv, x.id).includes(serverOf(ed.store, mine.id)!), 'in Ed’s server copy, in Mine');
    const pad = phone(srv, 'u-ed');
    await pad.sync.enableWhole();
    const padMine = Object.values(pad.store.getState().spaces).find((s) => s.name === 'Mine')!;
    assert.deepEqual(pad.store.getState().folderSpaces[x.id], [padMine.id], 'a fresh phone: in Mine, not back in S1');
    assert.deepEqual(Object.values(pad.store.getState().blocks).filter((b) => b.folderId === x.id).map((b) => b.body), ['olive line']);
    assert.ok(pad.store.getState().spaces[edS1], 'still in S1 itself');
  }
});

// ── Revived ideas, kept copies, and a line deleted before a move ────────────────────────────────────────────────

test('someone deletes an idea while my edit to its line is still unsent — it comes back in its Space only, and my delete later takes it for good', async () => {
  for (const inMine of [true, false]) {
    const tag = inMine ? 'also in Mine' : 'only in S1';
    const srv = new FakeServer();
    const olive = phone(srv, 'u-olive');
    const ed = phone(srv, 'u-ed');
    const s1 = olive.store.createSpace('S1', '#111111')!;
    const x = olive.store.createFolderWith({ title: 'X', lines: [{ kind: 'text', body: 'olive line' }], spaceIds: [s1.id] }, 'Made')!;
    const edS1 = await ed.sync.join(await olive.sync.share(s1.id), 'Ed');
    const mine = ed.store.createSpace('Mine', '#333333')!;
    if (inMine) ed.store.addToSpace([x.id], mine.id);
    await ed.sync.enableWhole();
    await ed.sync.now();
    const s1Server = serverOf(ed.store, edS1)!;
    assert.deepEqual(live(srv, x.id), [s1Server], tag);
    const line = Object.values(ed.store.getState().blocks)[0];
    ed.store.updateBlock(line.id, { body: 'ed edit' }); // not sent yet
    olive.store.deleteFolder(x.id);
    await olive.sync.now();
    await ed.sync.now();
    await ed.sync.now();
    assert.deepEqual(live(srv, x.id), [s1Server], `${tag}: back in S1, nowhere else`);
    assert.deepEqual([...ed.store.getState().folderSpaces[x.id]].sort(), (inMine ? [edS1, mine.id] : [edS1]).sort(), tag);
    assert.deepEqual(livePlacements(srv, x.id), inMine ? [s1Server, serverOf(ed.store, mine.id)!].sort() : [s1Server], tag);
    ed.store.deleteFolder(x.id);
    await ed.sync.now();
    await ed.sync.now();
    assert.deepEqual(live(srv, x.id), [], `${tag}: deleted everywhere`);
    const pad = phone(srv, 'u-ed');
    await pad.sync.enableWhole();
    assert.equal(pad.store.getState().folders[x.id], undefined, `${tag}: a fresh phone doesn’t bring it back`);
  }
});

test('an idea deleted from its Space that I kept in a Space I share with someone else goes to my own copy — never to them', async () => {
  for (const withMine of [false, true]) {
    const tag = withMine ? 'also in Mine' : 'only in S3';
    const srv = new FakeServer();
    const olive = phone(srv, 'u-olive');
    const ed = phone(srv, 'u-ed');
    const pat = phone(srv, 'u-pat');
    const s1 = olive.store.createSpace('S1', '#111111')!;
    const x = olive.store.createFolderWith({ title: 'X', lines: [{ kind: 'text', body: 'olive line' }], spaceIds: [s1.id] }, 'Made')!;
    await ed.sync.join(await olive.sync.share(s1.id), 'Ed');
    const s3 = ed.store.createSpace('S3', '#333333')!;
    await pat.sync.join(await ed.sync.share(s3.id), 'Pat');
    ed.store.addToSpace([x.id], s3.id);
    const mine = withMine ? ed.store.createSpace('Mine', '#444444')! : null;
    if (mine) ed.store.addToSpace([x.id], mine.id);
    await ed.sync.enableWhole();
    await ed.sync.now();
    await pat.sync.now();
    assert.equal(pat.store.getState().folders[x.id], undefined, `${tag}: Pat never had it`);
    olive.store.deleteFolder(x.id);
    await olive.sync.now();
    for (let i = 0; i < 3; i++) await ed.sync.now();
    await pat.sync.now();
    assert.equal(pat.store.getState().folders[x.id], undefined, `${tag}: Pat doesn’t get it`);
    const own = mine ? serverOf(ed.store, mine.id)! : serverOf(ed.store, UNSORTED)!;
    assert.deepEqual(live(srv, x.id), [own], `${tag}: in Ed’s own copy`);
    assert.deepEqual(Object.values(ed.store.getState().blocks).map((b) => b.body), ['olive line'], tag);
    // Ed edits it: it stays his (sent where it is, not to S3).
    ed.store.updateFolder(x.id, { title: 'X mine' });
    const line = Object.values(ed.store.getState().blocks)[0];
    ed.store.updateBlock(line.id, { body: 'ed line' });
    await ed.sync.now();
    await ed.sync.now();
    await pat.sync.now();
    assert.equal(pat.store.getState().folders[x.id], undefined, `${tag}: still not Pat’s after Ed edits it`);
    assert.deepEqual(live(srv, x.id), [own], `${tag}: one copy`);
    const pad = phone(srv, 'u-ed');
    await pad.sync.enableWhole();
    assert.equal(pad.store.getState().folders[x.id]?.title, 'X mine', tag);
    assert.deepEqual(Object.values(pad.store.getState().blocks).filter((b) => b.folderId === x.id).map((b) => b.body), ['ed line'], tag);
    // Deleting it takes it for good.
    ed.store.deleteFolder(x.id);
    await ed.sync.now();
    await ed.sync.now();
    assert.deepEqual(live(srv, x.id), [], tag);
    const pad2 = phone(srv, 'u-ed');
    await pad2.sync.enableWhole();
    assert.equal(pad2.store.getState().folders[x.id], undefined, tag);
    everyLiveOnce(srv);
  }
});

test('one phone deletes a line, then moves its idea; my other phone follows the move without the line', async () => {
  for (const sameSync of [true, false]) {
    const tag = sameSync ? 'one sync' : 'two syncs';
    const srv = new FakeServer();
    const w = wholeSetup(srv);
    w.a.store.addBlock(w.homeOnly.id, 'text');
    const kept = Object.values(w.a.store.getState().blocks).find((x) => x.folderId === w.homeOnly.id && x.body !== 'mop')!;
    w.a.store.updateBlock(kept.id, { body: 'kept' });
    await w.a.sync.enableWhole();
    await w.a.sync.now();
    const b = phone(srv, 'u-a');
    await b.sync.enableWhole();
    const mop = Object.values(w.a.store.getState().blocks).find((x) => x.body === 'mop')!;
    assert.ok(b.store.getState().blocks[mop.id], tag);
    w.a.store.deleteBlock(mop.id);
    if (!sameSync) await w.a.sync.now();
    w.a.store.setFolderSpaces(w.homeOnly.id, [w.work.id]);
    await w.a.sync.now();
    await b.sync.now();
    await b.sync.now();
    const bWork = Object.values(b.store.getState().spaces).find((s) => s.name === 'Work')!;
    assert.deepEqual(b.store.getState().folderSpaces[w.homeOnly.id], [bWork.id], tag);
    assert.equal(b.store.getState().blocks[mop.id], undefined, `${tag}: the deleted line is gone`);
    assert.equal(b.store.getState().blocks[kept.id]?.body, 'kept', `${tag}: the other line came along`);
  }
});

test('an idea revived by my unsent edit goes back where it lived — never to a Space I share with someone else', async () => {
  // Its home was Olive's S1; it's also in Ed's S3 (shared with Pat first, so S3 has the lower server id).
  {
    const srv = new FakeServer();
    const olive = phone(srv, 'u-olive');
    const ed = phone(srv, 'u-ed');
    const pat = phone(srv, 'u-pat');
    const s3 = ed.store.createSpace('S3', '#333333')!;
    await pat.sync.join(await ed.sync.share(s3.id), 'Pat');
    const s1 = olive.store.createSpace('S1', '#111111')!;
    const x = olive.store.createFolderWith({ title: 'X', lines: [{ kind: 'text', body: 'olive line' }], spaceIds: [s1.id] }, 'Made')!;
    const edS1 = await ed.sync.join(await olive.sync.share(s1.id), 'Ed');
    assert.ok(serverOf(ed.store, s3.id)! < serverOf(ed.store, edS1)!);
    ed.store.addToSpace([x.id], s3.id);
    await ed.sync.enableWhole();
    await ed.sync.now();
    const line = Object.values(ed.store.getState().blocks)[0];
    ed.store.updateBlock(line.id, { body: 'ed edit' }); // not sent yet
    olive.store.deleteFolder(x.id);
    await olive.sync.now();
    await ed.sync.now();
    await ed.sync.now();
    await pat.sync.now();
    assert.deepEqual(live(srv, x.id), [serverOf(ed.store, edS1)!], 'back in S1');
    assert.equal(pat.store.getState().folders[x.id], undefined, 'not Pat’s');
  }
  // Its home is Ed's unsorted (kept after Olive deleted it), and it's in his S3: his other phone deletes it while
  // this one has an edit waiting.
  {
    const srv = new FakeServer();
    const olive = phone(srv, 'u-olive');
    const ed = phone(srv, 'u-ed');
    const pat = phone(srv, 'u-pat');
    const s1 = olive.store.createSpace('S1', '#111111')!;
    const x = olive.store.createFolderWith({ title: 'X', lines: [{ kind: 'text', body: 'olive line' }], spaceIds: [s1.id] }, 'Made')!;
    await ed.sync.join(await olive.sync.share(s1.id), 'Ed');
    const s3 = ed.store.createSpace('S3', '#333333')!;
    await pat.sync.join(await ed.sync.share(s3.id), 'Pat');
    ed.store.addToSpace([x.id], s3.id);
    await ed.sync.enableWhole();
    await ed.sync.now();
    olive.store.deleteFolder(x.id);
    await olive.sync.now();
    await ed.sync.now();
    await ed.sync.now();
    const unsorted = serverOf(ed.store, UNSORTED)!;
    assert.deepEqual(live(srv, x.id), [unsorted]);
    const pad = phone(srv, 'u-ed');
    await pad.sync.enableWhole();
    const line = Object.values(ed.store.getState().blocks)[0];
    ed.store.updateBlock(line.id, { body: 'ed edit' }); // not sent yet
    pad.store.deleteFolder(x.id);
    await pad.sync.now();
    await ed.sync.now();
    await ed.sync.now();
    await pat.sync.now();
    assert.deepEqual(live(srv, x.id), [unsorted], 'back in Ed’s unsorted');
    assert.equal(pat.store.getState().folders[x.id], undefined, 'not Pat’s');
  }
});

// ── My own deletes stay deletes; a Space that goes ──────────────────────────────────────────────────────────────

test('my own delete of an idea in two of my Spaces (or held in my own copy and shown in a shared one) stays a delete on my other phone', async () => {
  // In Work (its home) and Home (a placement).
  {
    const srv = new FakeServer();
    const w = wholeSetup(srv);
    await w.a.sync.enableWhole();
    await w.a.sync.now();
    const b = phone(srv, 'u-a');
    await b.sync.enableWhole();
    assert.ok(b.store.getState().folders[w.both.id]);
    w.a.store.deleteFolder(w.both.id);
    await w.a.sync.now();
    await b.sync.now();
    await b.sync.now();
    await w.a.sync.now();
    assert.equal(b.store.getState().folders[w.both.id], undefined, 'two Spaces: gone from B');
    assert.equal(w.a.store.getState().folders[w.both.id], undefined, 'two Spaces: not back on A');
    assert.deepEqual(live(srv, w.both.id), [], 'two Spaces: live nowhere');
    assert.deepEqual(livePlacements(srv, w.both.id), []);
    const c = phone(srv, 'u-a');
    await c.sync.enableWhole();
    assert.equal(c.store.getState().folders[w.both.id], undefined, 'two Spaces: a fresh phone doesn’t have it');
  }
  // Held in Ed's unsorted after Olive deleted it, shown in his S3 (shared with Pat); Ed deletes it on one phone.
  {
    const srv = new FakeServer();
    const olive = phone(srv, 'u-olive');
    const ed = phone(srv, 'u-ed');
    const pat = phone(srv, 'u-pat');
    const s1 = olive.store.createSpace('S1', '#111111')!;
    const x = olive.store.createFolderWith({ title: 'X', lines: [{ kind: 'text', body: 'olive line' }], spaceIds: [s1.id] }, 'Made')!;
    await ed.sync.join(await olive.sync.share(s1.id), 'Ed');
    const s3 = ed.store.createSpace('S3', '#333333')!;
    await pat.sync.join(await ed.sync.share(s3.id), 'Pat');
    ed.store.addToSpace([x.id], s3.id);
    await ed.sync.enableWhole();
    await ed.sync.now();
    olive.store.deleteFolder(x.id);
    await olive.sync.now();
    await ed.sync.now();
    await ed.sync.now();
    assert.deepEqual(live(srv, x.id), [serverOf(ed.store, UNSORTED)!], 'held in Ed’s unsorted');
    const pad = phone(srv, 'u-ed');
    await pad.sync.enableWhole();
    assert.ok(pad.store.getState().folders[x.id]);
    ed.store.deleteFolder(x.id);
    await ed.sync.now();
    await ed.sync.now();
    await pad.sync.now();
    await pad.sync.now();
    await ed.sync.now();
    await pat.sync.now();
    assert.equal(pad.store.getState().folders[x.id], undefined, 'held: gone from the other phone');
    assert.equal(ed.store.getState().folders[x.id], undefined, 'held: not back');
    assert.equal(pat.store.getState().folders[x.id], undefined, 'held: never Pat’s');
    assert.deepEqual(live(srv, x.id), [], 'held: live nowhere');
    assert.deepEqual(livePlacements(srv, x.id), []);
  }
});

test('Olive deletes her idea in a shared Space and her own Work — her other phone doesn’t bring it back', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const s = olive.store.createSpace('S', '#111111')!;
  const work = olive.store.createSpace('Work', '#222222')!;
  const x = olive.store.createFolderWith({ title: 'X', lines: [{ kind: 'text', body: 'l' }], spaceIds: [s.id, work.id] }, 'Made')!;
  await ed.sync.join(await olive.sync.share(s.id), 'Ed');
  await olive.sync.enableWhole();
  await olive.sync.now();
  const ob = phone(srv, 'u-olive');
  await ob.sync.enableWhole();
  assert.ok(ob.store.getState().folders[x.id]);
  olive.store.deleteFolder(x.id);
  await olive.sync.now();
  await ob.sync.now();
  await ob.sync.now();
  await olive.sync.now();
  await ed.sync.now();
  assert.equal(ob.store.getState().folders[x.id], undefined, 'gone from her other phone');
  assert.equal(olive.store.getState().folders[x.id], undefined, 'not back on hers');
  assert.equal(ed.store.getState().folders[x.id], undefined, 'gone for Ed');
  assert.deepEqual(live(srv, x.id), []);
  assert.deepEqual(livePlacements(srv, x.id), []);
});

test('Olive deletes S1 (or removes Ed) — the idea Ed kept in his S3 shared with Pat goes to his own copy, never to Pat', async () => {
  for (const how of ['deleted', 'removed'] as const) for (const withMine of [false, true]) {
    const tag = `${how}, ${withMine ? 'also in Mine' : 'only in S3'}`;
    const srv = new FakeServer();
    const olive = phone(srv, 'u-olive');
    const ed = phone(srv, 'u-ed');
    const pat = phone(srv, 'u-pat');
    const s1 = olive.store.createSpace('S1', '#111111')!;
    const x = olive.store.createFolderWith({ title: 'X', lines: [{ kind: 'text', body: 'olive line' }], spaceIds: [s1.id] }, 'Made')!;
    const edS1 = await ed.sync.join(await olive.sync.share(s1.id), 'Ed');
    const s3 = ed.store.createSpace('S3', '#333333')!;
    await pat.sync.join(await ed.sync.share(s3.id), 'Pat');
    ed.store.addToSpace([x.id], s3.id);
    const mine = withMine ? ed.store.createSpace('Mine', '#444444')! : null;
    if (mine) ed.store.addToSpace([x.id], mine.id);
    await ed.sync.enableWhole();
    await ed.sync.now();
    await ed.sync.now();
    await pat.sync.now();
    const s1srv = serverOf(ed.store, edS1)!;
    if (how === 'deleted') srv.drop(s1srv);
    else srv.unmember(s1srv, 'u-ed');
    for (let i = 0; i < 3; i++) await ed.sync.now();
    await pat.sync.now();
    assert.equal(pat.store.getState().folders[x.id], undefined, `${tag}: Pat doesn’t get it`);
    assert.deepEqual([...ed.store.getState().folderSpaces[x.id]].sort(), [s3.id, ...(mine ? [mine.id] : [])].sort(), `${tag}: Ed keeps it where it was`);
    const own = mine ? serverOf(ed.store, mine.id)! : serverOf(ed.store, UNSORTED)!;
    assert.deepEqual(live(srv, x.id).sort(), [...(how === 'removed' ? [s1srv] : []), own].sort(), `${tag}: in Ed’s own copy (and Olive’s, still hers)`);
    const pad = phone(srv, 'u-ed');
    await pad.sync.enableWhole();
    assert.deepEqual(Object.values(pad.store.getState().blocks).filter((b) => b.folderId === x.id).map((b) => b.body), ['olive line'], `${tag}: a fresh phone has it, with its line`);
  }
});

test('an idea of mine that lives in my S3 and is also shown in Olive’s S1 stays where it lives when S1 goes', async () => {
  for (const how of ['deleted', 'removed'] as const) {
    const srv = new FakeServer();
    const olive = phone(srv, 'u-olive');
    const ed = phone(srv, 'u-ed');
    const pat = phone(srv, 'u-pat');
    const s1 = olive.store.createSpace('S1', '#111111')!;
    const edS1 = await ed.sync.join(await olive.sync.share(s1.id), 'Ed');
    const s3 = ed.store.createSpace('S3', '#333333')!;
    await pat.sync.join(await ed.sync.share(s3.id), 'Pat');
    const x = ed.store.createFolderWith({ title: 'X', lines: [{ kind: 'text', body: 'ed line' }], spaceIds: [s3.id] }, 'Made')!;
    await ed.sync.enableWhole();
    await ed.sync.now();
    ed.store.addToSpace([x.id], edS1);
    await ed.sync.now();
    await pat.sync.now();
    assert.deepEqual(live(srv, x.id), [serverOf(ed.store, s3.id)!], how);
    const s1srv = serverOf(ed.store, edS1)!;
    if (how === 'deleted') srv.drop(s1srv);
    else srv.unmember(s1srv, 'u-ed');
    for (let i = 0; i < 3; i++) await ed.sync.now();
    await pat.sync.now();
    assert.deepEqual(live(srv, x.id), [serverOf(ed.store, s3.id)!], `${how}: one copy, still in S3`);
    assert.deepEqual(ed.store.getState().folderSpaces[x.id], [s3.id], how);
    assert.ok(pat.store.getState().folders[x.id], `${how}: Pat still has it`);
  }
});

// ── Unsent work when a Space goes; an idea held in my own copy ──────────────────────────────────────────────────

/** A remote whose content writes can be held back (pulls and Space calls still go through). */
const holdable = (srv: FakeServer, me: string) => {
  const base = srv.remote(me);
  const ctl = { hold: false };
  const no = () => {
    if (ctl.hold) throw new Error('offline');
  };
  const r: Remote = {
    ...base,
    async pushBatch(ops) { no(); return base.pushBatch(ops); },
  };
  return { r, ctl };
};
/** Ed's own server Spaces (personal ones and unsorted). */
const ownServer = (s: Store) => Object.values(syncState(s).spaces).filter((e) => e.personal).map((e) => e.server);

test('S1 goes while Ed has an unsent edit to the idea he kept in S3 shared with Pat — it goes to his own copy, with his edit', async () => {
  for (const how of ['deleted', 'removed'] as const) for (const withMine of [false, true]) {
    const tag = `${how}, ${withMine ? 'also in Mine' : 'only in S3'}`;
    const srv = new FakeServer();
    const olive = phone(srv, 'u-olive');
    const { r, ctl } = holdable(srv, 'u-ed');
    const ed = phone(srv, 'u-ed', r);
    const pat = phone(srv, 'u-pat');
    const s1 = olive.store.createSpace('S1', '#111111')!;
    const x = olive.store.createFolderWith({ title: 'X', lines: [{ kind: 'text', body: 'olive line' }], spaceIds: [s1.id] }, 'Made')!;
    const edS1 = await ed.sync.join(await olive.sync.share(s1.id), 'Ed');
    const s3 = ed.store.createSpace('S3', '#333333')!;
    await pat.sync.join(await ed.sync.share(s3.id), 'Pat');
    ed.store.addToSpace([x.id], s3.id);
    const mine = withMine ? ed.store.createSpace('Mine', '#444444')! : null;
    if (mine) ed.store.addToSpace([x.id], mine.id);
    await ed.sync.enableWhole();
    await ed.sync.now();
    await ed.sync.now();
    await pat.sync.now();
    assert.equal(pat.store.getState().folders[x.id], undefined, tag);
    const s1srv = serverOf(ed.store, edS1)!;
    ctl.hold = true;
    const line = Object.values(ed.store.getState().blocks).find((b) => b.folderId === x.id)!;
    ed.store.updateBlock(line.id, { body: 'ed edit' });
    await ed.sync.now();
    if (how === 'deleted') srv.drop(s1srv);
    else srv.unmember(s1srv, 'u-ed');
    await ed.sync.now();
    ctl.hold = false;
    for (let i = 0; i < 3; i++) await ed.sync.now();
    await pat.sync.now();
    assert.equal(pat.store.getState().folders[x.id], undefined, `${tag}: Pat doesn’t get it`);
    const mineNow = live(srv, x.id).filter((s) => s !== s1srv);
    assert.equal(mineNow.length, 1, `${tag}: one copy of Ed’s (${live(srv, x.id)})`);
    assert.ok(ownServer(ed.store).includes(String(mineNow[0])), `${tag}: in Ed’s own copy`);
    if (mine) assert.equal(mineNow[0], serverOf(ed.store, mine.id), `${tag}: in Mine`);
    assert.equal(ed.store.getState().blocks[line.id]?.body, 'ed edit', tag);
    const pad = phone(srv, 'u-ed');
    await pad.sync.enableWhole();
    assert.deepEqual(Object.values(pad.store.getState().blocks).filter((b) => b.folderId === x.id).map((b) => b.body), ['ed edit'], `${tag}: a fresh phone has it, with his edit`);
  }
});

test('an idea held in my own unsorted and shown only in Pat’s S4 stays mine when S4 goes (deleted, or I’m removed)', async () => {
  for (const how of ['deleted', 'removed'] as const) {
    const srv = new FakeServer();
    const olive = phone(srv, 'u-olive');
    const ed = phone(srv, 'u-ed');
    const pat = phone(srv, 'u-pat');
    const s1 = olive.store.createSpace('S1', '#111111')!;
    const x = olive.store.createFolderWith({ title: 'X', lines: [{ kind: 'text', body: 'olive line' }], spaceIds: [s1.id] }, 'Made')!;
    await ed.sync.join(await olive.sync.share(s1.id), 'Ed');
    const s4 = pat.store.createSpace('S4', '#444444')!;
    const edS4 = await ed.sync.join(await pat.sync.share(s4.id), 'Ed');
    ed.store.addToSpace([x.id], edS4);
    await ed.sync.enableWhole();
    await ed.sync.now();
    await ed.sync.now();
    olive.store.deleteFolder(x.id);
    await olive.sync.now();
    await ed.sync.now();
    await ed.sync.now();
    const unsorted = serverOf(ed.store, UNSORTED)!;
    assert.deepEqual(live(srv, x.id), [unsorted], `${how}: held in Ed’s unsorted`);
    const s4srv = serverOf(ed.store, edS4)!;
    if (how === 'deleted') srv.drop(s4srv);
    else srv.unmember(s4srv, 'u-ed');
    for (let i = 0; i < 3; i++) await ed.sync.now();
    assert.ok(ed.store.getState().folders[x.id], `${how}: still on Ed’s phone`);
    assert.deepEqual(ed.store.getState().folderSpaces[x.id] ?? [], [], `${how}: in no Space`);
    assert.deepEqual(live(srv, x.id), [unsorted], `${how}: still in his unsorted`);
    const pad = phone(srv, 'u-ed');
    await pad.sync.enableWhole();
    assert.deepEqual(Object.values(pad.store.getState().blocks).filter((b) => b.folderId === x.id).map((b) => b.body), ['olive line'], `${how}: a fresh phone has it`);
  }
});

// ── Settings with whole-Budge sync: Delete everything, and an import that replaces everything ────────────────────

/** A remote that counts its whole-Budge calls. */
function counting(srv: FakeServer, me: string) {
  const r = srv.remote(me);
  const calls = { disable: 0 };
  const disable = r.disableWhole.bind(r);
  r.disableWhole = async () => {
    calls.disable++;
    return disable();
  };
  return { r, calls };
}
const serverEmpty = (srv: FakeServer) => {
  assert.equal(srv.spaces.size, 0, 'no Spaces');
  for (const [t, rows] of Object.entries(srv.rows)) assert.equal(rows.size, 0, `no ${t}`);
  assert.equal(srv.placements.size, 0, 'no placements');
};

test('whole: Delete everything — the server copy goes first, then everything here; a later sync sends nothing (Review Focus 1)', async () => {
  const srv = new FakeServer();
  const w = wholeSetup(srv);
  const { a } = w;
  await a.sync.enableWhole();
  assert.equal(srv.own('u-a').length, 3);
  assert.equal(await deleteEverything(a.store, a.sync), true);
  serverEmpty(srv);
  assert.equal(wholeOn(a.store.getState().kv), false);
  assert.deepEqual(titles(a.store), []);
  assert.deepEqual(a.store.getState().spaces, {});
  // Still signed in here (the app signs out next): nothing comes back down, and nothing goes up, not even a new idea.
  a.store.createFolderWith({ title: 'After', lines: [{ kind: 'text', body: 'new' }], spaceIds: [] }, 'Made');
  a.store.createSpace('Later', '#444444');
  assert.deepEqual(a.store.pendingPushes(10), []);
  assert.equal(await a.sync.now(), true);
  serverEmpty(srv);
  assert.deepEqual(titles(a.store), ['After']);
});

test('whole: Delete everything can’t reach the server — nothing is deleted here, and it stays on', async () => {
  const srv = new FakeServer();
  const w = wholeSetup(srv);
  const { a } = w;
  await a.sync.enableWhole();
  srv.down = true;
  await assert.rejects(deleteEverything(a.store, a.sync));
  assert.equal(wholeOn(a.store.getState().kv), true);
  assert.deepEqual(titles(a.store), ['Both', 'Home only', 'Loose']);
  assert.equal(srv.own('u-a').length, 3, 'the server copy is still there');
});

test('whole off: Delete everything is as before — no server call, even offline', async () => {
  const srv = new FakeServer();
  const { r, calls } = counting(srv, 'u-a');
  const w = wholeSetup(srv, {}, r);
  srv.down = true;
  assert.equal(await deleteEverything(w.a.store, w.a.sync), true);
  assert.equal(calls.disable, 0);
  assert.deepEqual(titles(w.a.store), []);
});

/** Another phone's export: a Space Garden with Seeds in it (and a line), and an idea in no Space. */
function anotherBudge() {
  const other = phone(new FakeServer(), 'u-x');
  const garden = other.store.createSpace('Garden', '#333333')!;
  const seeds = other.store.createFolderWith({ title: 'Seeds', lines: [{ kind: 'check', body: 'tomatoes' }], spaceIds: [garden.id] }, 'Made')!;
  const idea = other.store.createFolderWith({ title: 'Idea', lines: [], spaceIds: [] }, 'Made')!;
  return { file: other.store.exportAll(), ids: new Set([seeds.id, idea.id]) };
}

test('whole: an import that replaces everything, while on — the server holds only the imported Budge afterwards; still on', async () => {
  const srv = new FakeServer();
  let backups = 0;
  const w = wholeSetup(srv, { backup: () => backups++ });
  const { a } = w;
  await a.sync.enableWhole();
  await a.sync.now();
  const before = new Set(srv.own('u-a').map((s) => String(s.id)));
  const { file, ids } = anotherBudge();
  const r = await replaceEverything(a.store, a.sync, () => a.store.importAll(file));
  assert.deepEqual(r, { ok: true });
  await a.sync.now();
  assert.equal(wholeOn(a.store.getState().kv), true, 'the switch stays as the person set it');
  assert.equal(backups, 2, 'a backup before each turn-on');
  const mine = srv.own('u-a');
  assert.deepEqual(mine.filter((s) => !s.unsorted).map((s) => s.name), ['Garden']);
  assert.equal(mine.filter((s) => s.unsorted).length, 1);
  assert.ok(mine.every((s) => !before.has(String(s.id))), 'none of the old Spaces');
  const spaceIds = new Set(mine.map((s) => String(s.id)));
  // Nothing from before lingers — not as a live row, not as a tombstone, not as a placement.
  for (const [t, rows] of Object.entries(srv.rows)) for (const row of rows.values()) assert.ok(spaceIds.has(String(row.space_id)), `${t} ${String(row.id)} is in an old Space`);
  assert.deepEqual([...srv.rows.folders.values()].map((x) => String(x.id)).sort(), [...ids].sort());
  assert.deepEqual([...srv.rows.blocks.values()].map((x) => x.body), ['tomatoes']);
  assert.equal(srv.rows.schedules.size, 0);
  assert.equal(srv.rows.occurrences.size, 0);
  for (const pl of srv.placements.values()) assert.ok(spaceIds.has(String(pl.space_id)) && ids.has(String(pl.folder_id)));
  assert.deepEqual(a.store.pendingPushes(10), []);
  everyLiveOnce(srv);
  // A fresh phone gets back the imported Budge, and nothing else.
  const b = phone(srv, 'u-a');
  await b.sync.enableWhole();
  await b.sync.now();
  assert.deepEqual(titles(b.store), ['Idea', 'Seeds']);
  assert.deepEqual(Object.values(b.store.getState().spaces).map((s) => s.name), ['Garden']);
});

test('whole: an import while on that can’t reach the server — nothing is imported, and it stays on', async () => {
  const srv = new FakeServer();
  const w = wholeSetup(srv);
  const { a } = w;
  await a.sync.enableWhole();
  srv.down = true;
  let ran = false;
  await assert.rejects(replaceEverything(a.store, a.sync, () => (ran = true)));
  assert.equal(ran, false);
  assert.equal(wholeOn(a.store.getState().kv), true);
  assert.deepEqual(titles(a.store), ['Both', 'Home only', 'Loose']);
});

test('whole off: an import is as before — no server call, nothing sent, still off', async () => {
  const srv = new FakeServer();
  const { r, calls } = counting(srv, 'u-a');
  const w = wholeSetup(srv, {}, r);
  const { file } = anotherBudge();
  srv.down = true;
  assert.deepEqual(await replaceEverything(w.a.store, w.a.sync, () => w.a.store.importAll(file)), { ok: true });
  assert.equal(calls.disable, 0);
  assert.equal(wholeOn(w.a.store.getState().kv), false);
  assert.deepEqual(titles(w.a.store), ['Idea', 'Seeds']);
  srv.down = false;
  await w.a.sync.now();
  assert.equal(srv.spaces.size, 0);
});

test('whole: an import that throws partway, while on — it’s turned back on, and the error passes on', async () => {
  const srv = new FakeServer();
  const w = wholeSetup(srv);
  const { a } = w;
  await a.sync.enableWhole();
  let off = 0;
  await assert.rejects(
    replaceEverything(a.store, a.sync, () => {
      throw new Error('disk');
    }, () => off++),
    /disk/,
  );
  assert.equal(wholeOn(a.store.getState().kv), true, 'the switch stays as the person set it');
  assert.equal(off, 0);
  await a.sync.now();
  assert.deepEqual(srv.own('u-a').filter((s) => !s.unsorted).map((s) => s.name).sort(), ['Home', 'Work'], 'the phone’s Budge is back up');
  everyLiveOnce(srv);
});

test('whole: an import while on that can’t be turned back on afterwards — says so (it shows off), and the import stands', async () => {
  const srv = new FakeServer();
  const r = srv.remote('u-a');
  let session = true;
  r.me = () => (session ? 'u-a' : null);
  const w = wholeSetup(srv, {}, r);
  const { a } = w;
  await a.sync.enableWhole();
  const { file } = anotherBudge();
  let off = 0;
  const out = await replaceEverything(a.store, a.sync, () => {
    session = false; // the session goes between the delete and turning back on
    return a.store.importAll(file);
  }, () => off++);
  assert.deepEqual(out, { ok: true });
  assert.equal(off, 1, 'told once');
  assert.equal(wholeOn(a.store.getState().kv), false);
  assert.deepEqual(titles(a.store), ['Idea', 'Seeds']);
  assert.equal(srv.own('u-a').length, 0, 'no server copy left over from before');
});

// ── A time assigned to someone, when its idea moves to a Space they're not in ─────────────────────────────────────

/** Olive's idea with a weekly time assigned to Ed (in S, which Ed shares), and a check-in for it assigned to him too. */
async function assignedToEd(srv: FakeServer, olive: { store: Store; sync: Sync }, ed: { store: Store; sync: Sync }, s: { id: string }) {
  const f = olive.store.createFolderWith({ title: 'Pick up the kids', lines: [{ kind: 'text', body: 'by 3' }], spaceIds: [s.id] }, 'Made')!;
  olive.store.setSchedule(f.id, { recur: 'weekly', days: [1], date: null, startMinute: 900, durationMinutes: 30 });
  const sid = Object.keys(olive.store.getState().schedules)[0];
  await ed.sync.join(await olive.sync.share(s.id), 'Ed');
  assert.ok(olive.store.assignSchedule(sid, 'u-ed'));
  const blk = { id: `${sid}@2026-12-14`, goalId: f.id, scheduleId: sid, date: '2026-12-14', startMinute: 900, durationMinutes: 30, origin: 'user', status: 'pending', completedAt: null, assignedTo: 'u-ed' };
  assert.ok(olive.store.checkIn(blk as never, 'done'));
  const oid = Object.keys(olive.store.getState().occurrences)[0];
  assert.equal(olive.store.getState().occurrences[oid].assignedTo, 'u-ed');
  await olive.sync.now();
  await ed.sync.now();
  assert.deepEqual(liveRows(srv, 'schedules', sid).map((r) => r.assigned_to), ['u-ed']);
  return { f, sid, oid };
}

test('whole: an idea with a time assigned to Ed leaves his Space for my own copy — the time and its check-in stay, on every phone of mine', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const s = olive.store.createSpace('S', '#111111')!;
  const { f, sid, oid } = await assignedToEd(srv, olive, ed, s);
  await olive.sync.enableWhole();
  await olive.sync.now();
  assert.ok(olive.store.setFolderSpaces(f.id, []));
  for (let i = 0; i < 3; i++) await olive.sync.now();
  assert.ok(olive.store.getState().schedules[sid], 'the time stays on my phone');
  assert.ok(olive.store.getState().occurrences[oid], 'and its check-in');
  // Ed isn't in it any more: the time is everyone's (mine) now, as when someone leaves a Space (the shared-Spaces spec:
  // a point is assigned to a member).
  assert.equal(olive.store.getState().schedules[sid].assignedTo, undefined);
  assert.equal(olive.store.getState().occurrences[oid].assignedTo, undefined);
  const unsorted = serverOf(olive.store, UNSORTED)!;
  assert.deepEqual(live(srv, f.id), [unsorted]);
  // Ed isn't in my own copy, so the server's copy is no one's in particular.
  assert.deepEqual(liveRows(srv, 'schedules', sid).map((r) => [r.space_id, r.assigned_to]), [[unsorted, null]]);
  assert.deepEqual(liveRows(srv, 'occurrences', oid).map((r) => [r.space_id, r.assigned_to]), [[unsorted, null]]);
  assert.deepEqual(olive.store.pendingPushes(10), []);
  const pad = phone(srv, 'u-olive');
  await pad.sync.enableWhole();
  assert.ok(pad.store.getState().schedules[sid], 'a fresh phone of mine gets the time');
  assert.ok(pad.store.getState().occurrences[oid], 'and its check-in');
  await ed.sync.now();
  assert.equal(ed.store.getState().folders[f.id], undefined, 'it’s gone from Ed’s phone');
});

test('whole off: an idea with a time assigned to Ed moves to a Space he isn’t in — the time and its check-in stay on my phone, and reach the new Space', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const pat = phone(srv, 'u-pat');
  const s1 = olive.store.createSpace('S1', '#111111')!;
  const s2 = olive.store.createSpace('S2', '#222222')!;
  const { f, sid, oid } = await assignedToEd(srv, olive, ed, s1);
  const patS2 = await pat.sync.join(await olive.sync.share(s2.id), 'Pat');
  assert.ok(olive.store.setFolderSpaces(f.id, [s2.id]));
  for (let i = 0; i < 3; i++) await olive.sync.now();
  assert.equal(wholeOn(olive.store.getState().kv), false);
  assert.ok(olive.store.getState().schedules[sid], 'the time stays on my phone');
  assert.ok(olive.store.getState().occurrences[oid], 'and its check-in');
  assert.equal(olive.store.getState().schedules[sid].assignedTo, undefined, 'everyone’s, as Ed isn’t in S2');
  const s2srv = serverOf(olive.store, s2.id)!;
  assert.deepEqual(liveRows(srv, 'schedules', sid).map((r) => [r.space_id, r.assigned_to]), [[s2srv, null]]);
  assert.deepEqual(olive.store.pendingPushes(10), []);
  await pat.sync.now();
  assert.deepEqual(pat.store.getState().folderSpaces[f.id], [patS2]);
  assert.ok(pat.store.getState().schedules[sid], 'Pat gets the time');
});

test('a time assigned to Ed keeps him when its idea moves to another Space he’s in', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const s1 = olive.store.createSpace('S1', '#111111')!;
  const s2 = olive.store.createSpace('S2', '#222222')!;
  const { f, sid } = await assignedToEd(srv, olive, ed, s1);
  await ed.sync.join(await olive.sync.share(s2.id), 'Ed');
  await olive.sync.now(); // hears that Ed is in S2
  assert.ok(olive.store.setFolderSpaces(f.id, [s2.id]));
  for (let i = 0; i < 2; i++) await olive.sync.now();
  assert.deepEqual(liveRows(srv, 'schedules', sid).map((r) => [r.space_id, r.assigned_to]), [[serverOf(olive.store, s2.id), 'u-ed']]);
  assert.equal(olive.store.getState().schedules[sid].assignedTo, 'u-ed');
  await ed.sync.now();
  assert.equal(ed.store.getState().schedules[sid].assignedTo, 'u-ed');
});

/**
 * A batch is one transaction, so another phone's pull lands between two of its writes only when they fall in two
 * batches (a queue longer than one). This stands for that: once `between` is set, the next batch with an op `at` matches
 * is sent as two calls, split just after that op, with `between` run in the gap.
 */
function splitting(r: Remote, at: (op: BatchOp) => boolean) {
  const send = r.pushBatch.bind(r);
  const ctl: { between: (() => Promise<unknown>) | null } = { between: null };
  r.pushBatch = async (ops) => {
    const i = ops.findIndex(at);
    const go = ctl.between;
    if (!go || i < 0) return send(ops);
    ctl.between = null;
    const first = await send(ops.slice(0, i + 1));
    await go();
    const rest = ops.slice(i + 1);
    return [...first, ...(rest.length ? await send(rest) : [])];
  };
  return ctl;
}

test('whole: my other phone syncing halfway through my delete of an idea in two of my Spaces doesn’t bring it back', async () => {
  const srv = new FakeServer();
  const r = srv.remote('u-a');
  // Phone B syncs right after A's first content write of the delete (a pull landing between two of A's writes, which
  // only a batch boundary allows now).
  const split = splitting(r, (op) => op.op === 'unplace' || op.op === 'tombstone');
  const w = wholeSetup(srv, {}, r);
  await w.a.sync.enableWhole();
  const b = phone(srv, 'u-a');
  await b.sync.enableWhole();
  assert.equal(b.store.getState().folderSpaces[w.both.id].length, 2);
  assert.ok(w.a.store.deleteFolder(w.both.id));
  split.between = () => b.sync.now();
  await w.a.sync.now();
  assert.equal(split.between, null, 'B synced in between');
  for (let i = 0; i < 2; i++) {
    await b.sync.now();
    await w.a.sync.now();
  }
  assert.equal(b.store.getState().folders[w.both.id], undefined, 'gone from B');
  assert.equal(w.a.store.getState().folders[w.both.id], undefined, 'and stays gone from A');
  assert.deepEqual(live(srv, w.both.id), [], 'and from the server');
  assert.deepEqual(livePlacements(srv, w.both.id), []);
});

test('whole: my other phone syncing between two batches of my delete of an idea in two of my Spaces doesn’t bring it back', async () => {
  const srv = new FakeServer();
  const r = srv.remote('u-a');
  // B syncs right after A's first batch of 200 lands, before the next one.
  let between: (() => Promise<unknown>) | null = null;
  const send = r.pushBatch.bind(r);
  r.pushBatch = async (ops) => {
    const out = await send(ops);
    const go = between;
    between = null;
    if (go) await go();
    return out;
  };
  const w = wholeSetup(srv, {}, r);
  await w.a.sync.enableWhole();
  await w.a.sync.now();
  const b = phone(srv, 'u-a');
  await b.sync.enableWhole();
  assert.equal(b.store.getState().folderSpaces[w.both.id].length, 2);
  // 198 writes already queued, then the delete: the first batch ends inside it.
  for (let i = 0; i < 198; i++) w.a.store.updateFolder(w.homeOnly.id, { title: `Home only ${i}` });
  assert.ok(w.a.store.deleteFolder(w.both.id));
  const q = w.a.store.pendingPushes(1000);
  const at = (table: string, kind: string) => q.flatMap((p, i) => (p.table === table && p.kind === kind && p.id === w.both.id ? [i] : []));
  const [row] = at('folders', 'tombstone');
  const links = at('placements', 'tombstone');
  assert.equal(links.length, 2);
  assert.ok(links.some((i) => i < 200 !== row < 200), 'the batch boundary falls between its row’s tombstone and a placement’s');
  between = () => b.sync.now();
  await w.a.sync.now();
  assert.equal(between, null, 'B synced in between');
  for (let i = 0; i < 3; i++) {
    await b.sync.now();
    await w.a.sync.now();
  }
  const c = phone(srv, 'u-a');
  await c.sync.enableWhole();
  await c.sync.now();
  assert.equal(b.store.getState().folders[w.both.id], undefined, 'gone from B');
  assert.equal(w.a.store.getState().folders[w.both.id], undefined, 'and stays gone from A');
  assert.equal(c.store.getState().folders[w.both.id], undefined, 'and from a fresh phone');
  assert.deepEqual(live(srv, w.both.id), [], 'and from the server');
  assert.deepEqual(livePlacements(srv, w.both.id), []);
  assert.equal(w.a.store.getState().folders[w.homeOnly.id].title, 'Home only 197');
  assert.deepEqual(liveRows(srv, 'folders', w.homeOnly.id).map((x) => x.title), ['Home only 197']);
  assert.deepEqual(w.a.store.pendingPushes(10), []);
  assert.deepEqual(b.store.pendingPushes(10), []);
});

test('whole: two phones turned off and on again, in either order — one server copy of each Space, and no Space twice on either phone', async () => {
  for (const first of ['A', 'B'] as const) {
    const srv = new FakeServer();
    const w = wholeSetup(srv);
    const { a } = w;
    await a.sync.enableWhole();
    const b = phone(srv, 'u-a');
    await b.sync.enableWhole();
    await b.sync.now();
    // One phone turns it off; the other hears and goes off too. Then each turns it on again, the other one first.
    const [off, other] = first === 'A' ? [a, b] : [b, a];
    await off.sync.disableWhole();
    await other.sync.now();
    assert.equal(wholeOn(other.store.getState().kv), false, first);
    await off.sync.enableWhole();
    await off.sync.now();
    await other.sync.enableWhole();
    await other.sync.now();
    for (let i = 0; i < 2; i++) {
      await a.sync.now();
      await b.sync.now();
    }
    const names = (st: Store) => Object.values(st.getState().spaces).map((x) => x.name).sort();
    assert.deepEqual(srv.own('u-a').map((x) => x.name).sort(), ['Home', 'Unsorted', 'Work'], `${first}: the server`);
    assert.deepEqual(names(a.store), ['Home', 'Work'], `${first}: A`);
    assert.deepEqual(names(b.store), ['Home', 'Work'], `${first}: B`);
    for (const p of [a.store, b.store]) {
      assert.deepEqual(titles(p), ['Both', 'Home only', 'Loose'], first);
      assert.equal(p.getState().folderSpaces[w.both.id].length, 2, `${first}: Both is in two Spaces`);
      assert.deepEqual(p.pendingPushes(10), [], first);
    }
    assert.ok(wholeOn(a.store.getState().kv) && wholeOn(b.store.getState().kv), first);
    everyLiveOnce(srv);
  }
});

test('re-joining a Space whose old phone id is now one of my own Spaces takes a new phone id — neither is lost', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const { r, ctl } = holdable(srv, 'u-ed');
  const ed = phone(srv, 'u-ed', r);
  const s1 = olive.store.createSpace('S1', '#111111')!;
  const x = olive.store.createFolderWith({ title: 'X', lines: [{ kind: 'text', body: 'olive line' }], spaceIds: [s1.id] }, 'Made')!;
  const edS1 = await ed.sync.join(await olive.sync.share(s1.id), 'Ed');
  const s1srv = serverOf(ed.store, edS1)!;
  assert.equal(edS1, s1srv, 'a Space someone else shared takes the server’s id as its phone id');
  await ed.sync.enableWhole();
  // Ed is removed while his edit to X is unsent: S1 stays on his phone (private, with his work), then becomes his own.
  ctl.hold = true;
  const line = Object.values(ed.store.getState().blocks).find((b) => b.folderId === x.id)!;
  ed.store.updateBlock(line.id, { body: 'ed edit' });
  await ed.sync.now();
  srv.unmember(s1srv, 'u-ed');
  await ed.sync.now();
  ctl.hold = false;
  for (let i = 0; i < 2; i++) await ed.sync.now();
  const mine = serverOf(ed.store, edS1)!;
  assert.ok(mine && mine !== s1srv, 'his kept copy is one of his own Spaces now');
  // Olive invites him back.
  const again = await ed.sync.join(await olive.sync.invite(s1.id), 'Ed');
  for (let i = 0; i < 2; i++) await ed.sync.now();
  assert.notEqual(again, edS1, 'S1 has a new phone id');
  assert.equal(serverOf(ed.store, again), s1srv);
  assert.equal(serverOf(ed.store, edS1), mine, 'his own Space is still linked to his own copy');
  assert.equal(srv.spaces.get(mine)?.personal, true);
  assert.equal(ed.store.getState().spaces[again].name, 'S1');
  assert.equal(ed.store.getState().spaces[edS1].name, 'S1');
  assert.deepEqual(Object.keys(ed.store.getState().spaces).length, 2);
});

// ── Sharing one of your own Spaces in place ──────────────────────────────────────────────────────────────────────

test('whole: sharing one of my own Spaces in place — whoever joins gets nothing I deleted there, and my other phone keeps the deletes', async () => {
  const srv = new FakeServer();
  const w = wholeSetup(srv);
  const { a } = w;
  const secret = a.store.createFolderWith({ title: 'My private deleted idea', lines: [{ kind: 'text', body: 'my secret line' }], spaceIds: [w.work.id] }, 'Made')!;
  const kept = a.store.createFolderWith({ title: 'Kept', lines: [{ kind: 'text', body: 'kept line' }, { kind: 'text', body: 'my deleted line' }], spaceIds: [w.work.id] }, 'Made')!;
  await a.sync.enableWhole();
  const b = phone(srv, 'u-a');
  await b.sync.enableWhole();
  assert.ok(a.store.deleteFolder(secret.id));
  const gone = Object.values(a.store.getState().blocks).find((x) => x.body === 'my deleted line')!;
  assert.ok(a.store.deleteBlock(gone.id));
  await a.sync.now();
  const code = await a.sync.share(w.work.id);
  assert.equal(srv.spaces.get(serverOf(a.store, w.work.id)!)!.personal, false);
  const r = srv.remote('u-ed');
  const seen: string[] = [];
  const pull = r.pull.bind(r);
  r.pull = async (c) => {
    const out = await pull(c);
    seen.push(JSON.stringify(out));
    return out;
  };
  const ed = phone(srv, 'u-ed', r);
  await ed.sync.join(code, 'Ed');
  assert.ok(seen.length > 0);
  for (const text of seen) assert.doesNotMatch(text, /private deleted|secret line|my deleted line/, 'nothing deleted reaches Ed');
  assert.deepEqual(titles(ed.store), ['Both', 'Kept']);
  assert.deepEqual(Object.values(ed.store.getState().blocks).map((x) => x.body).sort(), ['in both', 'kept line']);
  await b.sync.now();
  assert.equal(b.store.getState().folders[secret.id], undefined, 'my other phone keeps the delete');
  assert.equal(b.store.getState().blocks[gone.id], undefined);
  assert.deepEqual(titles(b.store), ['Both', 'Home only', 'Kept', 'Loose']);
});

test('whole: I stop sharing a Space (kept as mine), then share it again — an invite from before lets no one in', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const mal = phone(srv, 'u-mal');
  const s = olive.store.createSpace('S', '#111111')!;
  olive.store.createFolderWith({ title: 'X', lines: [], spaceIds: [s.id] }, 'Made');
  await ed.sync.join(await olive.sync.share(s.id), 'Ed');
  const unused = await olive.sync.invite(s.id);
  await olive.sync.enableWhole();
  await olive.sync.leave(s.id); // stop sharing: hers alone, kept on the server
  assert.equal(srv.spaces.get(serverOf(olive.store, s.id)!)!.personal, true);
  const fresh = await olive.sync.share(s.id);
  assert.equal(srv.spaces.get(serverOf(olive.store, s.id)!)!.personal, false);
  await assert.rejects(mal.sync.join(unused, 'Mal'), /invite not valid/);
  assert.deepEqual(titles(mal.store), []);
  await mal.sync.join(fresh, 'Mal');
  assert.deepEqual(titles(mal.store), ['X']);
});

// ── A Space the server won't take ────────────────────────────────────────────────────────────────────────────────

test('a Space name longer than the server keeps (200) goes up cut to fit — made, shared, or renamed', async () => {
  const long = 'Ä'.repeat(150) + '😀'.repeat(150); // 300 characters (450 UTF-16 units)
  const fit = 'Ä'.repeat(150) + '😀'.repeat(50);
  const srv = new FakeServer();
  const w = wholeSetup(srv);
  w.a.store.updateSpace(w.work.id, { name: long });
  await w.a.sync.enableWhole();
  await w.a.sync.now();
  assert.equal(srv.spaces.get(serverOf(w.a.store, w.work.id)!)!.name, fit, 'made as one of mine');
  assert.equal(w.a.store.getState().spaces[w.work.id].name, fit, 'and the phone takes the server’s name back, as every phone of mine does');
  w.a.store.updateSpace(w.home.id, { name: long });
  await w.a.sync.now();
  assert.equal(srv.spaces.get(serverOf(w.a.store, w.home.id)!)!.name, fit, 'renamed');
  const olive = phone(srv, 'u-olive');
  const s = olive.store.createSpace(long, '#111111')!;
  await olive.sync.share(s.id);
  assert.equal(srv.spaces.get(serverOf(olive.store, s.id)!)!.name, fit, 'shared');
});

test('whole: a Space the server refuses for good is left on the phone — the other Spaces are still made, and a deleted one’s copy still goes', async () => {
  const srv = new FakeServer();
  const r = srv.remote('u-a');
  const make = r.createSpace.bind(r);
  let refused = 0;
  r.createSpace = async (f) => {
    if (f.name === 'Odd') {
      refused++;
      throw Object.assign(new Error('refused'), { code: '23514' });
    }
    return make(f);
  };
  const w = wholeSetup(srv, {}, r);
  const odd = w.a.store.createSpace('Odd', '#999999')!;
  const oddIdea = w.a.store.createFolderWith({ title: 'In Odd', lines: [], spaceIds: [odd.id] }, 'Made')!;
  w.a.store.moveSpace(odd.id, w.work.id); // made first, before Work and Home
  await w.a.sync.enableWhole();
  assert.equal(await w.a.sync.now(), true, 'a sync with it isn’t a failure');
  assert.ok(refused >= 1);
  assert.deepEqual(srv.own('u-a').map((x) => x.name).sort(), ['Home', 'Unsorted', 'Work']);
  assert.equal(serverOf(w.a.store, odd.id), undefined, 'not linked');
  assert.equal(w.a.store.getState().spaces[odd.id].name, 'Odd', 'still on the phone');
  assert.ok(w.a.store.getState().folders[oddIdea.id], 'with its idea');
  assert.equal(live(srv, w.both.id).length, 1);
  const homeServer = serverOf(w.a.store, w.home.id)!;
  w.a.store.deleteSpace(w.home.id);
  assert.equal(await w.a.sync.now(), true);
  assert.equal(srv.spaces.has(homeServer), false, 'a deleted Space’s server copy still goes');
});

// ── An idea whose home moves while it stays in your own Space ────────────────────────────────────────────────────

/** The names of the Spaces an idea is in on a phone. */
const spaceNames = (st: Store, id: string) => (st.getState().folderSpaces[id] ?? []).map((i) => st.getState().spaces[i]?.name).sort();

/**
 * Olive's phones A and B (whole on): X in her own Work, then put in S, which she shares with Ed. `remote`: A's own.
 */
async function intoShared(srv: FakeServer, remote?: Remote) {
  const olive = phone(srv, 'u-olive', remote ?? srv.remote('u-olive'));
  const ed = phone(srv, 'u-ed');
  const s = olive.store.createSpace('S', '#111111')!;
  const work = olive.store.createSpace('Work', '#222222')!;
  const x = olive.store.createFolderWith({ title: 'X', lines: [{ kind: 'text', body: 'x' }], spaceIds: [work.id] }, 'Made')!;
  await olive.sync.enableWhole();
  await olive.sync.now();
  const b = phone(srv, 'u-olive');
  await b.sync.enableWhole();
  await b.sync.now();
  assert.deepEqual(live(srv, x.id), [serverOf(olive.store, work.id)], 'X lives in Work');
  const edS = await ed.sync.join(await olive.sync.share(s.id), 'Ed');
  olive.store.addToSpace([x.id], s.id);
  await olive.sync.now();
  await b.sync.now();
  await ed.sync.now();
  return { olive, b, ed, s, work, x, edS };
}

test('whole: your other phone keeps an idea in your own Space when its home moves to a shared Space', async () => {
  const srv = new FakeServer();
  const { olive, b, ed, s, work, x, edS } = await intoShared(srv);
  assert.deepEqual(live(srv, x.id), [serverOf(olive.store, s.id)], 'X lives in S now');
  assert.deepEqual(livePlacements(srv, x.id), [serverOf(olive.store, s.id), serverOf(olive.store, work.id)].sort(), 'your placement in Work is live');
  assert.deepEqual(spaceNames(b.store, x.id), ['S', 'Work'], 'B');
  assert.deepEqual(spaceNames(olive.store, x.id), ['S', 'Work'], 'A');
  assert.deepEqual(ed.store.getState().folderSpaces[x.id], [edS]);
  // A pulls its own writes back (the tombstone in Work among them), and B syncs again: still in Work on both.
  for (let i = 0; i < 2; i++) {
    await olive.sync.now();
    await b.sync.now();
  }
  assert.deepEqual(spaceNames(olive.store, x.id), ['S', 'Work'], 'A, after its own writes come back');
  assert.deepEqual(spaceNames(b.store, x.id), ['S', 'Work'], 'B, a round later');
  assert.deepEqual(Object.values(b.store.getState().blocks).filter((l) => l.folderId === x.id).map((l) => l.body), ['x'], 'with its line');
  // A fresh phone agrees.
  const c = phone(srv, 'u-olive');
  await c.sync.enableWhole();
  await c.sync.now();
  assert.deepEqual(spaceNames(c.store, x.id), ['S', 'Work'], 'a fresh phone');
  assert.deepEqual(live(srv, x.id), [serverOf(olive.store, s.id)]);
  assert.deepEqual(olive.store.pendingPushes(10), []);
  assert.deepEqual(b.store.pendingPushes(10), []);
  everyLiveOnce(srv);
});

test('whole: … and when a Space it’s in becomes shared (shared in place), your other phone keeps it in your own Space', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const work = olive.store.createSpace('Work', '#222222')!;
  const p2 = olive.store.createSpace('P2', '#333333')!;
  const x = olive.store.createFolderWith({ title: 'X', lines: [{ kind: 'text', body: 'x' }], spaceIds: [work.id, p2.id] }, 'Made')!;
  await olive.sync.enableWhole();
  await olive.sync.now();
  const b = phone(srv, 'u-olive');
  await b.sync.enableWhole();
  await b.sync.now();
  assert.ok(serverOf(olive.store, work.id)! < serverOf(olive.store, p2.id)!);
  assert.deepEqual(live(srv, x.id), [serverOf(olive.store, work.id)], 'X lives in Work (lower server id)');
  assert.deepEqual(spaceNames(b.store, x.id), ['P2', 'Work']);
  // Sharing P2 in place moves X's home there (a Space others see comes first).
  await ed.sync.join(await olive.sync.share(p2.id), 'Ed');
  await olive.sync.now();
  await b.sync.now();
  await ed.sync.now();
  assert.deepEqual(live(srv, x.id), [serverOf(olive.store, p2.id)], 'X lives in P2 now');
  assert.deepEqual(livePlacements(srv, x.id), [serverOf(olive.store, p2.id), serverOf(olive.store, work.id)].sort());
  assert.deepEqual(titles(ed.store), ['X']);
  for (let i = 0; i < 2; i++) {
    await olive.sync.now();
    await b.sync.now();
    assert.deepEqual(spaceNames(olive.store, x.id), ['P2', 'Work'], `A, round ${i}`);
    assert.deepEqual(spaceNames(b.store, x.id), ['P2', 'Work'], `B, round ${i}`);
  }
  assert.deepEqual(Object.values(b.store.getState().blocks).filter((l) => l.folderId === x.id).map((l) => l.body), ['x']);
  assert.deepEqual(olive.store.pendingPushes(10), []);
  assert.deepEqual(b.store.pendingPushes(10), []);
  everyLiveOnce(srv);
});

test('whole: sharing in place a Space an idea stays in after its home moved — the server sending that Space again does no harm', async () => {
  // FakeServer doesn't re-send a Space shared in place; the real server sends its live rows and your live placements
  // in it once to each of your phones (shared_txid). `resend` stands in for that by stamping them again. This shows the
  // re-send leaves your phones' links as they were. (With it, this would pass even without the placement sent again with
  // the move: it carries the live placement and not the row's tombstone. The move itself is the tests above.)
  for (const resend of [false, true]) {
    const srv = new FakeServer();
    const r = srv.remote('u-olive');
    const sharePersonal = r.sharePersonal.bind(r);
    r.sharePersonal = async (id) => {
      await sharePersonal(id);
      if (!resend) return;
      for (const t of Object.values(srv.rows)) for (const [k, row] of t) if (row.space_id === id && row.deleted_at === null) t.set(k, { ...row, txid: srv.txid++ });
      for (const [k, p] of srv.placements) if (p.space_id === id && p.deleted_at === null) srv.placements.set(k, { ...p, txid: srv.txid++ });
    };
    const { olive, b, s, work, x } = await intoShared(srv, r);
    const tag = resend ? 'with the re-send' : 'FakeServer as is';
    await olive.sync.share(work.id);
    assert.equal(srv.spaces.get(serverOf(olive.store, work.id)!)!.personal, false, tag);
    for (let i = 0; i < 2; i++) {
      await olive.sync.now();
      await b.sync.now();
    }
    assert.deepEqual(spaceNames(olive.store, x.id), ['S', 'Work'], `A, ${tag}`);
    assert.deepEqual(spaceNames(b.store, x.id), ['S', 'Work'], `B, ${tag}`);
    assert.deepEqual(live(srv, x.id), [serverOf(olive.store, s.id)], `${tag}: still one live copy, in S`);
    assert.deepEqual(livePlacements(srv, x.id), [serverOf(olive.store, s.id), serverOf(olive.store, work.id)].sort(), tag);
    assert.deepEqual(b.store.pendingPushes(10), [], tag);
    everyLiveOnce(srv);
  }
});

test('whole: an idea taken out of my own Space on my other phone stays out when a Space shared there moves its home in the same pull', async () => {
  const srv = new FakeServer();
  const a = phone(srv, 'u-olive');
  const ed = phone(srv, 'u-ed');
  const work = a.store.createSpace('Work', '#222222')!;
  const p2 = a.store.createSpace('P2', '#333333')!;
  const x = a.store.createFolderWith({ title: 'X', lines: [{ kind: 'text', body: 'x' }], spaceIds: [work.id, p2.id] }, 'Made')!;
  await a.sync.enableWhole();
  await a.sync.now();
  const rb = srv.remote('u-olive');
  const b = phone(srv, 'u-olive', rb);
  await b.sync.enableWhole();
  await b.sync.now();
  assert.deepEqual(live(srv, x.id), [serverOf(a.store, work.id)], 'X lives in Work');
  const bP2 = spaceNamed(b.store, 'P2').id;
  // B takes X out of Work, then shares P2 in place. A syncs just after B's placement tombstone lands, before X's rows
  // (B's writes split across two batches): its pull has P2 shared and Work's link gone, and from the phone as it was,
  // X's home moves from Work to P2.
  b.store.setFolderSpaces(x.id, [bP2]);
  const split = splitting(rb, (op) => op.op === 'unplace');
  split.between = () => a.sync.now();
  await ed.sync.join(await b.sync.share(bP2), 'Ed');
  assert.equal(split.between, null, 'A synced between B’s writes');
  for (let i = 0; i < 3; i++) {
    await a.sync.now();
    await b.sync.now();
  }
  const c = phone(srv, 'u-olive');
  await c.sync.enableWhole();
  await c.sync.now();
  assert.deepEqual(spaceNames(a.store, x.id), ['P2'], 'A');
  assert.deepEqual(spaceNames(b.store, x.id), ['P2'], 'B');
  assert.deepEqual(spaceNames(c.store, x.id), ['P2'], 'a fresh phone');
  assert.deepEqual(livePlacements(srv, x.id), [serverOf(a.store, p2.id)], 'no placement in Work');
  assert.deepEqual(live(srv, x.id), [serverOf(a.store, p2.id)]);
  assert.deepEqual(titles(ed.store), ['X']);
  assert.deepEqual(a.store.pendingPushes(10), []);
  assert.deepEqual(b.store.pendingPushes(10), []);
  everyLiveOnce(srv);
});

// ── Each batch in one call (push_batch): all of it lands, or none of it ──────────────────────────────────────────────

/** A remote that keeps what it sends: the ops of each call, and the answers. */
function recording(srv: FakeServer, me: string) {
  const r = srv.remote(me);
  const calls: BatchOp[][] = [];
  const answers: BatchResult[][] = [];
  const send = r.pushBatch.bind(r);
  r.pushBatch = async (ops) => {
    calls.push(ops);
    const out = await send(ops);
    answers.push(out);
    return out;
  };
  return { r, calls, answers };
}
const opName = (o: BatchOp) => ('table' in o ? `${o.op} ${o.table}` : o.op);
/** Everything a write can change on the server, as text (to see that nothing did). */
const serverText = (srv: FakeServer) => JSON.stringify([Object.values(srv.rows).map((m) => [...m]), [...srv.placements], [...srv.spaces]]);

test('a batch is one call: three edits in two tables go up together', async () => {
  const srv = new FakeServer();
  const { r, calls } = recording(srv, 'u-olive');
  const olive = phone(srv, 'u-olive', r);
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolderWith({ title: 'F', lines: [{ kind: 'text', body: 'one' }], spaceIds: [home.id] }, 'Made')!;
  await olive.sync.share(home.id);
  const line = Object.values(olive.store.getState().blocks).find((b) => b.folderId === f.id)!;
  calls.length = 0;
  olive.store.updateFolder(f.id, { title: 'F2' });
  olive.store.updateBlock(line.id, { body: 'one, edited' });
  const added = olive.store.addBlock(f.id, 'text')!;
  assert.equal(await olive.sync.now(), true);
  assert.equal(calls.length, 1, 'one call');
  assert.deepEqual(new Set(calls[0].map(opName)), new Set(['patch folders', 'upsert blocks', 'patch blocks']));
  assert.deepEqual(liveRows(srv, 'folders', f.id).map((x) => x.title), ['F2']);
  assert.deepEqual(liveRows(srv, 'blocks', line.id).map((x) => x.body), ['one, edited']);
  assert.equal(liveRows(srv, 'blocks', added.id).length, 1);
  assert.deepEqual(olive.store.pendingPushes(10), []);
});

test('a refused op is dropped alone: the rest of its batch lands, and nothing stays queued', async () => {
  const srv = new FakeServer();
  const { r, answers } = recording(srv, 'u-olive');
  const olive = phone(srv, 'u-olive', r);
  const home = olive.store.createSpace('Home', '#111111')!;
  const work = olive.store.createSpace('Work', '#222222')!;
  const f = olive.store.createFolderWith({ title: 'F', lines: [], spaceIds: [home.id] }, 'Made')!;
  const g = olive.store.createFolderWith({ title: 'G', lines: [], spaceIds: [work.id] }, 'Made')!;
  await olive.sync.share(home.id);
  await olive.sync.share(work.id);
  answers.length = 0;
  srv.trip = (op) => (op.op === 'patch' && op.id === f.id ? Object.assign(new Error('rls'), { code: '42501' }) : null);
  olive.store.updateFolder(f.id, { title: 'F2' });
  olive.store.updateFolder(g.id, { title: 'G2' });
  assert.equal(await olive.sync.now(), true);
  assert.deepEqual(answers, [[{ ok: false, code: '42501' }, { ok: true, count: 1 }]], 'one call: F refused, G done');
  assert.deepEqual(liveRows(srv, 'folders', g.id).map((x) => x.title), ['G2'], 'the accepted one is on the server');
  assert.deepEqual(liveRows(srv, 'folders', f.id).map((x) => x.title), ['F'], 'the refused one isn’t');
  assert.deepEqual(olive.store.pendingPushes(10), [], 'nothing stays queued');
  assert.equal(olive.store.getState().folders[f.id].title, 'F2', 'the phone keeps its own');
});

test('a network failure lands nothing and keeps everything queued', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolderWith({ title: 'F', lines: [{ kind: 'text', body: 'one' }], spaceIds: [home.id] }, 'Made')!;
  await olive.sync.share(home.id);
  const line = Object.values(olive.store.getState().blocks).find((b) => b.folderId === f.id)!;
  olive.store.updateFolder(f.id, { title: 'F2' });
  const added = olive.store.addBlock(f.id, 'text')!;
  olive.store.deleteBlock(line.id);
  const queued = olive.store.pendingPushes(200);
  const was = serverText(srv);
  // The connection drops partway through the call, after some of its writes were made: none of them stay.
  srv.trip = (op) => (op.op === 'tombstone' ? new Error('offline') : null);
  assert.equal(await olive.sync.now(), false);
  assert.equal(serverText(srv), was, 'the server is unchanged');
  assert.deepEqual(olive.store.pendingPushes(200), queued, 'everything is still queued');
  srv.trip = null;
  assert.equal(await olive.sync.now(), true);
  assert.deepEqual(liveRows(srv, 'folders', f.id).map((x) => x.title), ['F2']);
  assert.equal(liveRows(srv, 'blocks', added.id).length, 1);
  assert.deepEqual(liveRows(srv, 'blocks', line.id), []);
  assert.deepEqual(olive.store.pendingPushes(10), []);
});

test('a change the server doesn’t know yet (a column it doesn’t have) is held, not dropped: the batch goes once the server catches up', async () => {
  const srv = new FakeServer();
  const olive = phone(srv, 'u-olive');
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolderWith({ title: 'F', lines: [], spaceIds: [home.id] }, 'Made')!;
  const g = olive.store.createFolderWith({ title: 'G', lines: [], spaceIds: [home.id] }, 'Made')!;
  await olive.sync.share(home.id);
  // This build sends a column the server doesn't have yet (as if completed_at were new), and the server is migrated later.
  srv.columns.folders.delete('completed_at');
  olive.store.updateFolder(f.id, { completedAt: 5 });
  olive.store.updateFolder(g.id, { title: 'G2' });
  const queued = olive.store.pendingPushes(200);
  const was = serverText(srv);
  assert.equal(await olive.sync.now(), false, 'it couldn’t send');
  assert.equal(await olive.sync.now(), false, '…however often it tries');
  assert.equal(serverText(srv), was, 'nothing landed, the other idea’s change included');
  assert.deepEqual(olive.store.pendingPushes(200), queued, 'everything is still queued');
  srv.columns.folders.add('completed_at'); // the server catches up
  assert.equal(await olive.sync.now(), true);
  assert.deepEqual(liveRows(srv, 'folders', f.id).map((x) => x.completed_at), [5]);
  assert.deepEqual(liveRows(srv, 'folders', g.id).map((x) => x.title), ['G2']);
  assert.deepEqual(olive.store.pendingPushes(10), []);
  // An op or a table the server doesn't know is held the same way: the call fails, and the op before it doesn't land.
  const r = srv.remote('u-olive');
  const rename: BatchOp = { op: 'patch', table: 'folders', space_id: String(liveRows(srv, 'folders', g.id)[0].space_id), id: g.id, fields: { title: 'G3' } };
  for (const odd of [{ op: 'drop' }, { op: 'upsert', table: 'members', rows: [] }, { op: 'place', rows: [{ space_id: 'x', folder_id: g.id, position: 1 }] }]) {
    await assert.rejects(r.pushBatch([rename, odd as never]), (e: { code?: string }) => e.code === '0A000', JSON.stringify(odd));
    assert.deepEqual(liveRows(srv, 'folders', g.id).map((x) => x.title), ['G2'], JSON.stringify(odd));
  }
});

test('a change for a row the server doesn’t have goes whole where it lives now, in a second call', async () => {
  const srv = new FakeServer();
  const { r, calls } = recording(srv, 'u-olive');
  let refuse = true;
  srv.trip = (op) => (refuse && op.op === 'upsert' ? Object.assign(new Error('check'), { code: '23514' }) : null);
  const olive = phone(srv, 'u-olive', r);
  const home = olive.store.createSpace('Home', '#111111')!;
  const f = olive.store.createFolderWith({ title: 'F', lines: [{ kind: 'text', body: 'one' }, { kind: 'text', body: 'two' }], spaceIds: [home.id] }, 'Made')!;
  await olive.sync.share(home.id); // every whole row refused for good
  assert.deepEqual(liveRows(srv, 'folders', f.id), []);
  refuse = false;
  calls.length = 0;
  olive.store.updateFolder(f.id, { title: 'F2' });
  assert.equal(await olive.sync.now(), true);
  assert.deepEqual(calls.map((c) => c.map(opName)), [['patch folders'], ['upsert folders', 'upsert blocks']]);
  assert.deepEqual(liveRows(srv, 'folders', f.id).map((x) => x.title), ['F2']);
  assert.deepEqual([...srv.rows.blocks.values()].map((x) => x.body).sort(), ['one', 'two']);
  assert.deepEqual(olive.store.pendingPushes(10), []);
});

// A placement sent again with a move (its idea's home row leaves a Space it stays in) only re-stamps one that's live:
// it never makes one, and never brings one back.
test('fold: a re-stamp never takes the place of a placement or its tombstone queued for the same link; a later one takes its place', () => {
  const tomb: Push = { kind: 'tombstone', table: 'placements', id: 'f1', spaceId: 'w', row: null };
  const placed: Push = { kind: 'whole', table: 'placements', id: 'f1', spaceId: 'w', row: { folder_id: 'f1' } };
  const restamp: Push = { kind: 'whole', table: 'placements', id: 'f1', spaceId: 'w', row: { folder_id: 'f1', restamp: 1 } };
  const one = (...ps: Push[]) => {
    const out = [...fold(ps.map((p, i) => ({ ...p, seq: i + 1 }))).values()];
    assert.equal(out.length, 1);
    return { kind: out[0].kind, row: out[0].row };
  };
  assert.deepEqual(one(tomb, restamp), { kind: 'tombstone', row: null });
  assert.deepEqual(one(placed, restamp), { kind: 'whole', row: { folder_id: 'f1' } });
  assert.deepEqual(one(restamp, tomb), { kind: 'tombstone', row: null });
  assert.deepEqual(one(restamp, placed), { kind: 'whole', row: { folder_id: 'f1' } });
  assert.deepEqual(one(restamp, restamp), { kind: 'whole', row: { folder_id: 'f1', restamp: 1 } });
});

test('whole: a re-stamp queued after a tombstone for the same link never brings it back', async () => {
  const srv = new FakeServer();
  const w = wholeSetup(srv);
  await w.a.sync.enableWhole();
  await w.a.sync.now();
  const homeSrv = serverOf(w.a.store, w.home.id)!;
  assert.ok(livePlacements(srv, w.both.id).includes(homeSrv), 'its placement in Home is live');
  assert.ok(w.a.store.queuePushes([
    { kind: 'tombstone', table: 'placements', id: w.both.id, spaceId: w.home.id, row: null },
    { kind: 'whole', table: 'placements', id: w.both.id, spaceId: w.home.id, row: { folder_id: w.both.id, restamp: 1 } },
  ]));
  assert.equal(await w.a.sync.now(), true);
  assert.ok(!livePlacements(srv, w.both.id).includes(homeSrv), 'taken out of Home, and it stays out');
  assert.deepEqual(w.a.store.pendingPushes(10), []);
});

test('whole: my other phone’s placement sent again with a move, landing after I took the idea out of that Space, never brings it back', async () => {
  const srv = new FakeServer();
  const ra = srv.remote('u-olive');
  const rb = srv.remote('u-olive');
  const a = phone(srv, 'u-olive', ra);
  const ed = phone(srv, 'u-ed');
  const work = a.store.createSpace('Work', '#222222')!;
  const p2 = a.store.createSpace('P2', '#333333')!;
  const x = a.store.createFolderWith({ title: 'X', lines: [{ kind: 'text', body: 'x' }], spaceIds: [work.id, p2.id] }, 'Made')!;
  await a.sync.enableWhole();
  await a.sync.now();
  const b = phone(srv, 'u-olive', rb);
  await b.sync.enableWhole();
  await b.sync.now();
  assert.deepEqual(live(srv, x.id), [serverOf(a.store, work.id)], 'X lives in Work');
  const bP2 = spaceNamed(b.store, 'P2').id;
  // B takes X out of Work, then shares P2 in place. A pulls just after the share, before B's writes: there, X's home
  // moves from Work to P2, and A sends its placement in Work again. B's writes land first (its tombstone of that
  // placement among them), then A's.
  b.store.setFolderSpaces(x.id, [bP2]);
  let landed = false;
  const share = rb.sharePersonal.bind(rb);
  rb.sharePersonal = async (id) => {
    await share(id);
    if (landed) return;
    const send = ra.pushBatch.bind(ra);
    ra.pushBatch = async (ops) => {
      ra.pushBatch = send;
      await b.sync.now();
      landed = livePlacements(srv, x.id).length === 1;
      return send(ops);
    };
    await a.sync.now();
  };
  await ed.sync.join(await b.sync.share(bP2), 'Ed');
  assert.ok(landed, 'B’s tombstone landed before A’s writes');
  for (let i = 0; i < 3; i++) {
    await a.sync.now();
    await b.sync.now();
  }
  const c = phone(srv, 'u-olive');
  await c.sync.enableWhole();
  await c.sync.now();
  assert.deepEqual(livePlacements(srv, x.id), [serverOf(a.store, p2.id)], 'no placement in Work');
  assert.deepEqual(spaceNames(a.store, x.id), ['P2'], 'A');
  assert.deepEqual(spaceNames(b.store, x.id), ['P2'], 'B');
  assert.deepEqual(spaceNames(c.store, x.id), ['P2'], 'a fresh phone');
  assert.deepEqual(live(srv, x.id), [serverOf(a.store, p2.id)]);
  assert.deepEqual(titles(ed.store), ['X']);
  assert.deepEqual(a.store.pendingPushes(10), []);
  assert.deepEqual(b.store.pendingPushes(10), []);
  everyLiveOnce(srv);
});

test('whole: a pull can’t land between an idea’s new home row and its old home’s tombstone', async () => {
  // Olive's phones A and B: X in her own Work; she puts it in S, shared with Ed, on A. Its home moves from Work to S.
  // B syncs while A's batch is on its way: before it lands or after, never between its writes.
  for (const when of ['before', 'after'] as const) {
    const srv = new FakeServer();
    const ra = srv.remote('u-olive');
    const olive = phone(srv, 'u-olive', ra);
    const ed = phone(srv, 'u-ed');
    const s = olive.store.createSpace('S', '#111111')!;
    const work = olive.store.createSpace('Work', '#222222')!;
    const x = olive.store.createFolderWith({ title: 'X', lines: [{ kind: 'text', body: 'x' }], spaceIds: [work.id] }, 'Made')!;
    await olive.sync.enableWhole();
    await olive.sync.now();
    const b = phone(srv, 'u-olive');
    await b.sync.enableWhole();
    await b.sync.now();
    await ed.sync.join(await olive.sync.share(s.id), 'Ed');
    await olive.sync.now();
    await b.sync.now();
    const sSrv = serverOf(olive.store, s.id)!;
    const workSrv = serverOf(olive.store, work.id)!;
    assert.deepEqual(live(srv, x.id), [workSrv], when);
    let carried: BatchOp[] = [];
    const send = ra.pushBatch.bind(ra);
    ra.pushBatch = async (ops) => {
      ra.pushBatch = send;
      carried = ops;
      if (when === 'before') await b.sync.now();
      const out = await send(ops);
      if (when === 'after') await b.sync.now();
      return out;
    };
    olive.store.addToSpace([x.id], s.id);
    await olive.sync.now();
    // The new row in S and the old one's tombstone in Work went in the same call.
    assert.ok(carried.some((o) => o.op === 'upsert' && o.table === 'folders' && o.rows.some((r) => r.id === x.id && r.space_id === sSrv)), `${when}: the row in S`);
    assert.ok(carried.some((o) => o.op === 'tombstone' && o.table === 'folders' && o.space_id === workSrv && o.ids.includes(x.id)), `${when}: …and Work's tombstone`);
    for (let i = 0; i < 3; i++) {
      await b.sync.now();
      await olive.sync.now();
    }
    const c = phone(srv, 'u-olive');
    await c.sync.enableWhole();
    await c.sync.now();
    assert.deepEqual(spaceNames(olive.store, x.id), ['S', 'Work'], `${when}: A`);
    assert.deepEqual(spaceNames(b.store, x.id), ['S', 'Work'], `${when}: B`);
    assert.deepEqual(spaceNames(c.store, x.id), ['S', 'Work'], `${when}: a fresh phone`);
    assert.deepEqual(live(srv, x.id), [sSrv], `${when}: one live row, in S`);
    assert.deepEqual(livePlacements(srv, x.id), [sSrv, workSrv].sort(), when);
    assert.deepEqual(olive.store.pendingPushes(10), [], when);
    assert.deepEqual(b.store.pendingPushes(10), [], when);
    everyLiveOnce(srv);
  }
});

// ── A copy of an idea is deleted by approving an AI's suggestion, and another copy stays ─────────────────────────────

/** One copy of idea X in a Space, as the server keeps it and pull_whole sends it (its shape from a run of supabase/tests). */
function serverCopy(space_id: string, by: string, words: string, tag: string, deleted_at: string | null = null) {
  const of = { space_id, created_by: by, updated_by: by, updated_at: '2026-12-21T18:27:56.550557-05:00', deleted_at };
  const line = { ...of, folder_id: 'x', pinned: 0, checked: 0, edited_at: null, created_at: 1, author_conn: null };
  return {
    folders: [{ ...of, id: 'x', kind: null, color: null, title: words, symbol: null, gravity: null, created_at: 1, touched_at: 1, completed_at: null, notes_custom: 0 }],
    schedules: [{ ...of, id: `${tag}s`, folder_id: 'x', recur: 'weekly', days: '1,5', date: null, start_minute: words.length, duration_minutes: 30, travel_minutes: null, travel_source: null, assigned_to: null, block_id: null }],
    blocks: [{ ...line, id: `${tag}a`, kind: 'check', body: `${words}: a`, position: 1024 }, { ...line, id: `${tag}b`, kind: 'text', body: `${words}: b`, position: 2048 }],
    occurrences: [{ ...of, id: `${tag}o`, folder_id: 'x', schedule_id: `${tag}s`, date: '2026-12-25', start_minute: 540, duration_minutes: 30, origin: 'user', status: 'done', completed_at: null, recovery_choice: null, assigned_to: null }],
  } as Record<string, Row[]>;
}
/** Rows written on the server in one transaction (an approval, or whatever put them there). */
function land(srv: FakeServer, copies: Record<string, Row[]>[], placements: Row[] = []) {
  const txid = srv.txid++;
  for (const c of copies) for (const [t, rows] of Object.entries(c)) for (const r of rows) srv.rows[t].set(`${r.space_id}|${r.id}`, { ...r, txid });
  for (const p of placements) srv.placements.set(`${p.owner_id}|${p.space_id}|${p.folder_id}`, { ...p, txid });
}
/** Olive's Nook and Attic, her unsorted, and Yard, shared with Ed. */
function oliveAndEd(srv: FakeServer) {
  const add = (id: string, name: string, owner_id: string, personal: boolean, unsorted = false) => {
    srv.spaces.set(id, { id, name, color: 't', symbol: null, owner_id, personal, unsorted, client_ref: null });
    srv.members.push({ space_id: id, user_id: owner_id, role: 'owner', display_name: '', joined: srv.txid++ });
  };
  add('nook', 'Nook', 'u-olive', true);
  add('attic', 'Attic', 'u-olive', true);
  add('none', '', 'u-olive', true, true);
  add('yard', 'Yard', 'u-olive', false);
  add('eds', '', 'u-ed', true, true);
  srv.members.push({ space_id: 'yard', user_id: 'u-ed', role: 'editor', display_name: 'Ed', joined: srv.txid++ });
}
/** The server's rows of X in one Space, all but their txid. */
const rowsIn = (srv: FakeServer, space: string): Row[] =>
  Object.entries(srv.rows).flatMap(([t, m]) => [...m.values()].filter((r) => r.space_id === space && (r.id === 'x' || r.folder_id === 'x')).map(({ txid: _, ...r }) => ({ t, ...r })));
/** What a phone shows of X. */
const shown = (s: Store) => ({
  title: s.getState().folders.x?.title,
  spaces: s.getState().folderSpaces.x ?? [],
  lines: Object.values(s.getState().blocks).filter((b) => b.folderId === 'x').map((b) => b.body).sort(),
  times: Object.values(s.getState().schedules).map((t) => t.startMinute),
  checkIns: Object.values(s.getState().occurrences).length,
});

test('whole: a copy of an idea is deleted by approving a suggestion — the copy that stays is never overwritten, nor copied', async () => {
  for (const kept of ['attic', 'yard', 'none']) for (const ids of ['same', 'different']) for (const phoneShows of ['the copy that goes', 'the copy that stays', 'nothing yet']) {
    const why = `kept in ${kept}, ${ids} line ids, the phone shows ${phoneShows}`;
    const srv = new FakeServer();
    oliveAndEd(srv);
    const { r, calls } = recording(srv, 'u-olive');
    const olive = phone(srv, 'u-olive', r);
    const syncs = async () => {
      for (let i = 0; i < 3; i++) assert.equal(await olive.sync.now(), true, why);
    };
    const place = (space_id: string, deleted_at: string | null = null) => (space_id === 'none' ? [] : [{ owner_id: 'u-olive', space_id, folder_id: 'x', deleted_at }]);
    const fresh = phoneShows === 'nothing yet';
    const stays = serverCopy(kept, kept === 'yard' ? 'u-ed' : 'u-olive', 'Kept', ids === 'same' ? 'l' : 'k');
    if (!fresh) await olive.sync.enableWhole();
    // The copy that lands last is the one an up-to-date phone shows.
    for (const space of phoneShows === 'the copy that goes' ? [kept, 'nook'] : ['nook', kept]) {
      land(srv, [space === 'nook' ? serverCopy('nook', 'u-olive', 'Deleted one', 'l') : stays], place(space));
      if (!fresh) await syncs();
    }
    if (!fresh) assert.equal(shown(olive.store).title, phoneShows === 'the copy that goes' ? 'Deleted one' : 'Kept', why);
    const before = rowsIn(srv, kept);

    // The approval, as its pull says it: Nook's copy and placement deleted, and the copy that stays sent again whole.
    calls.length = 0;
    land(srv, [serverCopy('nook', 'u-olive', 'Deleted one', 'l', 'now'), stays], place('nook', 'now'));
    if (fresh) await olive.sync.enableWhole();
    await syncs();

    assert.deepEqual(rowsIn(srv, kept), before, `${why}: the copy that stays is as it was`);
    assert.deepEqual(live(srv, 'x'), [kept], `${why}: no other copy is made`);
    assert.deepEqual(calls.flat().filter((o) => /"x"/.test(JSON.stringify(o))), [], `${why}: nothing is sent`);
    assert.deepEqual(olive.store.pendingPushes(10), [], why);
    const link = kept === 'none' ? [] : [Object.values(olive.store.getState().spaces).find((s) => s.name === (kept === 'yard' ? 'Yard' : 'Attic'))!.id];
    assert.deepEqual(shown(olive.store), { title: 'Kept', spaces: link, lines: ['Kept: a', 'Kept: b'], times: [4], checkIns: 1 }, why);

    // And that's where her next edit goes.
    olive.store.updateFolder('x', { title: 'Hers' });
    await syncs();
    assert.equal(srv.rows.folders.get(`${kept}|x`)!.title, 'Hers', why);
    assert.deepEqual(live(srv, 'x'), [kept], why);
  }
});

test('a copy that stays in a shared Space is sent again — someone else’s phone shows and sends the same as if it weren’t', async () => {
  for (const whole of [false, true]) for (const again of [false, true]) {
    const why = `Ed’s whole-Budge sync ${whole ? 'on' : 'off'}, ${again ? 'sent again' : 'as it was'}`;
    const srv = new FakeServer();
    oliveAndEd(srv);
    const { r, calls } = recording(srv, 'u-ed');
    const ed = phone(srv, 'u-ed', r);
    if (whole) await ed.sync.enableWhole();
    const stays = serverCopy('yard', 'u-ed', 'Kept', 'k');
    land(srv, [stays], [{ owner_id: 'u-ed', space_id: 'yard', folder_id: 'x', deleted_at: null }]);
    await ed.sync.now();
    const had = shown(ed.store);
    const before = rowsIn(srv, 'yard');
    assert.deepEqual([had.title, had.lines], ['Kept', ['Kept: a', 'Kept: b']], why);

    // With nothing waiting on his phone, nothing changes on it or on the server.
    calls.length = 0;
    if (again) land(srv, [stays]);
    await ed.sync.now();
    await ed.sync.now();
    assert.deepEqual(shown(ed.store), had, why);
    assert.deepEqual(rowsIn(srv, 'yard'), before, why);
    assert.deepEqual(calls, [], `${why}: nothing is sent`);

    // With a title, a line edited, one deleted and one added still waiting, those all hold, and only those are sent.
    ed.store.updateFolder('x', { title: 'Ed’s title' });
    ed.store.updateBlock('ka', { body: 'Ed’s words' });
    ed.store.deleteBlock('kb');
    ed.store.updateBlock(ed.store.addBlock('x', 'text')!.id, { body: 'Ed’s line' });
    const mine = shown(ed.store);
    if (again) land(srv, [stays]);
    await ed.sync.now();
    await ed.sync.now();
    assert.deepEqual(shown(ed.store), mine, why);
    assert.deepEqual([mine.title, mine.lines], ['Ed’s title', ['Ed’s line', 'Ed’s words']], why);
    assert.deepEqual(calls.flat().map(opName).sort(), ['patch blocks', 'patch folders', 'tombstone blocks', 'upsert blocks'], why);
    const now = rowsIn(srv, 'yard');
    assert.equal(now.find((x) => x.t === 'folders')!.title, 'Ed’s title', why);
    assert.deepEqual(now.filter((x) => x.t === 'blocks' && x.deleted_at === null).map((x) => x.body).sort(), ['Ed’s line', 'Ed’s words'], why);
    assert.deepEqual(now.filter((x) => x.t === 'schedules' || x.t === 'occurrences'), before.filter((x) => x.t === 'schedules' || x.t === 'occurrences'), why);
    assert.deepEqual(ed.store.pendingPushes(10), [], why);
    assert.deepEqual(live(srv, 'x'), ['yard'], why);
  }
});

// ── Work not sent yet, for an idea that moves, or whose copy here goes ───────────────────────────────────────────────

/** A person's idea in One, with two lines and a weekly time, on both their phones. */
async function onTwoPhones(srv: FakeServer) {
  const p = phone(srv, 'u-a');
  const one = p.store.createSpace('One', '#111111')!.id;
  const two = p.store.createSpace('Two', '#222222')!.id;
  const x = p.store.createFolderWith({ title: 'Trip', lines: [{ kind: 'text', body: 'book' }, { kind: 'text', body: 'pack' }], spaceIds: [one] }, 'Made')!.id;
  p.store.setSchedule(x, { recur: 'weekly', days: [1], date: null, startMinute: 600, durationMinutes: 60 });
  await p.sync.enableWhole();
  await p.sync.now();
  const q = phone(srv, 'u-a');
  await q.sync.enableWhole();
  await q.sync.now();
  return { p, q, one, two, x };
}
const lineOf = (s: Store, x: string, body: string) => Object.values(s.getState().blocks).find((b) => b.folderId === x && b.body === body)!.id;
function checkedIn(s: Store, x: string, time?: string): void {
  const t = Object.values(s.getState().schedules).find((y) => y.folderId === x && (!time || y.id === time))!;
  const blk = { id: `${t.id}@2026-12-14`, goalId: x, scheduleId: t.id, date: '2026-12-14', startMinute: 600, durationMinutes: 60, origin: 'user', status: 'pending', completedAt: null };
  assert.ok(s.checkIn(blk as never, 'done'));
}
const WORK: Record<string, (s: Store, x: string) => unknown> = {
  'a check-in': checkedIn,
  'a new line': (s, x) => s.updateBlock(s.addBlock(x, 'text')!.id, { body: 'new' }),
  'a title': (s, x) => s.updateFolder(x, { title: 'Trip to Rome' }),
  'a line’s words': (s, x) => s.updateBlock(lineOf(s, x, 'book'), { body: 'book it' }),
  'a line deleted, had back and changed': (s, x) => (s.deleteBlock(lineOf(s, x, 'book')), s.undo(), s.updateBlock(lineOf(s, x, 'book'), { body: 'book it' })),
};
/** An idea as a phone shows it, and as the server's live rows in one Space have it. */
const onPhone = (s: Store, x: string) => ({
  title: s.getState().folders[x]?.title,
  lines: Object.values(s.getState().blocks).filter((b) => b.folderId === x).map((b) => b.body).sort(),
  times: Object.values(s.getState().schedules).filter((t) => t.folderId === x).length,
  checkIns: Object.values(s.getState().occurrences).filter((o) => o.goalId === x).length,
});
const onServer = (srv: FakeServer, space: string, x: string) => {
  const of = (t: string) => [...srv.rows[t].values()].filter((r) => r.space_id === space && r.folder_id === x && r.deleted_at === null);
  return { title: srv.rows.folders.get(`${space}|${x}`)?.title, lines: of('blocks').map((b) => String(b.body)).sort(), times: of('schedules').length, checkIns: of('occurrences').length };
};

test('whole: an idea moved on my other phone while this one had work to send — the work goes where the idea is now, and it lives only there', async () => {
  for (const to of ['Two', 'no Space']) for (const [what, work] of Object.entries(WORK)) {
    const why = `${what}, moved to ${to}`;
    const srv = new FakeServer();
    const { p, q, two, x } = await onTwoPhones(srv);
    p.store.setFolderSpaces(x, to === 'Two' ? [two] : []);
    await p.sync.now();
    work(q.store, x);
    const want = onPhone(q.store, x);
    for (const s of [q, q, p, p, q]) assert.equal(await s.sync.now(), true, why);
    const home = to === 'Two' ? serverOf(p.store, two) : String(srv.own('u-a').find((s) => s.unsorted)!.id);
    assert.deepEqual(live(srv, x), [home], `${why}: one live copy, where it moved`);
    assert.deepEqual(onServer(srv, home!, x), want, `${why}: with the work in it`);
    for (const s of [q, p]) {
      assert.deepEqual(onPhone(s.store, x), want, why);
      assert.deepEqual(spaceNames(s.store, x), to === 'Two' ? ['Two'] : [], why);
      assert.deepEqual(s.store.pendingPushes(10), [], why);
    }
  }
});

test('whole: an idea with no other copy deleted on my other phone while this one had work to send — it comes back whole, where it was', async () => {
  for (const inTwo of [false, true]) for (const [what, work] of Object.entries(WORK)) {
    const why = `${what}, ${inTwo ? 'also in Two' : 'only in One'}`;
    const srv = new FakeServer();
    const { p, q, one, two, x } = await onTwoPhones(srv);
    if (inTwo) p.store.addToSpace([x], two);
    await p.sync.now();
    await q.sync.now();
    p.store.deleteFolder(x);
    await p.sync.now();
    assert.deepEqual(live(srv, x), [], why);
    work(q.store, x);
    const want = onPhone(q.store, x);
    for (const s of [q, q, p, p, q]) assert.equal(await s.sync.now(), true, why);
    const home = serverOf(p.store, one)!;
    assert.deepEqual(live(srv, x), [home], `${why}: one live copy, where it was`);
    assert.deepEqual(onServer(srv, home, x), want, `${why}: whole, with the work in it`);
    for (const s of [q, p]) {
      assert.deepEqual(onPhone(s.store, x), want, why);
      assert.ok(spaceNames(s.store, x).includes('One'), why);
      assert.deepEqual(s.store.pendingPushes(10), [], why);
    }
  }
});

// ── The same idea live in two Spaces, and the copy this phone shows goes ─────────────────────────────────────────────

/** What Ed did on this phone with no signal, to the copy of X in Yard; and what that makes of the copy that stays. */
const ON_YARDS: Record<string, { edit(s: Store): unknown; fields?: [string, Row]; adds?: [string, Row] }> = {
  'nothing': { edit: () => {} },
  'a title': { edit: (s) => s.updateFolder('x', { title: 'Ed’s title' }), fields: ['x', { title: 'Ed’s title' }] },
  'how urgent it is': { edit: (s) => s.setUrgency('x', 3), fields: ['x', { gravity: 3 }] },
  'a line’s words': { edit: (s) => s.updateBlock('la', { body: 'Ed’s words' }), fields: ['la', { body: 'Ed’s words' }] },
  'a pin': { edit: (s) => s.setNotePinned('la', true), fields: ['la', { pinned: 1 }] },
  'a line deleted': { edit: (s) => s.deleteBlock('la') },
  'a new line': { edit: (s) => s.updateBlock(s.addBlock('x', 'text')!.id, { body: 'Ed’s line' }), adds: ['blocks', { body: 'Ed’s line' }] },
  'a new check-in': { edit: (s) => checkedIn(s, 'x', 'ls'), adds: ['occurrences', { date: '2026-12-14', schedule_id: 'ls' }] },
  'a new check-in, for a time only Yard’s has': { edit: (s) => checkedIn(s, 'x', 'lt'), adds: ['occurrences', { date: '2026-12-14', schedule_id: null }] },
};
/** Its live rows of X in a Space, but for who changed them last and when, and the colour an urgency has. */
const wordsIn = (srv: FakeServer, space: string): Row[] =>
  rowsIn(srv, space).filter((r) => r.deleted_at === null).map(({ created_by: _c, updated_by: _u, updated_at: _a, touched_at: _t, edited_at: _e, color: _k, ...r }) => r);
/** Another Space of Ed's: his own, or his and shared with Pat. */
function spaceOfEds(srv: FakeServer, id: string, name: string, personal: boolean) {
  srv.spaces.set(id, { id, name, color: 't', symbol: null, owner_id: 'u-ed', personal, unsorted: false, client_ref: null });
  srv.members.push({ space_id: id, user_id: 'u-ed', role: 'owner', display_name: 'Ed', joined: srv.txid++ });
  if (!personal) srv.members.push({ space_id: id, user_id: 'u-pat', role: 'editor', display_name: 'Pat', joined: srv.txid++ });
}
/** A copy of X with a line and a time more. */
function yardsCopy(space: string, by: string, words: string) {
  const c = serverCopy(space, by, words, 'l');
  c.blocks.push({ ...c.blocks[1], id: 'lc', body: 'only in Yard' });
  c.schedules.push({ ...c.schedules[0], id: 'lt', start_minute: 700 });
  return c;
}
/**
 * X live in Yard, which Ed's phone shows (a line and a time more than the other has), and in `kept`, in other words. When Yard's
 * goes, or Ed stops seeing Yard, the server sends the other again, as its triggers do (supabase/tests has the real ones).
 */
async function yardsAnd(srv: FakeServer, kept: string, whole: boolean) {
  const { r, calls } = recording(srv, 'u-ed');
  const stays = serverCopy(kept, 'u-ed', 'Kept', 'l');
  const goes = yardsCopy('yard', 'u-olive', 'Yard’s one');
  const again = () => land(srv, [Object.fromEntries(Object.keys(stays).map((t) => [t, [...srv.rows[t].values()].filter((x) => x.space_id === kept && x.deleted_at === null)]))]);
  const ed = phone(srv, 'u-ed', { ...r, leave: async (s) => (await r.leave(s), again()) });
  if (whole) await ed.sync.enableWhole();
  land(srv, [stays]);
  await ed.sync.now();
  land(srv, [goes]);
  await ed.sync.now();
  assert.equal(shown(ed.store).title, 'Yard’s one');
  calls.length = 0;
  return { ed, calls, again, goes };
}
const GOES: Record<string, (srv: FakeServer, w: Awaited<ReturnType<typeof yardsAnd>>) => unknown> = {
  'someone deletes Yard’s': (srv, w) => {
    land(srv, [Object.fromEntries(Object.entries(w.goes).map(([t, rows]) => [t, rows.map((x) => ({ ...x, deleted_at: 'now' }))]))]);
    w.again();
  },
  'Ed is removed from Yard': (srv, w) => (srv.unmember('yard', 'u-ed'), w.again()),
  'Ed leaves Yard': (_srv, w) => w.ed.sync.leave(Object.values(w.ed.store.getState().spaces).find((s) => s.name === 'Yard')!.id),
};

test('one of two live copies goes while this phone has an edit to it not sent yet — the edit reaches the one that stays, and all else there is as it was', async () => {
  for (const [kept, whole] of [['den', true], ['eds', true], ['club', true], ['club', false]] as const) {
    for (const [what, { edit, fields, adds }] of Object.entries(ON_YARDS)) for (const [how, go] of Object.entries(GOES)) for (const alsoThere of [false, true]) {
      const why = `kept in ${kept}, whole-Budge sync ${whole ? 'on' : 'off'}: ${what}, then ${how}${alsoThere ? ', and the one that stays was edited meanwhile' : ''}`;
      const srv = new FakeServer();
      oliveAndEd(srv);
      spaceOfEds(srv, 'den', 'Den', true);
      spaceOfEds(srv, 'club', 'Club', false);
      const w = await yardsAnd(srv, kept, whole);
      if (alsoThere) land(srv, [{ blocks: [{ ...srv.rows.blocks.get(`${kept}|lb`)!, body: 'edited there' }] }]);
      const before = wordsIn(srv, kept);
      edit(w.ed.store);
      await go(srv, w);
      for (let i = 0; i < 3; i++) assert.equal(await w.ed.sync.now(), true, why);

      const now = wordsIn(srv, kept);
      const known = new Set(before.map((r) => r.id));
      assert.deepEqual(now.filter((r) => known.has(r.id)), before.map((r) => (r.id === fields?.[0] ? { ...r, ...fields[1] } : r)), `${why}: the copy that stays`);
      // With Yard gone, nothing says that its other line and time went too: they can come along with an edit to the idea.
      const added = now.filter((r) => !known.has(r.id) && !(['lc', 'lt'].includes(String(r.id)) && how !== 'someone deletes Yard’s'));
      assert.deepEqual(added.map((r) => ({ t: r.t, ...Object.fromEntries(Object.keys(adds?.[1] ?? r).map((k) => [k, r[k]])) })), adds ? [{ t: adds[0], ...adds[1] }] : [], `${why}: what’s new there`);
      assert.deepEqual(live(srv, 'x').filter((s) => s !== 'yard'), [kept], `${why}: no other copy`);
      assert.deepEqual(w.ed.store.pendingPushes(10), [], why);
      const s = shown(w.ed.store);
      assert.deepEqual(
        [s.title, s.lines.filter((b) => b !== 'only in Yard'), s.times.filter((m) => m !== 700), s.checkIns],
        [now.find((r) => r.t === 'folders')!.title, now.filter((r) => r.t === 'blocks' && r.id !== 'lc').map((r) => r.body).sort(), [4], adds?.[0] === 'occurrences' ? 2 : 1],
        `${why}: the phone shows the same`,
      );
      // Nothing it sent was a delete there, nor went anywhere else.
      for (const o of w.calls.flat()) {
        assert.ok(!(o.op === 'tombstone' && o.space_id !== 'yard'), `${why}: ${JSON.stringify(o)}`);
        if (o.op === 'upsert') assert.ok(o.rows.every((r) => r.space_id === kept || r.space_id === 'yard'), `${why}: ${JSON.stringify(o)}`);
      }
    }
  }
});

test('with whole-Budge sync off, a Space goes while this phone has an edit not sent yet — nothing of an idea in no other shared Space is sent', async () => {
  for (const [what, { edit }] of Object.entries(ON_YARDS)) for (const also of ['no other Space', 'a private one', 'one linked by a sync that was on once']) {
    for (const how of ['he’s removed', 'he leaves', 'it’s his, and he stops sharing it']) {
      const why = `${what}, ${how}; also in ${also}`;
      const srv = new FakeServer();
      oliveAndEd(srv);
      spaceOfEds(srv, 'club', 'Club', false);
      spaceOfEds(srv, 'left', 'Left', true);
      const space = how.startsWith('it’s his') ? 'club' : 'yard';
      const { r, calls } = recording(srv, 'u-ed');
      const ed = phone(srv, 'u-ed', r);
      await ed.sync.now();
      land(srv, [yardsCopy(space, 'u-ed', 'Theirs')]);
      await ed.sync.now();
      const mine = also === 'no other Space' ? null : ed.store.createSpace('Den', '#444444')!.id;
      if (mine) ed.store.addToSpace(['x'], mine);
      if (also.startsWith('one linked')) {
        const s = syncState(ed.store);
        ed.store.queuePushes([], { 'sync.v1': JSON.stringify({ ...s, spaces: { ...s.spaces, [mine!]: { server: 'left', owner: true, personal: true } } }) });
      }
      await ed.sync.now();
      calls.length = 0;
      edit(ed.store);
      const had = shown(ed.store);
      const id = Object.keys(syncState(ed.store).spaces).find((x) => serverOf(ed.store, x) === space)!;
      if (how === 'he’s removed') srv.unmember('yard', 'u-ed');
      else await ed.sync.leave(id);
      for (let i = 0; i < 3; i++) assert.equal(await ed.sync.now(), true, why);
      assert.deepEqual(calls, [], `${why}: nothing is sent`);
      assert.deepEqual(live(srv, 'x').filter((s) => s !== space), [], why);
      assert.deepEqual(ed.store.pendingPushes(10), [], why);
      // It stays on his phone, with the edit, unless it was only in that Space and he left it, or had nothing unsent.
      if (!mine && (how === 'he leaves' || (how === 'he’s removed' && what === 'nothing'))) assert.equal(ed.store.getState().folders.x, undefined, why);
      else assert.deepEqual({ ...shown(ed.store), spaces: [] }, { ...had, spaces: [] }, why);
    }
  }
});

test('with whole-Budge sync off, a Space goes while this phone has an edit not sent yet — an idea it also has in another shared Space, with no copy there, goes there whole', async () => {
  for (const [what, { edit }] of Object.entries(ON_YARDS)) for (const how of ['he’s removed', 'he leaves', 'it’s his, and he stops sharing it']) {
    const why = `${what}, ${how}`;
    const srv = new FakeServer();
    oliveAndEd(srv);
    spaceOfEds(srv, 'club', 'Club', false);
    spaceOfEds(srv, 'barn', 'Barn', false);
    const space = how.startsWith('it’s his') ? 'barn' : 'yard';
    const ed = phone(srv, 'u-ed');
    await ed.sync.now();
    land(srv, [yardsCopy(space, 'u-ed', 'Theirs')]);
    await ed.sync.now();
    const at = (server: string) => Object.keys(syncState(ed.store).spaces).find((x) => serverOf(ed.store, x) === server)!;
    ed.store.addToSpace(['x'], at('club'));
    await ed.sync.now();
    assert.deepEqual(live(srv, 'x'), [space], why);
    edit(ed.store);
    const had = shown(ed.store);
    if (how === 'he’s removed') srv.unmember('yard', 'u-ed');
    else await ed.sync.leave(at(space));
    for (let i = 0; i < 3; i++) assert.equal(await ed.sync.now(), true, why);
    assert.deepEqual({ ...shown(ed.store), spaces: [] }, { ...had, spaces: [] }, why);
    assert.deepEqual(ed.store.pendingPushes(10), [], why);
    const there = live(srv, 'x').filter((s) => s !== 'yard');
    // As before: with nothing unsent, or when leaving is his own choice, Club may not have it until he next edits it.
    if (!there.length && (how === 'he leaves' || (how === 'he’s removed' && what === 'nothing'))) {
      ed.store.updateFolder('x', { title: had.title = 'Next' });
      await ed.sync.now();
      there.push(...live(srv, 'x').filter((s) => s !== 'yard'));
    }
    assert.deepEqual(there, ['club'], `${why}: one copy, there`);
    const now = wordsIn(srv, 'club');
    assert.deepEqual([now.find((r) => r.t === 'folders')!.title, now.filter((r) => r.t === 'blocks').map((r) => r.body).sort(), now.filter((r) => r.t === 'schedules').length, now.filter((r) => r.t === 'occurrences').length],
      [had.title, had.lines, had.times.length, had.checkIns], `${why}: whole, with the edit`);
    if (what === 'a pin') assert.equal(now.find((r) => r.id === 'la')!.pinned, 1, why);
    if (what === 'how urgent it is') assert.equal(now.find((r) => r.t === 'folders')!.gravity, 3, why);
  }
});

// ── A Space of this person's goes from the server but stays here, and has an idea that's also in a shared Space ──────

/** An idea in full, as a phone shows it: but for its ids, who changed what last, and when. */
function told(s: Store, x: string) {
  const { folders, blocks, schedules, occurrences } = s.getState();
  const f = folders[x];
  const lines = Object.values(blocks).filter((b) => b.folderId === x).sort((a, b) => a.position - b.position);
  return f && {
    title: f.title,
    urgency: f.gravity ?? null,
    lines: lines.map((b) => [b.kind, b.body, b.checked, !!b.pinned]),
    times: Object.values(schedules).filter((t) => t.folderId === x).map((t) => [t.startMinute, t.blockId ? blocks[t.blockId].body : null, t.assignedTo ?? null]).sort(),
    checkIns: Object.values(occurrences).filter((o) => o.goalId === x).map((o) => [o.date, o.startMinute, o.scheduleId ? schedules[o.scheduleId].startMinute : null]).sort(),
  };
}
/** …and as the server has it in one Space, on a phone that has seen nothing else. */
async function toldBy(srv: FakeServer, space: string) {
  const alone = new FakeServer();
  spaceOfEds(alone, space, 'S', false);
  land(alone, [Object.fromEntries(Object.entries(srv.rows).map(([t, m]) => [t, [...m.values()].filter((r) => r.space_id === space && r.deleted_at === null)]))]);
  const p = phone(alone, 'u-ed');
  await p.sync.now();
  return told(p.store, 'x');
}
const ideas = (s: Store) => Object.keys(s.getState().folders);
/** What can go: his own Den, or ideas in no Space, when he turns whole-Budge sync off; Barn, when he stops sharing it. */
const OFF = { den: 'Den', eds: null, barn: 'Barn' } as const;
/**
 * X live in `lost` (a line and a time more) and in Club, which Ed shares with Pat, each in its own words. His phone
 * shows one of them.
 */
async function ownAndClubs(lost: keyof typeof OFF, showing: string, opts: { sql?: Sql; own?: Record<string, Row[]>; remote?: (r: Remote) => Remote } = {}) {
  const srv = new FakeServer();
  oliveAndEd(srv);
  spaceOfEds(srv, 'den', 'Den', true);
  spaceOfEds(srv, 'club', 'Club', false);
  spaceOfEds(srv, 'barn', 'Barn', false);
  const { r, calls } = recording(srv, 'u-ed');
  // As the server's triggers do: when X goes from anywhere, what stays of it in Club is sent again.
  const again = () => land(srv, [Object.fromEntries(Object.entries(srv.rows).map(([t, m]) => [t, [...m.values()].filter((x) => x.space_id === 'club' && x.deleted_at === null)]))]);
  const like: Remote = {
    ...r,
    pushBatch: async (ops) => {
      const out = await r.pushBatch(ops);
      if (ops.some((o) => o.op === 'tombstone' && o.table === 'folders' && o.ids.includes('x'))) again();
      return out;
    },
    disableWhole: async () => (await r.disableWhole(), again()),
    deleteSpace: async (id) => (await r.deleteSpace(id), again()),
  };
  const remote = opts.remote?.(like) ?? like;
  const ed = phone(srv, 'u-ed', remote, { sql: opts.sql });
  if (lost !== 'barn') await ed.sync.enableWhole();
  const copies: Record<string, Record<string, Row[]>> = { [lost]: opts.own ?? yardsCopy(lost, 'u-ed', 'Own'), club: serverCopy('club', 'u-pat', 'Club’s', 'l') };
  for (const space of showing === 'club' ? [lost, 'club'] : ['club', lost]) {
    land(srv, [copies[space]]);
    await ed.sync.now();
  }
  assert.equal(shown(ed.store).title, showing === 'club' ? 'Club’s' : copies[lost].folders[0].title);
  calls.length = 0;
  const at = (server: string) => Object.keys(syncState(ed.store).spaces).find((x) => serverOf(ed.store, x) === server)!;
  const barn = at('barn');
  return { srv, ed, calls, remote, at, off: (p = ed) => (lost === 'barn' ? p.sync.leave(barn) : p.sync.disableWhole()) };
}

test('turning whole-Budge sync off, or stopping sharing with it off: his own version of an idea that’s also in a shared Space stays here, as an idea of its own', async () => {
  for (const lost of ['den', 'eds', 'barn'] as const) for (const showing of ['its own', 'club']) {
    for (const [what, { edit }] of Object.entries(ON_YARDS)) for (const alsoThere of [false, true]) {
      if (showing === 'club' && what.endsWith('only Yard’s has')) continue;
      const why = `${lost} goes, the phone shows ${showing}: ${what}${alsoThere ? ', and both were edited elsewhere' : ''}`;
      const { srv, ed, off, calls } = await ownAndClubs(lost, showing);
      ed.store.setPinned('x', true);
      if (alsoThere) land(srv, ['club', lost].map((sp) => ({ blocks: [{ ...srv.rows.blocks.get(`${sp}|lb`)!, body: `${sp}, edited there` }] })));
      const before = wordsIn(srv, 'club');
      const [own, clubs] = [(await toldBy(srv, lost))!, (await toldBy(srv, 'club'))!];
      edit(ed.store);
      const had = told(ed.store, 'x')!;
      if (showing === 'club') {
        // (It still shows the line and the time that only the other has: they came first, and nothing took them away.)
        had.lines = had.lines.filter((l) => l[1] !== 'only in Yard');
        had.times = had.times.filter((t) => t[0] !== 700);
      }
      if (alsoThere) had.lines = had.lines.map((l) => [l[0], /: b$/.test(String(l[1])) ? `${showing === 'club' ? 'club' : lost}, edited there` : l[1], l[2], l[3]]);
      await off();
      for (let i = 0; i < 3; i++) {
        const other = ideas(ed.store).filter((f) => f !== 'x');
        assert.equal(other.length, 1, `${why}: one more idea`);
        assert.deepEqual(told(ed.store, other[0]), showing === 'club' ? own : had, `${why}: his own version`);
        assert.deepEqual(spaceNames(ed.store, other[0]), OFF[lost] ? [OFF[lost]] : [], `${why}: where it was`);
        assert.deepEqual(told(ed.store, 'x'), showing === 'club' ? had : clubs, `${why}: Club’s`);
        assert.deepEqual(spaceNames(ed.store, 'x'), ['Club'], why);
        assert.deepEqual([ed.store.getState().folders.x.pinned, ed.store.getState().folders[other[0]].pinned], [true, false], `${why}: the pin stays on it`);
        assert.deepEqual([live(srv, 'x'), live(srv, other[0])], [['club'], []], `${why}: only Club’s is on the server`);
        // A check-in is found by its time and day, or that day would show twice.
        for (const o of Object.values(ed.store.getState().occurrences)) if (o.date === '2026-12-14') assert.equal(o.id, `${o.scheduleId}@${o.date}`, why);
        assert.equal(await ed.sync.now(), true, why);
      }
      assert.deepEqual(ed.store.pendingPushes(10), [], why);
      if (showing !== 'club') {
        assert.deepEqual(wordsIn(srv, 'club'), before, `${why}: Club’s is as it was`);
        for (const o of calls.flat()) assert.ok(!JSON.stringify(o).includes('"club"'), `${why}: ${JSON.stringify(o)}`);
      } else assert.deepEqual(await toldBy(srv, 'club'), had, `${why}: Club’s has his edit to it`);

      // They're two ideas from here on: only Club's goes to anyone.
      calls.length = 0;
      const other = ideas(ed.store).find((f) => f !== 'x')!;
      ed.store.updateFolder(other, { title: 'Mine alone' });
      await ed.sync.now();
      assert.deepEqual(calls, [], why);
      ed.store.updateFolder('x', { title: 'For Club' });
      await ed.sync.now();
      assert.equal(srv.rows.folders.get('club|x')!.title, 'For Club', why);
    }
  }
});

test('…and when the two are the same, word for word, there’s no second idea', async () => {
  for (const lost of ['den', 'eds', 'barn'] as const) for (const showing of ['its own', 'club']) {
    const why = `${lost} goes, the phone shows ${showing}`;
    // The same words; when it was made and changed, its lines' ids, and who a time is for say nothing new.
    const own = serverCopy(lost, 'u-ed', 'Club’s', 'k');
    own.folders[0] = { ...own.folders[0], touched_at: 7, created_at: 7 };
    own.blocks = own.blocks.map((b) => ({ ...b, edited_at: 7, position: Number(b.position) + 1 })).reverse();
    const { srv, ed, off } = await ownAndClubs(lost, showing, { own });
    srv.rows.schedules.set('club|ls', { ...srv.rows.schedules.get('club|ls')!, assigned_to: 'u-pat' });
    const before = wordsIn(srv, 'club');
    await off();
    for (let i = 0; i < 3; i++) assert.equal(await ed.sync.now(), true, why);
    assert.deepEqual(ideas(ed.store), ['x'], why);
    assert.ok(spaceNames(ed.store, 'x').includes('Club'), why);
    assert.deepEqual(told(ed.store, 'x')!.lines.map((l) => l[1]), ['Club’s: a', 'Club’s: b'], why);
    assert.deepEqual(wordsIn(srv, 'club'), before, why);
    assert.deepEqual(live(srv, 'x'), ['club'], why);
  }
});

test('…and anything that isn’t the same in the two makes one', async () => {
  const DIFFERS: Record<string, (own: Record<string, Row[]>) => unknown> = {
    'the title': (c) => (c.folders[0].title = 'club’s'),
    'its symbol': (c) => (c.folders[0].symbol = 'star'),
    'how urgent it is': (c) => (c.folders[0].gravity = 3),
    'it’s done': (c) => (c.folders[0].completed_at = 5),
    'a line’s words': (c) => (c.blocks[0].body = 'club’s: a'),
    'a line’s checked': (c) => (c.blocks[0].checked = 1),
    'a line’s kind': (c) => (c.blocks[0].kind = 'text'),
    'a line’s pinned': (c) => (c.blocks[0].pinned = 1),
    'a line’s place': (c) => (c.blocks[0].position = 9999),
    'a line more': (c) => c.blocks.push({ ...c.blocks[0], id: 'lz' }),
    'a line less': (c) => c.blocks.pop(),
    'when it is': (c) => (c.schedules[0].start_minute = 7),
    'which line has a time': (c) => (c.schedules[0].block_id = 'la'),
    'it’s for him': (c) => (c.schedules[0].assigned_to = 'u-ed'),
    'a check-in less': (c) => c.occurrences.pop(),
    'how a check-in went': (c) => (c.occurrences[0].status = 'skipped'),
    'which time a check-in is for': (c) => (c.occurrences[0].schedule_id = null),
  };
  for (const [what, change] of Object.entries(DIFFERS)) for (const showing of ['its own', 'club']) {
    const why = `${what}, the phone shows ${showing}`;
    const own = serverCopy('den', 'u-ed', 'Club’s', 'l');
    change(own);
    const { srv, ed, off } = await ownAndClubs('den', what === 'the title' ? showing : 'club', { own }).catch((e) => assert.fail(`${why}: ${e}`));
    const want = await toldBy(srv, 'den');
    await off();
    const other = ideas(ed.store).filter((f) => f !== 'x');
    assert.equal(other.length, 1, why);
    assert.deepEqual(told(ed.store, other[0]), want, why);
  }
});

test('…and if everything can’t be read first, nothing changes, here or there', async () => {
  for (const lost of ['den', 'eds', 'barn'] as const) for (const showing of ['its own', 'club']) {
    const why = `${lost} goes, the phone shows ${showing}`;
    let down = false;
    const { srv, ed, off, calls } = await ownAndClubs(lost, showing, {
      remote: (r) => ({ ...r, pull: async (c) => (down ? Promise.reject(new Error('offline')) : r.pull(c)) }),
    });
    ed.store.updateFolder('x', { title: 'Edited' });
    const had = JSON.stringify([ed.store.getState(), ed.store.pendingPushes(100)]);
    const there = JSON.stringify([[...srv.spaces], Object.values(srv.rows).map((m) => [...m])]);
    down = true;
    await assert.rejects(off(), /offline/, why);
    assert.equal(JSON.stringify([ed.store.getState(), ed.store.pendingPushes(100)]), had, why);
    assert.equal(JSON.stringify([[...srv.spaces], Object.values(srv.rows).map((m) => [...m])]), there, why);
    assert.deepEqual(calls, [], why);
    down = false;
    await off();
    assert.equal(ideas(ed.store).length, 2, why);
  }
});

test('…and interrupted at any point, then tried again, it makes only one', async () => {
  for (const lost of ['den', 'eds', 'barn'] as const) for (const showing of ['its own', 'club']) for (const synced of [false, true]) {
    for (const at of ['its own changes not sent', 'the delete not reached', 'the delete done, but its answer lost', 'the app killed before the delete', 'the app killed as it sent its own changes']) {
      const why = `${lost} goes, the phone shows ${showing}: ${at}${synced ? ', and it synced before trying again' : ''}`;
      const dir = mkdtempSync(join(tmpdir(), 'budge-own-'));
      try {
        const file = join(dir, 'budge2.db');
        let broken = false;
        let killed!: () => void;
        const kill = new Promise<void>((ok) => (killed = ok));
        const cut = async (call: () => Promise<void>): Promise<void> => {
          if (!broken) return call();
          if (at.startsWith('the app killed before')) return killed(), new Promise(() => {});
          if (at.endsWith('answer lost')) await call();
          if (at.startsWith('the delete')) throw new Error('offline');
          return call();
        };
        const w = await ownAndClubs(lost, showing, {
          sql: openNodeSql(file),
          remote: (r) => ({
            ...r,
            pushBatch: async (ops) => {
              if (broken && at === 'its own changes not sent') throw new Error('offline');
              if (broken && at.startsWith('the app killed as')) return killed(), new Promise(() => {});
              return r.pushBatch(ops);
            },
            disableWhole: () => cut(r.disableWhole),
            deleteSpace: (id) => cut(() => r.deleteSpace(id)),
          }),
        });
        w.ed.store.updateFolder('x', { title: 'Edited' });
        const own = showing === 'club' ? await toldBy(w.srv, lost) : told(w.ed.store, 'x');
        const clubs = (await toldBy(w.srv, 'club'))!;
        if (showing === 'club') clubs.title = 'Edited';
        broken = true;
        const tried = w.off().then(() => assert.fail(`${why}: it went through`), (e) => assert.match(String(e), /offline/, why));
        await Promise.race([tried, kill]);
        broken = false;
        // A killed app starts again on what it had saved.
        const ed = at.startsWith('the app killed') ? phone(w.srv, 'u-ed', w.remote, { sql: openNodeSql(file) }) : w.ed;
        const two = async (when: string) => {
          const other = ideas(ed.store).filter((f) => f !== 'x');
          assert.equal(other.length, 1, `${why}, ${when}`);
          assert.deepEqual([told(ed.store, other[0]), told(ed.store, 'x')], [own, clubs], `${why}, ${when}`);
          assert.deepEqual([spaceNames(ed.store, other[0]), spaceNames(ed.store, 'x')], [OFF[lost] ? [OFF[lost]] : [], ['Club']], `${why}, ${when}`);
        };
        await two('before trying again');
        if (synced) {
          for (let i = 0; i < 2; i++) assert.equal(await ed.sync.now(), true, why);
          await two('after a sync');
          assert.deepEqual(await toldBy(w.srv, 'club'), clubs, why);
          if (!at.endsWith('answer lost')) {
            // Still on the server, then: as the same two ideas, for his other phones and anyone else there.
            const other = ideas(ed.store).find((f) => f !== 'x')!;
            assert.deepEqual([live(w.srv, 'x'), live(w.srv, other)], [['club'], [lost]], why);
          }
        }
        await w.off(ed);
        for (let i = 0; i < 2; i++) assert.equal(await ed.sync.now(), true, why);
        await two('at the end');
        assert.deepEqual(await toldBy(w.srv, 'club'), clubs, why);
        assert.deepEqual(live(w.srv, 'x'), ['club'], why);
        assert.deepEqual(ed.store.pendingPushes(10), [], why);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  }
});

test('…and if it’s cut off before the delete, a new phone of his has the same two ideas, in the same Spaces, and nothing is sent twice', async () => {
  const { srv, ed, calls, at } = await ownAndClubs('den', 'club', { remote: (r) => ({ ...r, disableWhole: () => Promise.reject(new Error('offline')) }) });
  for (const id of ['cot', 'shed']) spaceOfEds(srv, id, id, true);
  land(srv, [yardsCopy('cot', 'u-ed', 'Own')], ['den', 'cot'].map((space_id) => ({ owner_id: 'u-ed', space_id, folder_id: 'x', deleted_at: null })));
  land(srv, [serverCopy('club', 'u-pat', 'Club’s', 'l')]);
  await ed.sync.now();
  ed.store.addToSpace(['x'], at('shed'));
  await ed.sync.now();
  await assert.rejects(ed.sync.disableWhole(), /offline/);
  calls.length = 0;
  const other = ideas(ed.store).find((f) => f !== 'x')!;
  ed.store.updateFolder('x', { title: 'Club’s, edited' });
  ed.store.updateFolder(other, { title: 'Own, edited' });
  for (let i = 0; i < 2; i++) await ed.sync.now();
  // Just the two edits, each to where that idea lives.
  assert.deepEqual(calls.flat().map((o) => [opName(o), (o as { space_id?: string }).space_id]).sort(), [['patch folders', 'club'], ['patch folders', live(srv, other)[0]]].sort());
  assert.equal(live(srv, other).length, 1);
  const fresh = phone(srv, 'u-ed');
  await fresh.sync.enableWhole();
  for (const p of [ed, fresh]) {
    assert.deepEqual([spaceNames(p.store, 'x'), spaceNames(p.store, other)], [['Club'], ['Den', 'cot', 'shed']]);
    assert.deepEqual([p.store.getState().folders.x.title, p.store.getState().folders[other].title], ['Club’s, edited', 'Own, edited']);
  }

  // The same words in both, so there's one idea: what he changes from here on is Club's, if it was cut off too.
  const w = await ownAndClubs('den', 'its own', { own: serverCopy('den', 'u-ed', 'Club’s', 'l'), remote: (r) => ({ ...r, disableWhole: () => Promise.reject(new Error('offline')) }) });
  await assert.rejects(w.ed.sync.disableWhole(), /offline/);
  w.ed.store.updateFolder('x', { title: 'For Club' });
  await w.ed.sync.now();
  assert.deepEqual([w.srv.rows.folders.get('club|x')!.title, w.srv.rows.folders.get('den|x')!.title], ['For Club', 'Club’s']);
});

test('…and when this phone hasn’t shown Club’s yet, because of its own work on the idea', async () => {
  for (const lost of ['den', 'barn'] as const) {
    const srv = new FakeServer();
    oliveAndEd(srv);
    spaceOfEds(srv, 'den', 'Den', true);
    spaceOfEds(srv, 'club', 'Club', false);
    spaceOfEds(srv, 'barn', 'Barn', false);
    const ed = phone(srv, 'u-ed');
    if (lost === 'den') await ed.sync.enableWhole();
    land(srv, [yardsCopy(lost, 'u-ed', 'Own')]);
    await ed.sync.now();
    const own = told(ed.store, 'x');
    ed.store.deleteFolder('x');
    ed.store.undo(); // had back, all of it waiting to be sent
    land(srv, [serverCopy('club', 'u-pat', 'Club’s', 'l')]);
    const clubs = await toldBy(srv, 'club');
    if (lost === 'den') await ed.sync.disableWhole();
    else await ed.sync.leave(Object.keys(syncState(ed.store).spaces).find((x) => serverOf(ed.store, x) === 'barn')!);
    const other = ideas(ed.store).filter((f) => f !== 'x');
    assert.equal(other.length, 1, lost);
    assert.deepEqual([told(ed.store, 'x'), spaceNames(ed.store, 'x')], [clubs, ['Club']], lost);
    assert.deepEqual([told(ed.store, other[0]), spaceNames(ed.store, other[0])], [own, [OFF[lost]]], lost);
    ed.store.updateFolder('x', { title: 'For Club' });
    await ed.sync.now();
    assert.deepEqual(await toldBy(srv, 'club'), { ...clubs, title: 'For Club' }, lost);
  }
});

test('…and if what was read couldn’t be used, or he’s signed out, nothing is deleted', async () => {
  for (const lost of ['den', 'barn'] as const) for (const how of ['everything here was replaced meanwhile', 'signed out']) {
    let during: (() => void) | null = null;
    let me: string | null = 'u-ed';
    const { srv, ed, off } = await ownAndClubs(lost, 'club', {
      remote: (r) => ({ ...r, me: () => me, pull: async (c) => {
        const out = await r.pull(c);
        during?.();
        return out;
      } }),
    });
    during = () => (how === 'signed out' ? (me = null) : ed.store.deleteEverything());
    await assert.rejects(off(), /read everything/, `${lost}, ${how}`);
    assert.deepEqual(live(srv, 'x').sort(), ['club', lost].sort(), `${lost}, ${how}`);
  }
});

test('…and if what was read can’t be saved here, nothing is deleted, even with only one copy of everything', async () => {
  const srv = new FakeServer();
  let full = false;
  const sql = openNodeSql(':memory:');
  const w = wholeSetup(srv, { sql: { ...sql, transaction: (fn) => (full ? assert.fail('the disk is full') : sql.transaction(fn)) } });
  await w.a.sync.enableWhole();
  await w.a.sync.now();
  land(srv, [{ folders: [{ ...srv.rows.folders.get(`${live(srv, w.loose.id)[0]}|${w.loose.id}`)!, title: 'Edited on another phone' }] }]);
  full = true;
  await assert.rejects(w.a.sync.disableWhole(), /read everything/);
  assert.equal(live(srv, w.loose.id).length, 1);
});

test('…and what he does here while it’s being done goes to the copy he did it to, and a sync asked for meanwhile waits its turn', async () => {
  for (const lost of ['den', 'eds', 'barn'] as const) for (const showing of ['its own', 'club']) for (const during of ['the pull', 'the delete']) {
    const why = `${lost} goes, the phone shows ${showing}: during ${during}`;
    let meanwhile: (() => void) | null = null;
    let busy = false;
    const slow = async <T,>(is: string, call: () => Promise<T>): Promise<T> => {
      assert.ok(!busy, `${why}: two calls at once`);
      busy = true;
      const out = await call();
      if (is === during) {
        meanwhile?.();
        meanwhile = null;
        await new Promise((ok) => setTimeout(ok, 5));
      }
      busy = false;
      return out;
    };
    const { srv, ed, off } = await ownAndClubs(lost, showing, {
      remote: (r) => ({
        ...r,
        pull: (c) => slow('the pull', () => r.pull(c)),
        pushBatch: (o) => slow('a push', () => r.pushBatch(o)),
        disableWhole: () => slow('the delete', r.disableWhole),
        deleteSpace: (id) => slow('the delete', () => r.deleteSpace(id)),
      }),
    });
    const [own, clubs] = [(await toldBy(srv, lost))!, (await toldBy(srv, 'club'))!];
    let asked: Promise<boolean> | null = null;
    meanwhile = () => {
      ed.store.updateFolder('x', { title: 'Typed meanwhile' });
      asked = ed.sync.now();
    };
    if (during === 'the delete') void ed.sync.now(); // one is under way already
    await off();
    assert.equal(await asked, true, why);
    for (let i = 0; i < 2; i++) assert.equal(await ed.sync.now(), true, why);
    // Once the two are apart, X is Club's.
    const his = showing === 'club' || during === 'the delete' ? clubs : own;
    his.title = 'Typed meanwhile';
    const other = ideas(ed.store).filter((f) => f !== 'x');
    assert.equal(other.length, 1, why);
    assert.deepEqual([told(ed.store, other[0]), told(ed.store, 'x'), await toldBy(srv, 'club')], [own, clubs, clubs], why);
    assert.deepEqual(ed.store.pendingPushes(10), [], why);
  }
});

test('…and with more than two copies, or more Spaces: each version of his own is kept once, in the Spaces of his it was in', async () => {
  const start = async (copies: Record<string, string>, then: (ed: ReturnType<typeof phone>, at: (server: string) => string, srv: FakeServer) => unknown = () => {}) => {
    const srv = new FakeServer();
    oliveAndEd(srv);
    for (const id of ['den', 'nest', 'shed']) spaceOfEds(srv, id, id, true);
    for (const id of ['club', 'gang']) spaceOfEds(srv, id, id, false);
    const ed = phone(srv, 'u-ed');
    await ed.sync.enableWhole();
    for (const [space, words] of Object.entries(copies)) {
      land(srv, [(words === 'One' ? yardsCopy : serverCopy)(space, 'u-ed', words, 'l')]);
      await ed.sync.now();
    }
    const at = (server: string) => Object.keys(syncState(ed.store).spaces).find((x) => serverOf(ed.store, x) === server)!;
    await then(ed, at, srv);
    await ed.sync.disableWhole();
    for (let i = 0; i < 2; i++) assert.equal(await ed.sync.now(), true);
    return Object.values(ed.store.getState().folders).map((f) => [f.id === 'x', f.title, spaceNames(ed.store, f.id)]).sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? 1 : -1);
  };
  const X = true;
  assert.deepEqual(await start({ den: 'One', nest: 'Two', club: 'Club’s' }), [[X, 'Club’s', ['club']], [false, 'Two', ['nest']], [false, 'One', ['den']]], 'two versions of his own');
  assert.deepEqual(await start({ den: 'One', nest: 'One', club: 'Club’s' }), [[X, 'Club’s', ['club']], [false, 'One', ['den', 'nest']]], 'the same one twice');
  assert.deepEqual(await start({ den: 'One', nest: 'Club’s', club: 'Club’s' }), [[X, 'Club’s', ['club', 'nest']], [false, 'One', ['den']]], 'one of them the same as Club’s');
  assert.deepEqual(await start({ den: 'One', club: 'Club’s' }, (ed, at) => ed.store.addToSpace(['x'], at('shed'))), [[X, 'Club’s', ['club']], [false, 'One', ['den', 'shed']]], 'also put in another Space of his');
  assert.deepEqual(await start({ den: 'Gang’s', club: 'Club’s', gang: 'Gang’s' }), [[X, 'Gang’s', ['club', 'den', 'gang']]], 'the same as one of two shared ones');
  assert.deepEqual(await start({ den: 'Gang’s', gang: 'Gang’s', club: 'Club’s' }), [[X, 'Club’s', ['club', 'den', 'gang']]], '…and the phone shows the other');
  assert.deepEqual(await start({ den: 'One', gang: 'Gang’s', club: 'Club’s' }), [[X, 'Club’s', ['club', 'gang']], [false, 'One', ['den']]], 'in two shared ones');
  assert.deepEqual(await start({ den: 'One', club: 'Club’s' }, (ed) => ed.store.deleteFolder('x')), [[false, 'One', ['den']]], 'deleted here, not sent yet: that was Club’s');
  assert.deepEqual(await start({ club: 'Club’s', den: 'One' }, (ed) => ed.store.deleteFolder('x')), [], 'deleted here, not sent yet: that was his own');
  assert.deepEqual(await start({ den: 'One', club: 'Club’s' }, (ed, at) => ed.store.setFolderSpaces('x', [at('nest')])), [[X, 'Club’s', ['nest']], [false, 'One', ['den']]], 'taken out of Club, not sent yet');
  assert.deepEqual(await start({ den: 'One', club: 'Club’s' }, (ed, at) => ed.store.deleteSpace(at('den'))), [[X, 'Club’s', ['club']], [false, 'One', []]], 'in a Space he deleted here, not sent yet');
  // Club's was deleted there while this phone had a line and a title for it: his own versions don't go there with them.
  let there!: FakeServer;
  const kept = await start({ den: 'One', nest: 'Two', club: 'Club’s' }, (ed, _at, srv) => {
    there = srv;
    ed.store.updateBlock(ed.store.addBlock('x', 'text')!.id, { body: 'For Club' });
    ed.store.updateFolder('x', { title: 'For Club' });
    land(srv, [serverCopy('club', 'u-pat', 'Club’s', 'l', 'now')]);
  });
  assert.deepEqual(kept.map(([, , spaces]) => spaces).sort(), [['den'], ['nest']], 'deleted in Club, with edits to it not sent yet');
  assert.deepEqual(live(there, 'x'), []);
  assert.deepEqual([...there.rows.blocks.values()].filter((b) => b.deleted_at === null && b.space_id === 'club').map((b) => b.body), ['For Club'], 'just the line he wrote for it');
  // Two of his own, none shared: reading everything first can change which one the phone shows, so both are kept.
  const both = await start({ den: 'One', nest: 'Two' }, async (ed, _at, srv) => {
    land(srv, [yardsCopy('den', 'u-ed', 'One')]);
    await ed.sync.now();
    assert.equal(ed.store.getState().folders.x.title, 'One');
  });
  assert.deepEqual(both.map(([, title, spaces]) => [title, spaces]).sort(), [['One', ['den']], ['Two', ['nest']]], 'two versions of his own, and none shared');
  assert.deepEqual(await start({ den: 'One', nest: 'One' }), [[X, 'One', ['den', 'nest']]], 'the same one twice, and none shared');
});

test('…and stopping sharing leaves his private Spaces as they were to look at, and who a time was for behind', async () => {
  const own = yardsCopy('barn', 'u-ed', 'Own');
  own.schedules[0].assigned_to = 'u-pat';
  own.schedules[1].assigned_to = 'u-ed';
  const { ed, off } = await ownAndClubs('barn', 'club', { own });
  const mine = ed.store.createSpace('Mine', '#444444')!.id;
  ed.store.addToSpace(['x'], mine);
  await off();
  await ed.sync.now();
  const other = ideas(ed.store).find((f) => f !== 'x')!;
  assert.deepEqual([spaceNames(ed.store, 'x'), spaceNames(ed.store, other)], [['Club'], ['Barn', 'Mine']]);
  assert.deepEqual(told(ed.store, other)!.times.map((t) => t[2]), [null, 'u-ed'], 'nobody else is there now');

  // Taken out of Club and put in Mine, not sent yet: that one is as it was here, and Barn's is its own.
  const w = await ownAndClubs('barn', 'club', { own });
  w.ed.store.setFolderSpaces('x', [w.ed.store.createSpace('Mine', '#444444')!.id]);
  const had = told(w.ed.store, 'x');
  await w.off();
  await w.ed.sync.now();
  const second = ideas(w.ed.store).find((f) => f !== 'x')!;
  assert.deepEqual([told(w.ed.store, 'x'), spaceNames(w.ed.store, 'x')], [had, ['Mine']]);
  assert.deepEqual([told(w.ed.store, second)!.title, spaceNames(w.ed.store, second)], ['Own', ['Barn']]);
  assert.deepEqual(live(w.srv, 'x'), []);
});

test('…and a copy in a Space of his own isn’t a shared one, even if a sync that was on once left it linked here: both are kept', async () => {
  const srv = new FakeServer();
  oliveAndEd(srv);
  spaceOfEds(srv, 'barn', 'Barn', false);
  spaceOfEds(srv, 'left', 'Left', true);
  const ed = phone(srv, 'u-ed');
  land(srv, [serverCopy('barn', 'u-ed', 'Barn’s', 'l'), serverCopy('left', 'u-ed', 'Left’s', 'l')]);
  await ed.sync.now();
  const left = ed.store.createSpace('Left', '#444444')!.id;
  const s = syncState(ed.store);
  ed.store.queuePushes([], { 'sync.v1': JSON.stringify({ ...s, spaces: { ...s.spaces, [left]: { server: 'left', owner: true, personal: true } } }) });
  assert.equal(told(ed.store, 'x')!.title, 'Barn’s');
  await ed.sync.leave(Object.keys(s.spaces).find((x) => serverOf(ed.store, x) === 'barn')!);
  assert.deepEqual(ideas(ed.store).map((f) => [told(ed.store, f)!.title, spaceNames(ed.store, f)]).sort(), [['Barn’s', ['Barn']], ['Left’s', ['Left']]]);
});

test('…and a line only this phone still has stays; one changed here that Club’s doesn’t have goes there, as ever', async () => {
  for (const lost of ['den', 'eds', 'barn'] as const) {
    const w = await ownAndClubs(lost, 'club');
    // Yard's copy came, and Yard went again: its other line is on no server now.
    const yards = serverCopy('yard', 'u-olive', 'Yard’s', 'l');
    land(w.srv, [{ ...yards, blocks: [...yards.blocks, { ...yards.blocks[0], id: 'ly', body: 'left over' }] }]);
    await w.ed.sync.now();
    w.srv.unmember('yard', 'u-ed');
    land(w.srv, [serverCopy('club', 'u-pat', 'Club’s', 'l')]);
    await w.ed.sync.now();
    const bodies = (f: string) => told(w.ed.store, f)!.lines.map((l) => l[1]).sort();
    assert.deepEqual(bodies('x'), ['Club’s: a', 'Club’s: b', 'left over', 'only in Yard'], lost);
    w.ed.store.updateBlock('lc', { body: 'changed for Club' });
    await w.off();
    await w.ed.sync.now();
    const other = ideas(w.ed.store).find((f) => f !== 'x')!;
    assert.deepEqual([bodies('x'), bodies(other)], [['Club’s: a', 'Club’s: b', 'changed for Club', 'left over'], ['Own: a', 'Own: b', 'only in Yard']], lost);
    assert.deepEqual((await toldBy(w.srv, 'club'))!.lines.map((l) => l[1]).sort(), ['Club’s: a', 'Club’s: b', 'changed for Club'], lost);
  }
});
