import test from 'node:test';
import assert from 'node:assert/strict';
import { openNodeSql } from '../data/sqlNode';
import { createStore, type Store } from '../data/store';
import type { SharedMap } from '../logic/sync/outgoing';
import type { Row } from '../data/rows';
import type { Pulled } from '../logic/sync/incoming';
import { createSync, readMembers, syncHook, type Remote, type Sync } from './engine';

/**
 * An in-memory stand-in for the server: membership-checked, txid-stamped, tombstones, invites. Like PostgREST's
 * upsert, an overwrite changes only the fields it's given; a patch changes only its fields of an existing row.
 */
class FakeServer {
  txid = 1;
  spaces = new Map<string, Row>();
  members: { space_id: string; user_id: string; role: string; display_name: string; joined: number }[] = [];
  rows: Record<string, Map<string, Row>> = { folders: new Map(), blocks: new Map(), schedules: new Map(), occurrences: new Map() };
  invites = new Map<string, { space: string; used: boolean }>();
  n = 0;
  down = false;

  remote(me: string): Remote {
    const srv = this;
    const member = (space: string) => srv.members.some((m) => m.space_id === space && m.user_id === me);
    const guard = () => {
      if (srv.down) throw new Error('offline');
    };
    return {
      me: () => me,
      async pull(cursor) {
        guard();
        const lo = Number(cursor);
        const mine = srv.members.filter((m) => m.user_id === me);
        const fresh = new Set(mine.filter((m) => m.joined >= lo).map((m) => m.space_id));
        const ids = new Set(mine.map((m) => m.space_id));
        const content = (t: string) => [...srv.rows[t].values()].filter((r) => ids.has(String(r.space_id)) && (Number(r.txid) >= lo || fresh.has(String(r.space_id))));
        const out: Pulled = {
          cursor: String(srv.txid),
          spaces: [...srv.spaces.values()].filter((s) => ids.has(String(s.id))),
          members: srv.members.filter((m) => ids.has(m.space_id)).map((m) => ({ space_id: m.space_id, user_id: m.user_id, role: m.role, display_name: m.display_name })),
          folders: content('folders'), blocks: content('blocks'), schedules: content('schedules'), occurrences: content('occurrences'),
        };
        return JSON.parse(JSON.stringify(out));
      },
      async upsert(table, rows) {
        guard();
        for (const r of rows) {
          if (!member(String(r.space_id))) throw Object.assign(new Error('rls'), { code: '42501' });
          const k = `${r.space_id}|${r.id}`;
          srv.rows[table].set(k, { deleted_at: null, ...srv.rows[table].get(k), ...r, txid: srv.txid++, updated_by: me });
        }
      },
      async patch(table, space, id, fields) {
        guard();
        if (!member(space)) throw Object.assign(new Error('rls'), { code: '42501' });
        const r = srv.rows[table].get(`${space}|${id}`);
        if (!r || r.deleted_at !== null) return 0;
        srv.rows[table].set(`${space}|${id}`, { ...r, ...fields, txid: srv.txid++, updated_by: me });
        return 1;
      },
      async tombstone(table, space, ids) {
        guard();
        if (!member(space)) return;
        for (const id of ids) {
          const r = srv.rows[table].get(`${space}|${id}`);
          if (r) srv.rows[table].set(`${space}|${id}`, { ...r, deleted_at: 'now', txid: srv.txid++ });
        }
      },
      async createSpace(f) {
        guard();
        const id = `srv${++srv.n}`;
        srv.spaces.set(id, { id, ...f, owner_id: me });
        srv.members.push({ space_id: id, user_id: me, role: 'owner', display_name: '', joined: srv.txid++ });
        return id;
      },
      async updateSpace(id, f) {
        guard();
        if (member(id)) srv.spaces.set(id, { ...srv.spaces.get(id)!, ...f });
        else throw Object.assign(new Error('rls'), { code: '42501' });
      },
      async deleteSpace(id) {
        guard();
        srv.spaces.delete(id);
        srv.members = srv.members.filter((m) => m.space_id !== id);
        for (const t of Object.values(srv.rows)) for (const [k, r] of t) if (r.space_id === id) t.delete(k);
      },
      async invite(space) {
        const code = `code${++srv.n}`;
        srv.invites.set(code, { space, used: false });
        return code;
      },
      async join(code, name) {
        guard();
        const inv = srv.invites.get(code);
        if (!inv || inv.used) throw Object.assign(new Error('invite not valid'), { code: 'P0001' });
        inv.used = true;
        srv.members.push({ space_id: inv.space, user_id: me, role: 'editor', display_name: name, joined: srv.txid++ });
        return inv.space;
      },
      async leave(space) {
        srv.members = srv.members.filter((m) => !(m.space_id === space && m.user_id === me));
      },
    };
  }
}

function phone(server: FakeServer, me: string, remote: Remote = server.remote(me)): { store: Store; sync: Sync } {
  let shared: SharedMap = new Map();
  const store = createStore(openNodeSql(':memory:'), { outgoing: syncHook(() => shared) });
  const sync = createSync(store, remote, (m) => (shared = m));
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
  const r = srv.remote('u-olive');
  const up = r.upsert;
  let refuse = true;
  r.upsert = async (t, rows) => { if (t === 'blocks' && refuse) throw Object.assign(new Error('fk'), { code: '23503' }); return up(t, rows); };
  const olive = phone(srv, 'u-olive', r);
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
  const r = srv.remote('u-olive');
  const up = r.upsert;
  let refuse = true;
  r.upsert = async (t, rows) => {
    if (refuse) throw Object.assign(new Error('x'), { code: '23514' });
    return up(t, rows);
  };
  const olive = phone(srv, 'u-olive', r);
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
