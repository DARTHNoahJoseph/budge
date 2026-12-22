/**
 * The app's real store and sync engine, as several people's phones, against the server's real functions on a local
 * Postgres. The other tests check each half against a stand-in for the other; what goes wrong between the two shows
 * only here.
 *
 * run.sh compiles and runs this, with the database it starts: PHONES_PSQL is the psql to use, PHONES_DB how to connect.
 */
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { openNodeSql } from '../../src/data/sqlNode';
import { createStore, type Store } from '../../src/data/store';
import { createSync, syncHook, type BatchResult, type Remote, type Sync } from '../../src/sync/engine';
import type { SharedMap } from '../../src/logic/sync/outgoing';
import type { Pulled } from '../../src/logic/sync/incoming';

const PSQL = process.env.PHONES_PSQL!;
const DB = process.env.PHONES_DB!;

// ── The server ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** Runs a script as the tables' owner. An error rejects with its SQLSTATE in `code`, as the phone's client gives it. */
function sql(script: string): Promise<string> {
  return new Promise((ok, no) => {
    const p = execFile(PSQL, [DB, '-XAtq', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose'], { maxBuffer: 1 << 28 }, (err, out, said) => {
      if (!err) return ok(out.trim());
      const [, code = '', msg = said] = /ERROR: +(\w{5}): (.*)/.exec(said) ?? [];
      no(Object.assign(new Error(msg || String(err)), { code }));
    });
    p.stdin!.end(script);
  });
}
const lit = (s: string | null) => (s === null ? 'null' : `'${s.replace(/'/g, "''")}'`);
/** One request, as the API makes it: one transaction, as the signed-in person (or an AI app of theirs, `client`). */
function as(who: string, stmt: string, client?: string): Promise<string> {
  const claims = JSON.stringify({ sub: who, role: 'authenticated', ...(client ? { client_id: client } : {}) });
  return sql(`begin; set local role authenticated; set local request.jwt.claims = ${lit(claims)}; ${stmt}; commit;`);
}
/** Sessions `open` began. A test that fails midway leaves its own open, which would hold up the rest, and never let this exit. */
const sessions = new Set<ChildProcess>();
afterEach(() => sessions.forEach((p) => p.kill()));
/** A session with a transaction left open after `script`, until `end` commits it. */
async function open(script: string): Promise<{ say(more: string): void; end(): Promise<void> }> {
  const p = spawn(PSQL, [DB, '-XAtq', '-v', 'ON_ERROR_STOP=1'], { stdio: ['pipe', 'pipe', 'inherit'] });
  sessions.add(p);
  const over = new Promise<void>((ok) => p.on('exit', () => (sessions.delete(p), ok())));
  await new Promise<void>((ok, no) => {
    p.stdout.on('data', (d) => String(d).includes('ready') && ok());
    void over.then(() => no(new Error(`the session ended: ${script}`)));
    p.stdin.write(`begin; ${script};\n\\echo ready\n`);
  });
  return { say: (more) => void p.stdin.write(`${more};\n`), end: () => (p.stdin.end('commit;\n'), over) };
}
/** Someone else's write, of nothing to do with these phones, that has begun and isn't finished yet. */
const olderWrite = () => open('select pg_current_xact_id()');
/** Resolves once n sessions wait on a lock. */
async function waiting(n: number): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (Number(await sql("select count(*) from pg_stat_activity where wait_event_type = 'Lock'")) >= n) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`${n} sessions never got to wait on a lock`);
}
const GATE = 4242; // the lock a held batch waits on, its work done and not committed

/** An idea, by what's live in it: a line as "book", a to-do as "[] book", a pinned one as "* book"; a time as "600 +20". */
interface Copy { title: string; urgency: number | null; lines: string[]; times: string[]; checkIns: number }
const asLine = (body: string, kind: string, pinned: unknown) => `${Number(pinned) ? '* ' : ''}${kind === 'check' ? '[] ' : ''}${body}`;
const asTime = (start: unknown, travel: unknown) => `${start}${travel ? ` +${travel}` : ''}`;
/** One copy of an idea, as the server has it in a Space. */
async function copy(space: string, f: string): Promise<Copy | null> {
  const live = (t: string, by: string) =>
    `(select coalesce(jsonb_agg(to_jsonb(r) order by ${by}), '[]') from public.${t} r where r.space_id = d.space_id and r.folder_id = d.id and r.deleted_at is null)`;
  const c = JSON.parse(await sql(`select coalesce((select to_jsonb(d) || jsonb_build_object('lines', ${live('blocks', 'r.position')},
    'times', ${live('schedules', 'r.start_minute')}, 'checkIns', ${live('occurrences', 'r.id')})
    from public.folders d where d.space_id = ${lit(space)} and d.id = ${lit(f)} and d.deleted_at is null), 'null')`));
  return c && {
    title: c.title,
    urgency: c.gravity,
    lines: c.lines.map((l: Record<string, string>) => asLine(l.body, l.kind, l.pinned)),
    times: c.times.map((t: Record<string, unknown>) => asTime(t.start_minute, t.travel_minutes)),
    checkIns: c.checkIns.length,
  };
}
/** The names of the Spaces an idea is live in. */
const liveIn = async (f: string) => JSON.parse(await sql(`select coalesce(jsonb_agg(s.name order by s.name), '[]') from public.folders d
  join public.spaces s on s.id = d.space_id where d.id = ${lit(f)} and d.deleted_at is null`)) as string[];
const person = async () => {
  const id = randomUUID();
  await sql(`insert into auth.users (id) values (${lit(id)})`);
  return id;
};

// ── The phones ──────────────────────────────────────────────────────────────────────────────────────────────────────

