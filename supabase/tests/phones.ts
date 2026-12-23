/**
 * The app's real store and sync engine, as several people's phones, against the server's real functions on a local
 * Postgres. The other tests check each half against a stand-in for the other; what goes wrong between the two shows
 * only here. This is the harness; the tests are in phones.test.ts and phones.random.test.ts.
 *
 * run.sh compiles and runs them, with the database it starts: PHONES_PSQL is the psql to use, PHONES_DB how to connect.
 */
import { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { Sql } from '../../src/data/sql';
import { openNodeSql } from '../../src/data/sqlNode';
import { createStore, type Store } from '../../src/data/store';
import { createSync, HOMES_KEY, SYNC_KEY, syncHook, type BatchOp, type BatchResult, type Remote, type Sync } from '../../src/sync/engine';
import type { Row } from '../../src/data/rows';
import type { SharedMap } from '../../src/logic/sync/outgoing';
import type { Pulled } from '../../src/logic/sync/incoming';

const PSQL = process.env.PHONES_PSQL!;
const DB = process.env.PHONES_DB!;

// ── The server ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** Runs a script as the tables' owner. An error rejects with its SQLSTATE in `code`, as the phone's client gives it. */
export function sql(script: string): Promise<string> {
  return new Promise((ok, no) => {
    const p = execFile(PSQL, [DB, '-XAtq', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose'], { maxBuffer: 1 << 28 }, (err, out, said) => {
      if (!err) return ok(out.trim());
      const [, code = '', msg = said] = /ERROR: +(\w{5}): (.*)/.exec(said) ?? [];
      no(Object.assign(new Error(msg || String(err)), { code }));
    });
    p.stdin!.end(script);
  });
}
export const lit = (s: string | null) => (s === null ? 'null' : `'${s.replace(/'/g, "''")}'`);
/** One request, as the API makes it: one transaction, as the signed-in person (or an AI app of theirs, `client`). */
export function as(who: string, stmt: string, client?: string): Promise<string> {
  const claims = JSON.stringify({ sub: who, role: 'authenticated', ...(client ? { client_id: client } : {}) });
  return sql(`begin; set local role authenticated; set local request.jwt.claims = ${lit(claims)}; ${stmt}; commit;`);
}
/** Sessions `open` began. A test that fails midway leaves its own open, which would hold up the rest, and never let this exit. */
const sessions = new Set<ChildProcess>();
afterEach(() => sessions.forEach((p) => p.kill()));
/** A session with a transaction left open after `script`, until `end` commits it. */
export async function open(script: string): Promise<{ say(more: string): void; end(): Promise<void> }> {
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
export const olderWrite = () => open('select pg_current_xact_id()');
/** Resolves once n sessions wait on a lock. */
export async function waiting(n: number): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (Number(await sql("select count(*) from pg_stat_activity where wait_event_type = 'Lock'")) >= n) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`${n} sessions never got to wait on a lock`);
}
export const GATE = 4242; // the lock a held batch waits on, its work done and not committed

