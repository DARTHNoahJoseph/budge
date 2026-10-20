import test from 'node:test';
import assert from 'node:assert/strict';
import { openNodeSql } from '../data/sqlNode';
import { createStore, type Store } from '../data/store';
import { outgoing } from '../logic/sync/outgoing';
import type { Row } from '../data/rows';
import type { Pulled } from '../logic/sync/incoming';
import { createSync, readMembers, type Remote, type Sync } from './engine';

/** An in-memory stand-in for the server: membership-checked, txid-stamped, tombstones, invites. */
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
          srv.rows[table].set(`${r.space_id}|${r.id}`, { ...r, txid: srv.txid++, updated_by: me, deleted_at: null });
        }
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

function phone(server: FakeServer, me: string): { store: Store; sync: Sync } {
  let shared = new Set<string>();
  const store = createStore(openNodeSql(':memory:'), { outgoing: (c, b, a) => outgoing(c, b, a, shared) });
  const sync = createSync(store, server.remote(me), (ids) => (shared = ids));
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