interface Phone {
  me: string;
  store: Store;
  sync: Sync;
  /** The next batch does its work, then waits for GATE before it commits. */
  hold: boolean;
  /** The next delete of a Space, or of everything of theirs, never reaches the server. */
  cut?: boolean;
  /** The SQLSTATE of each batch that failed. */
  failed: string[];
}

/** What src/sync/remote.ts asks of the server, asked of this one. */
function remote(p: Phone): Remote {
  const run = (stmt: string) => as(p.me, stmt);
  const reach = () => {
    if (!p.cut) return;
    p.cut = false;
    throw new Error('no signal');
  };
  return {
    me: () => p.me,
    pull: async (cursor) => JSON.parse(await run(`select public.pull_whole(${lit(cursor)})`)) as Pulled,
    async pushBatch(ops) {
      const wait = p.hold ? `; do $$ begin perform pg_advisory_xact_lock(${GATE}); end $$` : '';
      p.hold = false;
      try {
        return (JSON.parse(await run(`select public.push_batch(${lit(JSON.stringify(ops))}::jsonb)${wait}`)) as { results: BatchResult[] }).results;
      } catch (e) {
        p.failed.push((e as { code: string }).code);
        throw e;
      }
    },
    createSpace(f) {
      const cols = Object.entries(f).filter(([, v]) => v !== undefined);
      const value = (v: unknown) => (typeof v === 'boolean' ? String(v) : lit(v as string | null));
      return run(`insert into public.spaces (${cols.map(([k]) => k).join(', ')}) values (${cols.map(([, v]) => value(v)).join(', ')}) returning id`);
    },
    updateSpace: async (id) => void (await run(`update public.spaces set personal = true where id = ${lit(id)}`)),
    sharePersonal: async (id) => void (await run(`select public.share_personal(${lit(id)})`)),
    deleteSpace: async (id) => void (reach(), await run(`delete from public.spaces where id = ${lit(id)}`)),
    removeOthers: async (id) => void (await run(`delete from public.members where space_id = ${lit(id)} and user_id <> ${lit(p.me)}`)),
    disableWhole: async () => void (reach(), await run('select public.disable_whole()')),
    invite: (id) => run(`insert into public.invites (space_id) values (${lit(id)}) returning code`),
    join: (code, name) => run(`select public.join_space(${lit(code)}, ${lit(name)})`),
    leave: async (id) => void (await run(`delete from public.members where space_id = ${lit(id)} and user_id = ${lit(p.me)}`)),
  };
}
async function phone(me: string, whole = true): Promise<Phone> {
  let shared: SharedMap = new Map();
  let personal: ReadonlySet<string> = new Set();
  const p = { me, hold: false, failed: [] as string[] } as Phone;
  p.store = createStore(openNodeSql(':memory:'), { outgoing: syncHook(() => shared, () => personal) });
  p.sync = createSync(p.store, remote(p), (s, own) => ((shared = s), (personal = own)));
  if (whole) {
    await p.sync.enableWhole();
    await syncs(p);
  }
  return p;
}
async function syncs(...phones: Phone[]): Promise<void> {
  for (const p of phones) assert.equal(await p.sync.now(), true, 'a phone couldn’t sync');
}
const spaceNamed = (p: Phone, name: string) => Object.values(p.store.getState().spaces).find((s) => s.name === name)!.id;
/** The server's id for a phone's Space ('~unsorted': its ideas in no Space). */
const serverId = (p: Phone, space: string) =>
  (JSON.parse(p.store.getState().kv['sync.v1']) as { spaces: Record<string, { server: string }> }).spaces[space].server;
const line = (p: Phone, f: string, body: string) => Object.values(p.store.getState().blocks).find((b) => b.folderId === f && b.body === body)!.id;
/** An idea as a phone shows it, in the same terms as `copy`. */
function shows(p: Phone, f: string): Copy | null {
  const s = p.store.getState();
  if (!s.folders[f]) return null;
  return {
    title: s.folders[f].title,
    urgency: s.folders[f].gravity ?? null,
    lines: Object.values(s.blocks).filter((b) => b.folderId === f).sort((a, b) => a.position - b.position).map((b) => asLine(b.body, b.kind, b.pinned)),
    times: Object.values(s.schedules).filter((t) => t.folderId === f).map((t) => asTime(t.startMinute, t.travelMinutes)).sort(),
    checkIns: Object.values(s.occurrences).filter((o) => o.goalId === f).length,
  };
}
const spacesOf = (p: Phone, f: string) => (p.store.getState().folderSpaces[f] ?? []).map((s) => p.store.getState().spaces[s].name).sort();

/** Trip, as a person makes it: two lines, and a time every week. */
async function trip(p: Phone, space: string): Promise<string> {
  const f = p.store.createFolderWith({ title: 'Trip', lines: [{ kind: 'text', body: 'book' }, { kind: 'text', body: 'pack' }], spaceIds: [space] }, 'Made')!.id;
  p.store.setSchedule(f, { recur: 'weekly', days: [1], date: null, startMinute: 600, durationMinutes: 60 });
  return f;
}
/**
 * One idea, live in two Spaces. Olive makes Trip in Yard, shared with Ed, who puts it in Mine too. She deletes it, so
 * it's his alone in Mine; he makes it his own there (a title, a line, one line deleted), and then she has hers back.
 * Ed's phone A shows Yard's now. His phone B, last synced before that, shows Mine's.
 */