/** An idea, by what's live in it: a line as "book", a to-do as "[] book", a pinned one as "* book"; a time as "600 +20". */
export interface Copy { title: string; urgency: number | null; lines: string[]; times: string[]; checkIns: number }
const asLine = (body: string, kind: string, pinned: unknown) => `${Number(pinned) ? '* ' : ''}${kind === 'check' ? '[] ' : ''}${body}`;
const asTime = (start: unknown, travel: unknown) => `${start}${travel ? ` +${travel}` : ''}`;
/** One copy of an idea, as the server has it in a Space. */
export async function copy(space: string, f: string): Promise<Copy | null> {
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
export const liveIn = async (f: string) => JSON.parse(await sql(`select coalesce(jsonb_agg(s.name order by s.name), '[]') from public.folders d
  join public.spaces s on s.id = d.space_id where d.id = ${lit(f)} and d.deleted_at is null`)) as string[];
export const person = async () => {
  const id = randomUUID();
  await sql(`insert into auth.users (id) values (${lit(id)})`);
  return id;
};

// ── The phones ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** What a phone asks of the server. */
export type Ask = 'pull' | 'push' | 'make a Space' | 'flag a Space' | 'delete a Space' | 'remove others' | 'turn off' | 'invite' | 'join' | 'leave';

export interface Phone {
  me: string;
  db: Sql;
  store: Store;
  sync: Sync;
  /** The next batch does its work, then waits for GATE before it commits. */
  hold: boolean;
  /**
   * Meets each request just before it's made ('ask') and once the server has done it ('answer'), with a batch's writes.
   * If it throws, that's no signal, or an answer that's lost.
   */
  meet?: (when: 'ask' | 'answer', what: Ask, ops: BatchOp[]) => Promise<void> | void;
  /** The SQLSTATE of each batch that failed. */
  failed: string[];
  /** From which cursor each pull read: '0' is everything there is. */
  reads: string[];
  /** The id for the next Space it makes, for a run that must go the same every time (which copy is shown can turn on it). */
  spaceId?: () => string;
}

/** What src/sync/remote.ts asks of the server, asked of this one. */
function remote(p: Phone): Remote {
  const ask = async (what: Ask, stmt: string, ops: BatchOp[] = []) => {
    await p.meet?.('ask', what, ops);
    const said = await as(p.me, stmt);
    await p.meet?.('answer', what, ops);
    return said;
  };
  return {
    me: () => p.me,
    async pull(cursor) {
      p.reads.push(cursor);
      return JSON.parse(await ask('pull', `select public.pull_whole(${lit(cursor)})`)) as Pulled;
    },
    async pushBatch(ops) {
      const wait = p.hold ? `; do $$ begin perform pg_advisory_xact_lock(${GATE}); end $$` : '';
      p.hold = false;
      try {
        return (JSON.parse(await ask('push', `select public.push_batch(${lit(JSON.stringify(ops))}::jsonb)${wait}`, ops)) as { results: BatchResult[] }).results;
      } catch (e) {
        if ((e as { code?: string }).code) p.failed.push((e as { code: string }).code);
        throw e;
      }
    },
    createSpace(f) {
      const cols = Object.entries(f).filter(([, v]) => v !== undefined);
      const value = (v: unknown) => (typeof v === 'boolean' ? String(v) : lit(v as string | null));
      const id = p.spaceId?.(); // (no app can say it: the tables' owner does)
      if (id) cols.push(['id', id]);
      return ask('make a Space', `${id ? 'reset role; ' : ''}insert into public.spaces (${cols.map(([k]) => k).join(', ')}) values (${cols.map(([, v]) => value(v)).join(', ')}) returning id`);
    },
    updateSpace: async (id) => void (await ask('flag a Space', `update public.spaces set personal = true where id = ${lit(id)}`)),
    sharePersonal: async (id) => void (await ask('flag a Space', `select public.share_personal(${lit(id)})`)),
    deleteSpace: async (id) => void (await ask('delete a Space', `delete from public.spaces where id = ${lit(id)}`)),
    removeOthers: async (id) => void (await ask('remove others', `delete from public.members where space_id = ${lit(id)} and user_id <> ${lit(p.me)}`)),
    disableWhole: async () => void (await ask('turn off', 'select public.disable_whole()')),
    invite: (id) => ask('invite', `insert into public.invites (space_id) values (${lit(id)}) returning code`),
    join: (code, name) => ask('join', `select public.join_space(${lit(code)}, ${lit(name)})`),
    leave: async (id) => void (await ask('leave', `delete from public.members where space_id = ${lit(id)} and user_id = ${lit(p.me)}`)),
  };
}
/** The app opened on this phone: again, if it was closed, with what it had saved. */
export function openApp(p: Phone): void {
  let shared: SharedMap = new Map();
  let personal: ReadonlySet<string> = new Set();
  delete p.meet;
  p.store = createStore(p.db, { outgoing: syncHook(() => shared, () => personal) });
  p.sync = createSync(p.store, remote(p), (s, own) => ((shared = s), (personal = own)));
}
export async function phone(me: string, whole = true, spaceId?: () => string): Promise<Phone> {
  const p = { me, spaceId, db: openNodeSql(':memory:'), hold: false, failed: [] as string[], reads: [] as string[] } as unknown as Phone;
  openApp(p);
  if (whole) {
    await p.sync.enableWhole();
    await syncs(p);
  }
  return p;
}
export async function syncs(...phones: Phone[]): Promise<void> {
  for (const p of phones) assert.equal(await p.sync.now(), true, 'a phone couldn’t sync');
}
export const spaceNamed = (p: Phone, name: string) => Object.values(p.store.getState().spaces).find((s) => s.name === name)!.id;
/** The server's id for a phone's Space ('~unsorted': its ideas in no Space). */
export const serverId = (p: Phone, space: string) =>
  (JSON.parse(p.store.getState().kv[SYNC_KEY]) as { spaces: Record<string, { server: string }> }).spaces[space].server;
export const line = (p: Phone, f: string, body: string) => Object.values(p.store.getState().blocks).find((b) => b.folderId === f && b.body === body)!.id;
/** An idea as a phone shows it, in the same terms as `copy`. */
export function shows(p: Phone, f: string): Copy | null {
  const s = p.store.getState();
  if (!s.folders[f]) return null;
  return {
    title: s.folders[f].title,
    urgency: s.folders[f].gravity ?? null,
    lines: Object.values(s.blocks).filter((b) => b.folderId === f).sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1)).map((b) => asLine(b.body, b.kind, b.pinned)),
    times: Object.values(s.schedules).filter((t) => t.folderId === f).map((t) => asTime(t.startMinute, t.travelMinutes)).sort(),
    checkIns: Object.values(s.occurrences).filter((o) => o.goalId === f).length,
  };
}
/** (An Undo can put an idea back in a Space that's been deleted on another phone since, as ever: that says nothing.) */
export const spacesOf = (p: Phone, f: string) => (p.store.getState().folderSpaces[f] ?? []).flatMap((s) => p.store.getState().spaces[s]?.name ?? []).sort();