async function twoCopies(opts: { oliveWhole?: boolean; make?: (olive: Phone, yard: string) => Promise<string> } = {}) {
  const olive = await phone(await person(), opts.oliveWhole ?? true);
  const a = await phone(await person());
  const yard = olive.store.createSpace('Yard', '#111111')!.id;
  await a.sync.join(await olive.sync.share(yard), 'Ed');
  const f = await (opts.make ?? trip)(olive, yard);
  await syncs(olive, olive, a);
  a.store.addToSpace([f], a.store.createSpace('Mine', '#222222')!.id);
  await syncs(a, a);
  olive.store.deleteFolder(f);
  const deleted = olive.store.undoMark();
  await syncs(olive, a, a);
  a.store.updateFolder(f, { title: 'Ed private' });
  a.store.updateBlock(line(a, f, 'book'), { body: 'my own words' });
  a.store.deleteBlock(line(a, f, 'pack'));
  await syncs(a, a);
  const b = await phone(a.me);
  await syncs(b);
  olive.store.undo(deleted);
  await syncs(olive, olive, a);
  const mine = serverId(a, spaceNamed(a, 'Mine'));
  assert.deepEqual(await liveIn(f), ['Mine', 'Yard']);
  assert.deepEqual([shows(a, f)!.title, shows(b, f)!.title], ['Trip', 'Ed private']);
  return { olive, a, b, f, mine, yard: serverId(olive, yard), kept: (await copy(mine, f))! };
}
/** Another live copy of an idea, put straight on the server: one line and the times of the copy in `from`, its own words. */
const put = (who: string, c: { from: string; to: string; f: string; title: string; words: string }) =>
  as(who, `insert into public.folders (space_id, id, title, created_at, touched_at) values (${lit(c.to)}, ${lit(c.f)}, ${lit(c.title)}, 1, 1);
    insert into public.blocks (space_id, id, folder_id, kind, body, position)
      select ${lit(c.to)}, id, folder_id, kind, ${lit(c.words)}, position from public.blocks where space_id = ${lit(c.from)} and folder_id = ${lit(c.f)} and body = 'book';
    insert into public.schedules (space_id, id, folder_id, recur, days, start_minute, duration_minutes)
      select ${lit(c.to)}, id, folder_id, recur, days, start_minute, duration_minutes from public.schedules where space_id = ${lit(c.from)} and folder_id = ${lit(c.f)}`);
/** Every row of a copy is written again as it is: each phone that sees it shows it next. */
const touch = (who: string, space: string, f: string) =>
  as(who, `update public.folders set color = color where space_id = ${lit(space)} and id = ${lit(f)};
    update public.schedules set days = days where space_id = ${lit(space)} and folder_id = ${lit(f)};
    update public.blocks set checked = checked where space_id = ${lit(space)} and folder_id = ${lit(f)}`);
/** One copy deleted, as a phone's batch deletes it: the idea, then what's in it. */
async function remove(who: string, space: string, f: string): Promise<void> {
  const ops = [{ op: 'tombstone', table: 'folders', space_id: space, ids: [f] }];
  for (const table of ['schedules', 'blocks', 'occurrences']) {
    const ids = JSON.parse(await sql(`select coalesce(jsonb_agg(id), '[]') from public.${table} where space_id = ${lit(space)} and folder_id = ${lit(f)} and deleted_at is null`)) as string[];
    if (ids.length) ops.push({ op: 'tombstone', table, space_id: space, ids });
  }
  await as(who, `select public.push_batch(${lit(JSON.stringify(ops))})`);
}
const PRIVATE: Copy = { title: 'Ed private', urgency: null, lines: ['my own words'], times: ['600'], checkIns: 0 };

/** The kept copy is `want` on the server and, in just its own Space, on each of these phones, with nothing left to send. */
async function keeps(w: { mine: string; f: string; in?: string[] }, want: Copy, phones: Phone[], why: string): Promise<void> {
  assert.deepEqual(await copy(w.mine, w.f), want, `${why}: the copy that stays`);
  for (const p of phones) {
    assert.deepEqual(shows(p, w.f), want, `${why}: what a phone shows`);
    assert.deepEqual(spacesOf(p, w.f), w.in ?? ['Mine'], `${why}: where it shows it`);
    assert.deepEqual(p.store.pendingPushes(10), [], why);
  }
}

// ── A copy goes, another stays ──────────────────────────────────────────────────────────────────────────────────────

test('one of two copies is deleted: the other is as it was, and every phone shows it whole', async () => {
  const w = await twoCopies();
  assert.deepEqual(w.kept, PRIVATE);
  w.olive.store.deleteFolder(w.f);
  await syncs(w.olive, w.olive, w.a, w.a, w.b);
  await keeps(w, PRIVATE, [w.a, w.b], 'deleted');
  assert.equal(shows(w.olive, w.f), null);
  assert.deepEqual(await liveIn(w.f), ['Mine']);
});

test('…also when it was edited on another phone meanwhile, and when this phone had an edit of its own', async () => {
  for (const title of [null, 'from A']) {
    const w = await twoCopies();
    w.b.store.updateFolder(w.f, { title: 'from B' });
    await syncs(w.b);
    if (title) w.a.store.updateFolder(w.f, { title });
    w.olive.store.deleteFolder(w.f);
    await syncs(w.olive, w.olive, w.a, w.a, w.b, w.a);
    await keeps(w, { ...PRIVATE, title: title ?? 'from B' }, [w.a, w.b], title ? 'both edited' : 'edited on B');
  }
});

/** The ways Ed stops seeing Yard. Its copy may well live on, for others. */
const WAYS: Record<string, (w: Awaited<ReturnType<typeof twoCopies>>) => Promise<unknown>> = {
  'he leaves': (w) => w.a.sync.leave(spaceNamed(w.a, 'Yard')),
  'she removes him': (w) => as(w.olive.me, `delete from public.members where space_id = ${lit(w.yard)} and user_id = ${lit(w.a.me)}`),
  'she stops sharing, and keeps it as her own': (w) => w.olive.sync.leave(spaceNamed(w.olive, 'Yard')),
  'she stops sharing, and it’s deleted': (w) => w.olive.sync.leave(spaceNamed(w.olive, 'Yard')),
  'her account is deleted': (w) => sql(`delete from auth.users where id = ${lit(w.olive.me)}`),
};
test('the Space of one of two copies goes from a person’s phones: their other copy is as it was', async () => {
  for (const [why, go] of Object.entries(WAYS)) {
    const w = await twoCopies({ oliveWhole: !why.endsWith('it’s deleted') });
    await go(w);
    await syncs(w.a, w.a, w.b, w.a);
    await keeps(w, PRIVATE, [w.b], why);
    // Nothing says that the line of Yard's that Mine doesn't have is gone, so the phone that showed Yard's keeps it.
    assert.deepEqual(shows(w.a, w.f), { ...PRIVATE, lines: ['my own words', 'pack'] }, why);
    assert.deepEqual(spacesOf(w.a, w.f), ['Mine'], why);
  }
});

/** What Ed did on phone A with no signal, on the copy that goes; and what becomes of the one that stays. */
function checkIn(p: Phone, f: string, at: number): void {
  const t = Object.values(p.store.getState().schedules).find((x) => x.folderId === f && x.startMinute === at)!;
  const when = { goalId: f, scheduleId: t.id, date: '2026-12-14', startMinute: at, durationMinutes: 60 };
  assert.ok(p.store.checkIn({ id: `${t.id}@2026-12-14`, ...when, origin: 'user', status: 'pending', completedAt: null } as Parameters<Store['checkIn']>[0], 'done'));
}
/** A time of its own for "pack", which Mine doesn't have. */
function timePack(p: Phone, f: string): void {
  p.store.setNoteKind(line(p, f, 'pack'), 'check');
  assert.ok(p.store.setNoteSchedule(line(p, f, 'pack'), { date: '2026-12-14', startMinute: 700 }));
}
/** `first`: what Olive did to hers before that, which A has. */
const UNSENT: Record<string, { first?(olive: Phone, f: string): void; edit(p: Phone, f: string): void; kept: Partial<Copy> }> = {
  'nothing': { edit: () => {}, kept: {} },
  'a title': { edit: (p, f) => p.store.updateFolder(f, { title: 'from A' }), kept: { title: 'from A' } },
  'how urgent it is': { edit: (p, f) => p.store.setUrgency(f, 3), kept: { urgency: 3 } },
  'the words of a line both have': { edit: (p, f) => p.store.updateBlock(line(p, f, 'book'), { body: 'book, A' }), kept: { lines: ['book, A'] } },
  'the words of a line only this one has': { edit: (p, f) => p.store.updateBlock(line(p, f, 'pack'), { body: 'pack, A' }), kept: { lines: ['my own words', 'pack, A'] } },
  'a new line': { edit: (p, f) => p.store.addNote(f, 'new, A'), kept: { lines: ['my own words', 'new, A'] } },
  'a line only this one has, deleted': { edit: (p, f) => p.store.deleteBlock(line(p, f, 'pack')), kept: {} },
  'a line both have, deleted': { edit: (p, f) => p.store.deleteBlock(line(p, f, 'book')), kept: {} },
  'a line both have, pinned': { edit: (p, f) => p.store.setNotePinned(line(p, f, 'book'), true), kept: { lines: ['* my own words'] } },
  'a line only this one has, pinned': { edit: (p, f) => p.store.setNotePinned(line(p, f, 'pack'), true), kept: { lines: ['my own words', '* pack'] } },
  'a line moved': { edit: (p, f) => p.store.moveBlock(line(p, f, 'pack'), line(p, f, 'book')), kept: { lines: ['pack', 'my own words'] } },
  'a line made a subtask': { edit: (p, f) => p.store.setNoteKind(line(p, f, 'pack'), 'check'), kept: { lines: ['my own words', '[] pack'] } },
  'time to get there': { edit: (p, f) => p.store.setTravel(f, 20), kept: { times: ['600 +20'] } },
  'a check-in': { edit: (p, f) => checkIn(p, f, 600), kept: { checkIns: 1 } },
  'a new time, and its check-in': {
    edit: (p, f) => (timePack(p, f), checkIn(p, f, 700)),
    kept: { lines: ['my own words', '[] pack'], times: ['600', '700'], checkIns: 1 },
  },
  'a check-in, for a time only this one has': { first: timePack, edit: (p, f) => checkIn(p, f, 700), kept: { checkIns: 1 } },
};
test('a phone with an edit still to send, on the copy that goes: the edit reaches the one that stays, and nothing else does', async () => {
  for (const [what, { first, edit, kept }] of Object.entries(UNSENT)) for (const how of ['deleted', 'its Space gone']) {
    const why = `${what}, ${how}`;
    const w = await twoCopies();
    first?.(w.olive, w.f);
    await syncs(w.olive, w.a);
    edit(w.a, w.f);
    if (how === 'deleted') {
      w.olive.store.deleteFolder(w.f);
      await syncs(w.olive, w.olive);
    } else await WAYS['she removes him'](w);
    await syncs(w.a, w.a, w.b, w.a);
    const want = { ...PRIVATE, ...kept };
    const now = (await copy(w.mine, w.f))!;
    // With its Space gone, a line only the other copy had may come along with an edit to the idea itself: added, never
    // in place of anything.
    if (how !== 'deleted' && !want.lines.some((l) => l.endsWith('pack'))) now.lines = now.lines.filter((l) => !l.endsWith('pack'));
    assert.deepEqual(now, want, why);
    assert.deepEqual(spacesOf(w.b, w.f), ['Mine'], why);
    if (how === 'deleted') await keeps(w, want, [w.a, w.b], why);
    else assert.deepEqual(shows(w.a, w.f)!.lines.filter((l) => !l.endsWith('pack')), want.lines.filter((l) => !l.endsWith('pack')), why);
    // Nothing is stuck: what was to be sent to the copy that went is off the queue, and the next edit goes where it should.
    assert.deepEqual([w.a.failed, w.a.store.pendingPushes(10)], [[], []], why);
    w.a.store.updateFolder(w.f, { title: 'Next' });
    await syncs(w.a);
    assert.equal((await copy(w.mine, w.f))!.title, 'Next', why);
  }
});