/** The other ideas a phone has. */
export const others = (p: Phone, ...f: string[]) => Object.keys(p.store.getState().folders).filter((x) => !f.includes(x));

/** Loses its signal once it has pulled: it knows of both copies, and nothing's been done about it. */
export async function hears(p: Phone): Promise<void> {
  let n = 0;
  p.meet = (when) => {
    if (when === 'ask' && n++) throw new Error('no signal');
  };
  assert.equal(await p.sync.now(), false);
  delete p.meet;
}
/**
 * These phones and Spaces (server ids) as the app and the server before this left them, with an idea live in his own and
 * in a shared one: each phone has heard of all there is and looked for nothing, and no copy says since when it's been live.
 */
export async function asBefore(phones: readonly Phone[], spaces: readonly string[]): Promise<void> {
  await sql(`set session_replication_role = replica; update public.folders set live_since = null where space_id = any (${lit(`{${spaces.join()}}`)})`);
  const now = await sql('select pg_current_xact_id()');
  for (const p of phones) {
    p.db.run("delete from kv where key = 'sync.whole.apart'");
    p.db.run("update kv set value = json_set(value, '$.cursor', ?) where key = 'sync.v1'", [now]);
    openApp(p);
    p.reads = [];
  }
}

/** What `agree` compares: a copy with its check-ins one by one, by when each starts. */
type Whole = Omit<Copy, 'checkIns'> & { checkIns: string[] };
/** Every idea live on the server that a person can see there: by its id, then by its Space's. */
async function seen(me: string): Promise<Record<string, Record<string, Whole>>> {
  const live = (t: string) => `(select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.${t} r where r.space_id = d.space_id and r.folder_id = d.id and r.deleted_at is null)`;
  const all = JSON.parse(await sql(`select coalesce(jsonb_agg(to_jsonb(d) || jsonb_build_object('lines', ${live('blocks')}, 'times', ${live('schedules')}, 'checkIns', ${live('occurrences')})), '[]')
    from public.folders d join public.members m on m.space_id = d.space_id and m.user_id = ${lit(me)} where d.deleted_at is null`)) as (Row & Record<'lines' | 'times' | 'checkIns', Row[]>)[];
  const out: Record<string, Record<string, Whole>> = {};
  for (const d of all) {
    (out[String(d.id)] ??= {})[String(d.space_id)] = {
      title: String(d.title),
      urgency: d.gravity as number | null,
      lines: d.lines.sort((x, y) => Number(x.position) - Number(y.position) || (String(x.id) < String(y.id) ? -1 : 1)).map((l) => asLine(String(l.body), String(l.kind), l.pinned)),
      times: d.times.map((t) => asTime(t.start_minute, t.travel_minutes)).sort(),
      checkIns: d.checkIns.map((o) => String(o.start_minute)).sort(),
    };
  }
  return out;
}
/**
 * With everything sent and heard, each phone shows just what's on the server: every idea its person can see there, as
 * the copy in the Space it lives in as far as the phone knows, and in that Space; and all of one person's phones show
 * the same. (With whole-Budge sync off, it has private ideas besides.) Of an idea live in two shared Spaces, two phones
 * can show one copy each. `but`: ideas to leave out; `unheard`: also of which ideas there are. `places`: whether all
 * the phones must have an idea in the same Spaces. `extra`: lines, times (check-ins too) a phone may have by itself;
 * `lacks`: those one may not have.
 */