test('three copies, going one after the other or both at once: the last is as it was', async () => {
  for (const once of [false, true]) {
    const w = await twoCopies();
    const team = w.olive.store.createSpace('Team', '#333333')!.id;
    await w.a.sync.join(await w.olive.sync.share(team), 'Ed');
    const t = serverId(w.olive, team);
    await put(w.olive.me, { from: w.yard, to: t, f: w.f, title: 'Team’s', words: 'the team’s words' });
    await syncs(w.a);
    const teams = await copy(t, w.f);
    await touch(w.olive.me, w.yard, w.f); // A shows Yard's again
    await syncs(w.a);
    assert.equal(shows(w.a, w.f)!.title, 'Trip');
    for (const [space, left] of [[w.yard, [w.mine, t]], [t, [w.mine]]] as const) {
      await remove(w.olive.me, space, w.f);
      if (!once) await syncs(w.a, w.a);
      assert.deepEqual(await copy(w.mine, w.f), PRIVATE, `once: ${once}`);
      if ((left as readonly string[]).includes(t)) assert.deepEqual(await copy(t, w.f), teams, `once: ${once}`);
    }
    await syncs(w.a, w.a, w.b);
    await keeps(w, PRIVATE, [w.b], `once: ${once}`);
    assert.equal(shows(w.a, w.f)!.title, 'Ed private', `once: ${once}`);
    assert.deepEqual(spacesOf(w.a, w.f), ['Mine'], `once: ${once}`);
  }
});

test('with whole-Budge sync off, an idea in two shared Spaces: the copy that stays is as it was, but for the unsent edit', async () => {
  for (const what of ['nothing', 'a new line', 'a line both have, deleted', 'a line both have, pinned']) for (const how of ['deleted', 'its Space gone']) {
    const why = `${what}, ${how}`;
    const olive = await phone(await person());
    const ed = await phone(await person(), false);
    const yard = olive.store.createSpace('Yard', '#111111')!.id;
    const f = await trip(olive, yard);
    await syncs(olive);
    await ed.sync.join(await olive.sync.share(yard), 'Ed');
    const mine = ed.store.createSpace('Mine', '#222222')!.id;
    await olive.sync.join(await ed.sync.share(mine), 'Olive');
    const w = { mine: serverId(ed, mine), yard: serverId(olive, yard), f, olive, a: ed } as Awaited<ReturnType<typeof twoCopies>>;
    await put(ed.me, { from: w.yard, to: w.mine, f, title: 'Ed private', words: 'my own words' });
    await syncs(ed);
    await touch(olive.me, w.yard, f);
    await syncs(ed);
    assert.equal(shows(ed, f)!.title, 'Trip', why);
    UNSENT[what].edit(ed, f);
    if (how === 'deleted') await remove(olive.me, w.yard, f);
    else await WAYS['she removes him'](w);
    await syncs(ed, ed);
    const want = { ...PRIVATE, ...UNSENT[what].kept };
    const now = (await copy(w.mine, f))!;
    assert.deepEqual({ ...now, lines: now.lines.filter((l) => l !== 'pack') }, want, why);
    assert.deepEqual(shows(ed, f)!.lines.filter((l) => l !== 'pack'), want.lines, why);
    assert.deepEqual([spacesOf(ed, f), ed.failed, ed.store.pendingPushes(10)], [['Mine'], [], []], why);
  }
});

// ── A Space goes from the server but stays on the phone ─────────────────────────────────────────────────────────────

/**
 * The idea is `shared` now, in just the Space that's still shared, on the server and on this phone; and a second one,
 * `own`, is in the Space (or none) that went. Returns the second one's id.
 */
async function apart(p: Phone, f: string, own: Copy, ownIn: string, shared: Copy, stays: { name: string; server: string }, why: string): Promise<string> {
  const others = Object.keys(p.store.getState().folders).filter((x) => x !== f);
  assert.equal(others.length, 1, `${why}: one more idea`);
  assert.deepEqual([shows(p, others[0]), spacesOf(p, others[0])], [own, [ownIn]], `${why}: the person’s own version`);
  assert.deepEqual([shows(p, f), spacesOf(p, f)], [shared, [stays.name]], `${why}: the shared one`);
  assert.deepEqual([await copy(stays.server, f), await liveIn(f)], [shared, [stays.name]], `${why}: the shared one, on the server`);
  assert.deepEqual([p.failed, p.store.pendingPushes(10)], [[], []], why);
  return others[0];
}
/** What this phone hasn't sent yet, to the version it shows. */
const firstLine = (p: Phone, f: string) => Object.values(p.store.getState().blocks).filter((b) => b.folderId === f).sort((a, b) => a.position - b.position)[0].id;
const EDITS: Record<string, (p: Phone, f: string) => void> = {
  'nothing': () => {},
  'a title': (p, f) => p.store.updateFolder(f, { title: 'edited' }),
  'a line’s words': (p, f) => p.store.updateBlock(firstLine(p, f), { body: 'edited' }),
  'a new line': (p, f) => p.store.addNote(f, 'new'),
  'a line deleted': (p, f) => p.store.deleteBlock(firstLine(p, f)),
  'a check-in': (p, f) => checkIn(p, f, 600),
};

test('turning whole-Budge sync off keeps a person’s own version of an idea that’s also in a shared Space, whichever of the two the phone shows', async () => {
  for (const showing of ['Yard’s', 'Mine’s']) for (const [what, edit] of Object.entries(EDITS)) for (const cut of [false, true]) {
    const why = `showing ${showing}, ${what}${cut ? ', cut off just before the delete' : ''}`;
    const w = await twoCopies();
    const [p, other] = showing === 'Yard’s' ? [w.a, w.b] : [w.b, w.a];
    const yards = (await copy(w.yard, w.f))!;
    edit(p, w.f);
    const [own, shared] = showing === 'Yard’s' ? [PRIVATE, shows(p, w.f)!] : [shows(p, w.f)!, yards];
    const stays = { name: 'Yard', server: w.yard };
    if (cut) {
      p.cut = true;
      await assert.rejects(p.sync.disableWhole(), /no signal/, why);
      await syncs(p, p, other, other, w.olive);
      const n = await apart(p, w.f, own, 'Mine', shared, stays, `${why}, before trying again`);
      assert.deepEqual([await copy(w.mine, n), await liveIn(n)], [own, ['Mine']], why);
      assert.equal(await apart(other, w.f, own, 'Mine', shared, stays, `${why}, on his other phone`), n, why);
    }
    await p.sync.disableWhole();
    await syncs(p, p, other, other, w.olive, w.olive, p);
    const n = await apart(p, w.f, own, 'Mine', shared, stays, why);
    assert.deepEqual(await liveIn(n), [], why);
    assert.deepEqual(shows(w.olive, w.f), shared, why);
    assert.equal(await sql(`select count(*) from public.spaces where owner_id = ${lit(p.me)}`), '0', why);
  }
});

test('…and so does stopping sharing a Space with whole-Budge sync off, when the idea is in another shared one', async () => {
  for (const showing of ['Yard’s', 'Club’s']) for (const [what, edit] of Object.entries(EDITS)) for (const cut of [false, true]) {
    const why = `showing ${showing}, ${what}${cut ? ', cut off just before the delete' : ''}`;
    const olive = await phone(await person(), false);
    const ed = await phone(await person(), false);
    const yard = olive.store.createSpace('Yard', '#111111')!.id;
    const f = await trip(olive, yard);
    await ed.sync.join(await olive.sync.share(yard), 'Ed');
    const club = ed.store.createSpace('Club', '#222222')!.id;
    await olive.sync.join(await ed.sync.share(club), 'Olive');
    const [from, stays] = [serverId(olive, yard), { name: 'Club', server: serverId(ed, club) }];
    if (showing === 'Club’s') olive.store.deleteBlock(line(olive, f, 'pack'));
    await syncs(olive, ed);
    await put(ed.me, { from, to: stays.server, f, title: 'Ed private', words: 'my own words' });
    await syncs(olive);
    if (showing === 'Yard’s') await touch(olive.me, from, f);
    await syncs(olive, ed);
    const yards = (await copy(from, f))!;
    assert.equal(shows(olive, f)!.title, showing === 'Yard’s' ? 'Trip' : 'Ed private', why);
    edit(olive, f);
    const [own, shared] = showing === 'Yard’s' ? [shows(olive, f)!, PRIVATE] : [yards, shows(olive, f)!];
    if (cut) {
      olive.cut = true;
      await assert.rejects(olive.sync.leave(yard), /no signal/, why);
      await syncs(olive, olive, ed, ed);
      const n = await apart(olive, f, own, 'Yard', shared, stays, `${why}, before trying again`);
      assert.equal(await apart(ed, f, own, 'Yard', shared, stays, `${why}, on Ed’s phone`), n, why);
    }
    await olive.sync.leave(yard);
    await syncs(olive, olive, ed, ed, olive);
    const n = await apart(olive, f, own, 'Yard', shared, stays, why);
    assert.deepEqual(await liveIn(n), [], why);
    // (With Yard gone from his phone, nothing told it that the line only Yard's had went too.)
    const eds = shows(ed, f)!;
    assert.deepEqual({ ...eds, lines: eds.lines.filter((l) => l !== 'pack') }, shared, why);
    assert.deepEqual(Object.keys(ed.store.getState().folders), [f], why);
  }
});

// ── An AI's suggestion, and an AI's work undone ─────────────────────────────────────────────────────────────────────

test('approving the removal of one copy, with one that stays in a Space of any kind, and with an edit still to send', async () => {
  for (const kind of ['her own', 'shared', 'no Space']) for (const what of ['nothing', 'a title', 'a line both have, pinned', 'a check-in']) {
    const why = `kept in ${kind}, unsent: ${what}`;
    const olive = await phone(await person());
    const nook = olive.store.createSpace('Nook', '#111111')!.id;
    const attic = olive.store.createSpace('Attic', '#222222')!.id;
    const f = await trip(olive, nook);
    await syncs(olive, olive);
    if (kind === 'shared') await (await phone(await person())).sync.join(await olive.sync.share(attic), 'Ed');
    const w = { mine: serverId(olive, kind === 'no Space' ? '~unsorted' : attic), f, in: kind === 'no Space' ? [] : ['Attic'] };
    const from = serverId(olive, nook);
    await put(olive.me, { from, to: w.mine, f, title: 'Ed private', words: 'my own words' });
    if (kind !== 'no Space') await as(olive.me, `insert into public.placements (space_id, folder_id) values (${lit(w.mine)}, ${lit(f)})`);
    await syncs(olive);
    await touch(olive.me, from, f);
    await syncs(olive);
    assert.equal(shows(olive, f)!.title, 'Trip', why);
    await as(olive.me, "select public.connect_ai('app', 'Claude', 'claude')");
    const asked = await as(olive.me, `select public.ai_propose_edit(${lit(f)}, '{"kind": "remove"}', null, ${lit(from)})->>'proposal_id'`, 'app');
    UNSENT[what].edit(olive, f);
    assert.equal(await as(olive.me, `select public.approve_proposal(${lit(asked)})`), 'approved', why);
    await syncs(olive, olive);
    await keeps(w, { ...PRIVATE, ...UNSENT[what].kept }, [olive], why);
  }
});