export async function agree(phones: readonly Phone[], why: string, { but = new Set<string>(), unheard = new Set<string>(), places = (_idea: string): boolean => true, extra = (_idea: string, _what: string): boolean => false, lacks = (_p: Phone, _idea: string, _what: string): boolean => false } = {}): Promise<void> {
  const said = new Map<string, unknown>();
  for (const p of phones) {
    const { kv, folders, occurrences } = p.store.getState();
    const on = kv['sync.whole'] === 'on';
    const spaces = (JSON.parse(kv[SYNC_KEY]) as { spaces: Record<string, { server: string; personal?: true }> }).spaces;
    const homes = JSON.parse(kv[HOMES_KEY] ?? '{}') as Record<string, string>;
    const there = await seen(p.me);
    const shown = (f: string) => {
      const [is, copy] = [shows(p, f), there[f][spaces[homes[f]]?.server]];
      const just = (of: 'lines' | 'times' | 'checkIns', all: string[]) => all.filter((x) => copy?.[of].includes(x) || !extra(f, x));
      const checkIns = Object.values(occurrences).filter((o) => o.goalId === f).map((o) => String(o.startMinute)).sort();
      return is && { ...is, lines: just('lines', is.lines), times: just('times', is.times), checkIns: just('checkIns', checkIns) };
    };
    assert.deepEqual([p.failed, p.store.pendingPushes(10)], [[], []], `${why}: something is still to send`);
    if (on) assert.deepEqual(...([folders, there].map((x) => Object.keys(x).filter((f) => !unheard.has(f)).sort()) as [string[], string[]]), `${why}: the ideas a phone has, and the server’s`);
    for (const [f, copies] of Object.entries(there)) {
      if (but.has(f) || unheard.has(f)) continue;
      const [is, copy] = [shows(p, f), copies[spaces[homes[f]]?.server]];
      const has = copy && { ...copy, lines: copy.lines.filter((x) => is?.lines.includes(x) || !lacks(p, f, x)), times: copy.times.filter((x) => is?.times.includes(x) || !lacks(p, f, x)) };
      assert.deepEqual(shown(f), has, `${why}: what a phone shows, and the copy it’s of`);
      if (homes[f] !== '~unsorted') assert.ok((p.store.getState().folderSpaces[f] ?? []).includes(homes[f]), `${why}: an idea isn’t in the Space it lives in`);
    }
    if (!on) continue;
    const all = Object.keys(folders).sort().filter((f) => !but.has(f) && !unheard.has(f) && Object.keys(there[f]).length === 1).map((f) => [f, shown(f), places(f) ? spacesOf(p, f) : []]);
    if (said.has(p.me)) assert.deepEqual(all, said.get(p.me), `${why}: two phones of one person`);
    said.set(p.me, all);
  }
}

/** Several cases at once, each about people of its own. */
export async function each<T>(cases: Iterable<T>, one: (x: T) => Promise<void>, at = 8): Promise<void> {
  const left = [...cases].reverse();
  await Promise.all(Array.from({ length: at }, async () => {
    while (left.length) await one(left.pop()!);
  }));
}