test('undoing what an AI logged, when someone else has a copy of their own: theirs is as it was', async () => {
  const w = await twoCopies({
    async make(olive, yard) {
      await as(olive.me, "select public.connect_ai('app', 'Claude', 'claude')");
      await as(olive.me, `select public.set_ai_allowed(${lit(serverId(olive, yard))}, true)`);
      return as(olive.me, `select public.ai_log_task('Trip', ${lit(serverId(olive, yard))}, '{book,pack}', null,
        '{"recur": "weekly", "days": [1], "start_minute": 600, "duration_minutes": 60}')->>'folder_id'`, 'app');
    },
  });
  const entry = await sql(`select id from public.activity where folder_id = ${lit(w.f)} and action = 'log_task'`);
  await as(w.olive.me, `select public.undo_ai(${entry})`);
  await syncs(w.olive, w.a, w.a, w.b);
  assert.deepEqual(await liveIn(w.f), ['Mine']);
  assert.equal(shows(w.olive, w.f), null);
  await keeps(w, w.kept, [w.a, w.b], 'undone');
  assert.equal(w.kept.title, 'Ed private');
});

// ── Nothing extra ───────────────────────────────────────────────────────────────────────────────────────────────────

test('an idea moved on one phone while another had something to send for it: that goes where the idea is now', async () => {
  for (const to of ['Two', 'no Space']) for (const what of ['a check-in', 'a new line']) {
    const why = `${what}, moved to ${to}`;
    const p = await phone(await person());
    const [one, two] = ['One', 'Two'].map((name) => p.store.createSpace(name, '#111111')!.id);
    const f = await trip(p, one);
    await syncs(p, p);
    const q = await phone(p.me);
    p.store.setFolderSpaces(f, to === 'Two' ? [two] : []);
    await syncs(p);
    UNSENT[what].edit(q, f);
    const want = shows(q, f)!;
    await syncs(q, q, p, p, q);
    assert.deepEqual(await liveIn(f), [to === 'Two' ? 'Two' : 'Unsorted'], why);
    assert.deepEqual(await copy(serverId(p, to === 'Two' ? two : '~unsorted'), f), want, why);
    for (const x of [p, q]) assert.deepEqual([shows(x, f), spacesOf(x, f), x.failed, x.store.pendingPushes(10)], [want, to === 'Two' ? ['Two'] : [], [], []], why);
  }
});

test('an ordinary delete, and an ordinary move, go as ever', async () => {
  const p = await phone(await person());
  const one = p.store.createSpace('One', '#111111')!.id;
  const two = p.store.createSpace('Two', '#222222')!.id;
  const [moved, deleted] = [await trip(p, one), await trip(p, one)];
  await syncs(p, p);
  const q = await phone(p.me);
  const was = shows(p, moved)!;
  p.store.setFolderSpaces(moved, [two]);
  p.store.deleteFolder(deleted);
  await syncs(p, p, q, q);
  assert.deepEqual([await liveIn(moved), await liveIn(deleted)], [['Two'], []]);
  assert.deepEqual(await copy(serverId(p, two), moved), was);
  for (const x of [p, q]) {
    assert.deepEqual([shows(x, moved), spacesOf(x, moved), shows(x, deleted)], [was, ['Two'], null]);
    assert.deepEqual([x.failed, x.store.pendingPushes(10)], [[], []]);
  }
});

// ── Writes at the same moment ───────────────────────────────────────────────────────────────────────────────────────

test('while someone’s older write is under way, a copy that goes still never lands on the one that stays', async () => {
  for (const what of ['Ed is removed from Yard', 'Yard’s is deleted, and then Mine’s edited']) {
    const w = await twoCopies();
    let older: Awaited<ReturnType<typeof olderWrite>>;
    let want = PRIVATE;
    if (what === 'Ed is removed from Yard') {
      older = await olderWrite();
      await WAYS['she removes him'](w);
    } else {
      w.olive.store.deleteFolder(w.f);
      await syncs(w.olive);
      older = await olderWrite();
      w.b.store.updateFolder(w.f, { title: 'from B' });
      want = { ...PRIVATE, title: 'from B' };
      await syncs(w.b);
    }
    await syncs(w.a, w.a);
    await older.end();
    await syncs(w.a, w.a, w.b);
    await keeps(w, want, [w.b], what);
    assert.deepEqual(shows(w.a, w.f)!.title, want.title, what);
  }
});

test('a Space joined while someone’s older write is under way comes with what’s in it, and nothing is missed later', async () => {
  const olive = await phone(await person());
  const ed = await phone(await person());
  const yard = olive.store.createSpace('Yard', '#111111')!.id;
  const f = await trip(olive, yard);
  await syncs(olive);
  const code = await olive.sync.share(yard);
  await syncs(ed); // so everything in Yard is from before his last pull
  const older = await olderWrite();
  const before = (JSON.parse(await as(ed.me, "select public.pull('0')")) as Pulled).cursor;
  await ed.sync.join(code, 'Ed');
  const want = await copy(serverId(olive, yard), f);
  assert.deepEqual(shows(ed, f), want, 'at once');
  // An older build asks with pull: the same goes for it.
  const old = JSON.parse(await as(ed.me, `select public.pull(${lit(before)})`)) as Pulled;
  assert.deepEqual([old.folders.length, old.blocks.length, old.schedules.length], [1, 2, 1], 'an older build, at once');
  olive.store.updateBlock(line(olive, f, 'pack'), { body: 'pack light' });
  await syncs(olive, ed);
  assert.deepEqual(shows(ed, f)!.lines, ['book', 'pack light']);
  const next = JSON.parse(await as(olive.me, `select public.pull(${lit(before)})`)) as Pulled;
  assert.deepEqual(next.blocks.map((b) => b.body), ['pack light'], 'an older build, what changed since');
  await older.end();
  await syncs(ed);
  assert.deepEqual(shows(ed, f), { ...want!, lines: ['book', 'pack light'] }, 'and after');
});

test('a Space of her own that she shares while someone’s older write is under way comes to her other phones with what’s in it', async () => {
  const p = await phone(await person());
  const own = p.store.createSpace('Own', '#111111')!.id;
  await trip(p, own);
  await syncs(p, p);
  const older = await olderWrite();
  const { cursor } = JSON.parse(await as(p.me, "select public.pull_whole('0')")) as Pulled;
  await p.sync.share(own);
  for (const pull of ['pull', 'pull_whole']) {
    const got = JSON.parse(await as(p.me, `select public.${pull}(${lit(cursor)})`)) as Pulled;
    assert.deepEqual([got.folders.length, got.blocks.length, got.schedules.length], [1, 2, 1], pull);
  }
  await older.end();
});

test('a phone that pulls during overlapping writes ends up the same as one that pulls it all at the end', async () => {
  const w = await twoCopies();
  const g = w.a.store.createFolderWith({ title: 'List', lines: ['a', 'b', 'c'].map((body) => ({ kind: 'text' as const, body })), spaceIds: [spaceNamed(w.a, 'Mine')] }, 'Made')!.id;
  await syncs(w.a, w.b);
  const older = await olderWrite();
  // Each of these is sent again with every pull, until the older write ends.
  w.b.store.updateBlock(line(w.b, g, 'a'), { body: 'a, B' });
  w.b.store.deleteBlock(line(w.b, g, 'c'));
  await syncs(w.b, w.a);
  assert.deepEqual(shows(w.a, g)!.lines, ['a, B', 'b']);
  // Rows it has, comes to edit, and to delete: its edits hold, though B's rows come again meanwhile.
  w.a.store.updateBlock(line(w.a, g, 'a, B'), { body: 'a, A' });
  w.a.store.deleteBlock(line(w.a, g, 'b'));
  await syncs(w.a);
  assert.deepEqual(shows(w.a, g)!.lines, ['a, A']);
  const back = w.a.store.undoMark();
  w.a.store.undo(back);
  await syncs(w.a, w.b);
  assert.deepEqual([shows(w.a, g)!.lines, shows(w.b, g)!.lines], [['a, A', 'b'], ['a, A', 'b']]);
  w.a.store.setFolderSpaces(g, []);
  await syncs(w.a, w.b);
  w.olive.store.deleteFolder(w.f);
  await syncs(w.olive, w.a, w.b, w.a);
  await older.end();
  await syncs(w.a, w.a, w.b, w.b);
  const c = await phone(w.a.me);
  await syncs(c);
  const all = (p: Phone) => [w.f, g].map((f) => [shows(p, f), spacesOf(p, f)]);
  assert.deepEqual(all(c), [[PRIVATE, ['Mine']], [{ title: 'List', urgency: null, lines: ['a, A', 'b'], times: [], checkIns: 0 }, []]]);
  assert.deepEqual([all(w.a), all(w.b)], [all(c), all(c)]);
});

test('one copy is deleted just as the other is edited, in either order: both land, and every phone has them', async () => {
  for (const first of ['the delete', 'the edit']) {
    const w = await twoCopies();
    w.b.store.updateBlock(line(w.b, w.f, 'my own words'), { body: 'more of my own words' });
    w.b.store.addNote(w.f, 'and a line');
    w.olive.store.deleteFolder(w.f);
    const [one, other] = first === 'the delete' ? [w.olive, w.b] : [w.b, w.olive];
    // The first has done its work and isn't committed, when the other's begins.
    const gate = await open(`select pg_advisory_xact_lock(${GATE})`);
    one.hold = true;
    const going = one.sync.now();
    await waiting(1);
    const after = other.sync.now();
    await Promise.race([after, waiting(2)]);
    await syncs(w.a);
    await gate.end();
    assert.deepEqual([await going, await after], [true, true], first);
    await syncs(w.olive, w.a, w.a, w.b, w.a);
    await keeps(w, { ...PRIVATE, lines: ['more of my own words', 'and a line'] }, [w.a, w.b], `${first} first`);
    assert.equal(shows(w.olive, w.f), null, first);
    assert.deepEqual([w.olive.failed, w.b.failed], [[], []], first);
  }
});

test('two writes that wait on each other: one is undone whole, and its phone keeps it and sends it again', async () => {
  const w = await twoCopies();
  // Someone else has Mine's row, and will want Yard's; Olive's delete has Yard's, and wants Mine's.
  const other = await open(`set local deadlock_timeout = '60s'; update public.folders set color = color where space_id = ${lit(w.mine)} and id = ${lit(w.f)}`);
  w.olive.store.deleteFolder(w.f);
  const queued = w.olive.store.pendingPushes(100);
  const going = w.olive.sync.now();
  await waiting(1);
  other.say(`update public.folders set color = color where space_id = ${lit(w.yard)} and id = ${lit(w.f)}`);
  assert.equal(await going, false);
  assert.deepEqual(w.olive.failed, ['40P01']);
  assert.deepEqual(w.olive.store.pendingPushes(100), queued, 'all of it is still to send');
  await other.end();
  assert.deepEqual(await liveIn(w.f), ['Mine', 'Yard'], 'none of it landed');
  await syncs(w.olive, w.a, w.a, w.b);
  assert.deepEqual(await liveIn(w.f), ['Mine']);
  await keeps(w, PRIVATE, [w.a, w.b], 'sent again');
});
