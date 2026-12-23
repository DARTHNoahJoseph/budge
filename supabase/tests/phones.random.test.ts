/**
 * Three phones, Olive's and two of Ed's, doing what people do in any order, with the server's real functions (phones.ts).
 * Each run is a seed's: `PHONES_SEED=17` runs that one, and says what it does; `PHONES_RUNS=2000 PHONES_FROM=5000` runs
 * that many, from that one on.
 *
 * Some start as the app and the server before this left them: an idea live in his own Space and in a shared one, that
 * nobody will look for. A sync can have another phone's in the middle of it, or its own person still writing; and one
 * request can fail, or all after it.
 *
 * Every word written is one of a kind (a time, or a check-in, by when it starts), so it can be followed. As each write is
 * sent:
 * - nothing Ed wrote in an idea of his own goes to a Space he shares, unless he puts the idea there;
 * - no phone writes over words, or deletes them, unless its person did that;
 * - a sync fails only if a request did.
 * And once everything's sent and heard, no word is missing that nobody took away, and every phone shows what the server
 * has (`agree`).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Row } from '../../src/data/rows';
import type { Store } from '../../src/data/store';
import type { BatchOp } from '../../src/sync/engine';
import { agree, asBefore, each, hears, lit, openApp, person, phone, serverId, shows, spaceNamed, spacesOf, sql, syncs, type Phone } from './phones';

const RUNS = Number(process.env.PHONES_RUNS ?? 240);
const FROM = Number(process.env.PHONES_FROM ?? 1);
const ONE = process.env.PHONES_SEED;

/** Numbers that look random, the same for a seed every time (mulberry32). */
function dice(seed: number): (n: number) => number {
  let a = seed * 2654435761;
  return (n) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}
/** Every word a phone shows, by where: the titles, the lines, and the times and check-ins (`w12` starts at 0:12). */
function words(p: Phone): Map<string, { w: string; idea: string; row: string }> {
  const { folders, blocks, schedules, occurrences } = p.store.getState();
  return new Map([
    ...Object.values(folders).map((f) => ({ w: f.title, idea: f.id, row: f.id })),
    ...Object.values(blocks).map((b) => ({ w: b.body, idea: b.folderId, row: b.id })),
    ...Object.values(schedules).map((t) => ({ w: `w${t.startMinute}`, idea: t.folderId, row: t.id })),
    ...Object.values(occurrences).map((o) => ({ w: `w${o.startMinute}`, idea: o.goalId, row: o.id })),
  ].map((x) => [`${x.row} ${x.w}`, x]));
}
/** …and just the words. */
const says = (p: Phone) => new Set([...words(p).values()].map((x) => x.w));
const TABLES = { folders: 'title', blocks: 'body', schedules: 'start_minute', occurrences: 'start_minute' } as const;

async function run(seed: number, say: (s: string) => void): Promise<void> {
  const roll = dice(seed);
  const pick = <T>(of: readonly T[]): T => of[roll(of.length)];
  let n = 0;
  const word = () => `w${++n}`;
  let made = 0; // Spaces

  const spaceId = () => `${String(roll(1e9)).padStart(9, '0')}${randomUUID().slice(0, 8)}`; // (in an order that's the seed's)
  const olive = await phone(await person(), true, spaceId);
  const ed = await phone(await person(), true, spaceId);
  for (const name of ['Mine', 'Attic']) ed.store.createSpace(name, '#111111');
  for (const [name, of, other] of [['Yard', olive, ed], ['Club', ed, olive]] as const) await other.sync.join(await of.sync.share(of.store.createSpace(name, '#222222')!.id), 'Friend');
  const make = (p: Phone, space: string) =>
    p.store.createFolderWith({ title: word(), lines: [word(), word()].map((body) => ({ kind: 'text' as const, body })), spaceIds: [spaceNamed(p, space)] }, 'Made');
  make(olive, 'Yard');
  make(ed, 'Mine');
  await syncs(olive, ed, olive, ed);
  const sid = { Yard: serverId(olive, spaceNamed(olive, 'Yard')), Club: serverId(olive, spaceNamed(olive, 'Club')) };
  // One run in four starts from before the update; his other phone shows Olive's copy, or his.
  const [old, other] = [roll(4) === 0, roll(2)];
  let b: Phone | null = null;
  if (old) {
    const [f] = Object.values(olive.store.getState().folders).map((x) => x.id);
    ed.store.addToSpace([f], spaceNamed(ed, 'Mine'));
    await syncs(ed, ed);
    if (other) b = await phone(ed.me, true, spaceId);
    olive.store.deleteFolder(f);
    const mark = olive.store.undoMark();
    await syncs(olive, ed, ed);
    ed.store.updateFolder(f, { title: word() });
    ed.store.addNote(f, word());
    await syncs(ed, ed);
    b ??= await phone(ed.me, true, spaceId);
    olive.store.undo(mark);
    await syncs(olive, olive);
    for (const p of [ed, b]) await hears(p);
    await asBefore([olive, ed, b], [sid.Yard, serverId(ed, spaceNamed(ed, 'Mine'))]);
  }
  const phones = { olive, a: ed, b: b ?? (await phone(ed.me, true, spaceId)) };
  const said = new Set(Object.values(phones).flatMap((p) => [...says(p)]));
  const began = new Map(Object.entries(phones).map(([who, p]) => [who, p.store.undoMark() ?? 0])); // (what's above stays done)
  const shared = new Set([sid.Yard, sid.Club]);
  /** Shared Spaces Ed isn't in any more, or Olive isn't: what one of them hadn't sent to it goes, as ever. */
  const over = new Set<string>();

  /** Ed's words in his own ideas; and the ideas he put in a Space he shares: what's in those may go there. */
  const his = new Set<string>();
  const put = new Set<string>();
  /** …and those whose version he was moving when that turned out to be another idea already: it's that one he put there. */
  const moved: { p: Phone; f: string; at: ReturnType<Phone['store']['follow']> }[] = [];
  const isPut = (f: string) => put.has(f) || moved.some((m) => m.at.now(m.f) === f);
  /**
   * Ideas of his own he put in one he shares as well: that says where his is, not what's in it. But with sync off a phone
   * has one version, and it's the shared one, as ever.
   */
  const placed = new Set<string>();
  const inOff = (p: Phone, f: string) => p.store.getState().kv['sync.whole'] !== 'on' && spacesOf(p, f).some((s) => s === 'Yard' || s === 'Club');
  function putByOff(): void {
    for (const p of [phones.a, phones.b]) for (const f of placed) if (inOff(p, f)) put.add(f);
  }
  /** Words someone took out of an idea themselves (`idea word`); and those, with the ones that went by what they did: they needn't be anywhere. */
  const removed = new Set<string>();
  const taken = new Set<string>();
  /** Ideas with two copies that are both his own, which this run says nothing about, and the words in them. */
  const two = new Set<string>();
  const unsaid = new Set<string>();
  function leaveOut(f: string): void {
    two.add(f);
    for (const p of [phones.a, phones.b]) for (const { w, idea } of words(p).values()) if (idea === f) unsaid.add(w);
  }
  /**
   * Ideas a phone had when it turned sync on (it doesn't say which of his own Spaces they're in), or deleted (it doesn't
   * hear where another phone puts them, if they come back). As ever.
   */
  const again = new Set<string>();
  /** Ideas somebody deleted, or moved, somewhere. One that comes back for something unsent comes whole, over what's new: as ever. */
  const left = new Set<string>();
  /** What a phone sent that it never should (thrown at the end: there, the phone would take it for no signal). */
  const wrong: string[] = [];
  /** Per phone: what its person typed or did, and what of it isn't sent yet. */
  const onEach = <T>(of: () => T) => new Map(Object.keys(phones).map((k) => [k, of()]));
  const typed = onEach(() => new Set<string>());
  /** What it sent (`row word`). If the answer was lost it sends that again, over what's new there: as ever. */
  const told = onEach(() => new Set<string>());
  const handled = onEach(() => new Set<string>());
  /** What each phone did to an idea: whether that moved or deleted it, the words it put there, and who has heard. */
  const did: { who: string; f: string; moved: boolean; put: string[]; sent: boolean; heard: Set<string> }[] = [];
  /** What each phone has written on the server; and how much there was of that, and of the above, when each last pulled. */
  const landed: { who: string; w: string }[] = [];
  const pulled = onEach(() => ({ at: 0, landed: 0 }));
  /** Words one phone put in an idea that another was moving or deleting, when one hadn't heard of the other… */
  const crossed = new Set<string>();
  /** …ideas whose Space was deleted; and lines deleted where no other phone hears of it, with sync off. */
  const spaceless = new Set<string>();
  const quietly = new Set<string>();
  /** Ideas that became two: a word taken out of his own version wasn't taken out of the shared one. */
  const parted = new Set<string>();
  /**
   * Ideas a phone deleted and then had back once the server had that: a line another phone wrote meanwhile isn't there
   * until it changes. Or deleted in a Space they were out of before that was sent, when another phone had moved it. As ever.
   */
  const unheard = new Set<string>();
  /** …or by a move on another phone (`phone idea word`: what it hadn't heard of when it deleted that). As ever. */
  const missed = new Set<string>();
  /** Whether a phone's person did something to an idea, or to a row in it: the version of his own it became counts too. */
  const worked = (who: string, f: string, row = f): boolean =>
    [f, row].some((x) => handled.get(who)!.has(x)) || (f.length === 28 && [...parted].some((x) => handled.get(who)!.has(x)));
  function touch(who: string, f: string, moved: boolean, put: string[] = []): void {
    if (!phones[who as keyof typeof phones].store.getState().folders[f]) for (const d of did) if (d.f === f && d.who !== who && !d.heard.has(who)) for (const w of d.put) missed.add(`${who} ${f} ${w}`);
    for (const d of did) if (d.f === f && d.who !== who && !d.heard.has(who) && (moved || d.moved)) for (const w of [...d.put, ...put]) crossed.add(w);
    did.push({ who, f, moved, put, sent: false, heard: new Set() });
  }
  /** Whether another phone wrote this after this one last pulled. */
  const since = (who: string, w: string) => landed.slice(pulled.get(who)!.landed).some((x) => x.who !== who && x.w === w);
  /** A phone has synced: it's heard what was sent, and has sent what it did. */
  function done(who: string): void {
    for (const [i, d] of did.entries()) d.who === who ? (d.sent = true) : d.sent && i < pulled.get(who)!.at && d.heard.add(who);
  }
  for (const w of [...says(ed), ...says(phones.b)]) if (!says(olive).has(w)) his.add(w);

  /** The Space (server id) the copy a phone shows is in. */
  const home = (p: Phone, f: string): string | undefined => {
    const { kv } = p.store.getState();
    return (JSON.parse(kv['sync.v1']) as { spaces: Record<string, { server: string }> }).spaces[(JSON.parse(kv['sync.homes'] ?? '{}') as Record<string, string>)[f]]?.server;
  };
  const inShared = (p: Phone, f: string) => shared.has(home(p, f) ?? '');
  /** The words in the ideas a phone shows from a Space someone is out of now. */
  function outOf(): void {
    for (const p of Object.values(phones)) for (const { w, idea } of words(p).values()) if (over.has(home(p, idea) ?? '')) unsaid.add(w), again.add(idea), left.add(idea), spaceless.add(idea), crossed.add(w);
  }

  /** Something its person does on a phone, and what that means for the words. */
  function act(who: string, what: string, go: () => unknown): void {
    const then = n;
    const p = phones[who as keyof typeof phones];
    const before = words(p);
    const queued = p.store.pendingPushes(100000).filter((x) => x.table === 'folders');
    const was = new Map(Object.keys(p.store.getState().folders).map((f) => [f, inShared(p, f)]));
    const places = new Map([...was.keys()].map((f) => [f, spacesOf(p, f)]));
    const names = () => Object.values(p.store.getState().spaces).map((s) => s.name);
    const [had, held] = [names(), Object.values(phones).flatMap((q) => Object.keys(q.store.getState().folders).map((f) => ({ f, in: spacesOf(q, f) })))];
    if (go() === false) return;
    for (const gone of had.filter((s) => !names().includes(s))) for (const x of held) if (x.in.includes(gone)) spaceless.add(x.f);
    say(`${who}: ${what}`);
    const after = words(p);
    for (const f of Object.keys(p.store.getState().folders)) if (what === 'undoes' && !was.has(f) && !queued.some((x) => x.id === f && x.kind === 'tombstone')) unheard.add(f);
    for (const [at, { w, idea, row }] of before) {
      if (after.has(at)) continue;
      // (Another phone took it out as well, and hadn't been heard of: a line deleted there is back for this, and goes once
      // the idea moves, without a word to a third phone. As ever.)
      if (removed.has(`${idea} ${w}`)) quietly.add(w);
      removed.add(`${idea} ${w}`), taken.add(w), handled.get(who)!.add(idea).add(row), touch(who, idea, !p.store.getState().folders[idea]);
      if (p.store.getState().kv['sync.whole'] !== 'on' && !was.get(idea)) quietly.add(w);
    }
    for (const [at, { w, idea, row }] of after) {
      // (An Undo can put a line back whose idea has left this phone since: nobody sees it there, and it isn't sent. As ever.)
      if (before.has(at) || !p.store.getState().folders[idea]) continue;
      touch(who, idea, !was.has(idea), [w]);
      removed.delete(`${idea} ${w}`), taken.delete(w); // new, or back by an Undo
      typed.get(who)!.add(w);
      handled.get(who)!.add(row);
      if (who !== 'olive' && Number(w.slice(1)) > then && !inShared(p, idea)) his.add(w);
    }
    for (const f of Object.keys(p.store.getState().folders)) {
      const now = inShared(p, f);
      if (String(places.get(f)) !== String(spacesOf(p, f))) handled.get(who)!.add(f), touch(who, f, true);
      if (who !== 'olive' && now && was.get(f) !== true) {
        put.add(f);
        moved.push({ p, f, at: p.store.follow() });
      }
      if (who !== 'olive' && spacesOf(p, f).some((s) => (s === 'Yard' || s === 'Club') && !places.get(f)?.includes(s))) placed.add(f);
    }
    putByOff();
    outOf();
  }

  /** What a phone's batch would do, just before it does. */
  async function watch(who: string, ops: BatchOp[]): Promise<void> {
    if (ONE) for (const op of ops) say(`  ${who} sends ${JSON.stringify(op, (k, v) => (v === null || /_at$|^(color|position|symbol|gravity|kind|checked|pinned|notes_custom)$/.test(k) ? undefined : v))}`);
    for (const op of ops) {
      if (op.op === 'upsert' || op.op === 'patch') {
        const rows = op.op === 'upsert' ? op.rows : [{ ...op.fields, id: op.id, space_id: op.space_id }];
        for (const r of rows) {
          const col = TABLES[op.table as keyof typeof TABLES];
          if ((r as Row)[col] === undefined) continue;
          const said = col === 'start_minute' ? `w${(r as Row)[col]}` : String((r as Row)[col]);
          const [had, f] = (await sql(`select ${col === 'start_minute' ? `'w' || ${col}` : col}, ${op.table === 'folders' ? 'id' : 'folder_id'} from public.${op.table}
            where space_id = ${lit(String(r.space_id))} and id = ${lit(String(r.id))} and deleted_at is null`)).split('|');
          if (op.op === 'patch' && !had) continue; // not there: it changes nothing
          const idea = String(op.table === 'folders' ? r.id : r.folder_id ?? f);
          if (shared.has(String(r.space_id)) && his.has(said) && !isPut(idea)) wrong.push(`${who} sent ${said}, his own, to a Space he shares`);
          const resent = told.get(who)!.has(`${r.id} ${said}`);
          told.get(who)!.add(`${r.id} ${said}`), landed.push({ who, w: said });
          // New there, or back for everyone: a phone with an edit to it hadn't heard it was gone.
          if (!had) removed.delete(`${idea} ${said}`), touch(who, idea, false, [said]);
          if (!had || had === said) continue;
          const back = op.op === 'upsert' && left.has(idea) && [...words(phones[who as keyof typeof phones]).values()].some((x) => x.idea === idea && handled.get(who)!.has(x.row));
          // It makes the two from what it read, and another phone has made them, and written there, since: that goes. (A
          // sync reads and writes in two calls; nobody has the new idea long enough before to have much in it.)
          const between = op.op === 'upsert' && idea.length === 28 && !phones[who as keyof typeof phones].store.getState().folders[idea] && since(who, had);
          if (!typed.get(who)!.has(said) && !worked(who, f) && !resent && !back && !between) wrong.push(`${who} wrote ${said} over ${had}, and nobody did that`);
          say(`  ${who} writes ${said} over ${had}`);
          taken.add(had);
        }
      }
      if (op.op === 'tombstone' && op.table === 'folders') for (const f of op.ids) left.add(f);
      if (op.op === 'tombstone' && op.table === 'folders' && !shared.has(op.space_id)) {
        for (const f of op.ids) if (await sql(`select 1 from public.folders where id = ${lit(f)} and space_id = any (${lit(`{${[...shared].join()}}`)}) and deleted_at is null limit 1`)) parted.add(f);
      }
      if (op.op === 'tombstone') {
        const gone = JSON.parse(await sql(`select coalesce(jsonb_agg(jsonb_build_object('w', body, 'f', folder_id, 'r', id)), '[]')
          from (select space_id, body, folder_id, id, deleted_at from public.blocks union all select space_id, title, id, id, deleted_at from public.folders
            union all select space_id, 'w' || start_minute, folder_id, id, deleted_at from public.schedules union all select space_id, 'w' || start_minute, folder_id, id, deleted_at from public.occurrences) x
          where space_id = ${lit(op.space_id)} and deleted_at is null and ${op.table === 'folders' ? 'folder_id' : 'id'} = any (${lit(`{${op.ids.join()}}`)})`)) as { w: string; f: string; r: string }[];
        for (const { w, f, r } of gone) if (worked(who, f, r) || (parted.has(f) && since(who, w))) taken.add(w); // (or in between, as above)
      }
    }
  }

  /** Two of his phones each moved an idea to another Space of his: two copies, both his own. (Or about to be, by `ops`.) */
  async function twice(ops: BatchOp[] = []): Promise<void> {
    const live = await sql(`select f.id, f.space_id from public.folders f join public.spaces s on s.id = f.space_id where s.owner_id = ${lit(ed.me)} and s.personal and f.deleted_at is null`);
    const at = new Set(live.split('\n').filter(Boolean));
    for (const op of ops) if (op.op === 'upsert' && op.table === 'folders') for (const r of op.rows) if (!shared.has(String(r.space_id))) at.add(`${r.id}|${r.space_id}`);
    for (const op of ops) if (op.op === 'tombstone' && op.table === 'folders') for (const id of op.ids) at.delete(`${id}|${op.space_id}`);
    const ideas = [...at].map((x) => x.split('|')[0]);
    for (const f of ideas) if (ideas.indexOf(f) !== ideas.lastIndexOf(f)) leaveOut(f);
  }
  const seen = (who: string): Phone['meet'] => async (when, what, ops) => {
    if (what === 'pull' && when === 'ask') pulled.set(who, { at: did.length, landed: landed.length });
    if (what !== 'push') return;
    if (when === 'ask') await watch(who, ops);
    await twice(when === 'ask' ? ops : []);
  };
  /**
   * Sync back on. If another phone of his had ideas of Ed's own on the server first, those are two copies that are both
   * his own: what the server says of them is taken, as ever (a backup is made here first), and a line that's only here
   * stays only here. Those ideas are left out of the last two checks.
   */
  async function turnOn(who: string, p: Phone): Promise<void> {
    const there = new Set((await sql(`select f.id from public.folders f join public.spaces s on s.id = f.space_id where s.owner_id = ${lit(p.me)} and s.personal`)).split('\n'));
    for (const f of Object.keys(p.store.getState().folders)) again.add(f), there.has(f) && leaveOut(f);
    await p.sync.enableWhole();
  }

  /** Phones in the middle of a sync (or of turning it on or off): their person can write there, and nothing else can start. */
  const busy = new Set<string>();
  const during = async (who: string, go: () => Promise<unknown>) => {
    busy.add(who);
    try {
      await go();
    } catch (e) {
      if (!/no signal/.test(String(e))) throw e;
    } finally {
      busy.delete(who);
    }
  };
  async function step(who: 'olive' | 'a' | 'b', inner = false): Promise<void> {
    const p = phones[who];
    const s = p.store.getState();
    // (In the order of their words, not their ids: those are new every time.)
    const linesOf = (f: string) => Object.values(s.blocks).filter((b) => b.folderId === f).map((b) => ({ id: b.id, says: b.body })).sort((x, y) => (x.says < y.says ? -1 : 1));
    const f = pick(Object.values(s.folders).map((x) => ({ id: x.id, says: [x.title, ...linesOf(x.id).map((l) => l.says)].join() })).sort((x, y) => (x.says < y.says ? -1 : 1)))?.id;
    const l = pick(linesOf(f))?.id;
    const t = Object.values(s.schedules).find((x) => x.folderId === f);
    const places = Object.values(s.spaces).map((x) => x.name).sort();
    if (!busy.has(who)) p.meet = seen(who);
    const what = busy.has(who) ? 7 + roll(15) : roll(24);
    if (what < 7) return sync(who, p, inner);
    if (what < 23 && !f) return;
    if (what < 9) act(who, `adds a line to ${f}`, () => p.store.addNote(f, word()));
    else if (what < 11) l && act(who, `changes ${s.blocks[l].body} in ${f}`, () => p.store.updateBlock(l, { body: word() }));
    else if (what < 12) act(who, `renames ${f}`, () => p.store.updateFolder(f, { title: word() }));
    else if (what < 13) l && act(who, `deletes ${s.blocks[l].body} in ${f}`, () => p.store.deleteBlock(l));
    else if (what < 14) again.add(f), act(who, `deletes ${f}`, () => p.store.deleteFolder(f));
    else if (what < 16) act(who, 'undoes', () => (p.store.undoMark() ?? 0) > began.get(who)! && p.store.undo(p.store.undoMark()));
    else if (what < 19) {
      const to = roll(5) ? [pick(places)] : [];
      if (who === 'olive' && !to.length) return;
      if (to.length && roll(4) === 0) act(who, `puts ${f} in ${to[0]} too`, () => p.store.addToSpace([f], spaceNamed(p, to[0])));
      else act(who, `moves ${f} to ${to[0] ?? 'no Space'}`, () => p.store.setFolderSpaces(f, to.map((x) => spaceNamed(p, x))));
    } else if (what < 21) {
      if (!t) act(who, `gives ${f} a time`, () => p.store.setSchedule(f, { recur: 'weekly', days: [1], date: null, startMinute: ++n, durationMinutes: 60 }));
      else if (roll(4)) act(who, `changes the time of ${f}`, () => p.store.updateSchedule(f, { startMinute: ++n }, t.id));
      // (A check-in of a time the server never had is refused there, and stays on that phone only. As ever.)
      else if (!Object.values(s.occurrences).some((o) => o.scheduleId === t.id) || (await sql(`select 1 from public.schedules where id = ${lit(t.id)} limit 1`))) act(who, `takes the time of ${f} away`, () => p.store.removeSchedule(t.id));
    } else if (what < 22) {
      const day = `2026-12-${14 + 7 * roll(2)}`;
      const it = { id: `${t?.id}@${day}`, goalId: f, scheduleId: t?.id, date: day, startMinute: ++n, durationMinutes: 60, origin: 'user', status: 'pending', completedAt: null };
      if (t) act(who, `checks ${f} in, for ${day}`, () => p.store.checkIn(it as Parameters<Store['checkIn']>[0], 'done'));
    } else if (what < 23 || inner) return who === 'olive' ? undefined : spaces(who, p, f);
    else await rarely(who, p);
  }
  async function sync(who: 'olive' | 'a' | 'b', p: Phone, inner: boolean): Promise<void> {
    const [mode, at] = [roll(8), roll(6)]; // now and then the signal goes, or the app's closed, midway; or one request fails
    const free = (['olive', 'a', 'b'] as const).filter((x) => x !== who && !busy.has(x));
    const mid = !inner && roll(3) === 0 ? { at: roll(8), who: roll(4) ? pick(free) : who, steps: 1 + roll(2) } : null;
    let k = 0;
    const meet = p.meet!;
    p.meet = async (when, asked, ops) => {
      const now = k++;
      if (mid && now === mid.at) {
        say(`  …meanwhile (${when} ${asked})`);
        for (let j = 0; j < mid.steps; j++) await step(mid.who, true);
        if (mid.who !== who) await sync(mid.who, phones[mid.who], true);
        say('  …');
      }
      await meet(when, asked, ops);
      if (mode === 0 ? now >= at : mode === 1 && now === at) throw new Error('no signal');
    };
    say(`${who}: syncs${mode === 0 ? `, cut off at ${at}` : mode === 1 ? `, and request ${at} fails` : ''}`);
    await during(who, async () => {
      if (!(await p.sync.now()) && mode > 1) wrong.push(`${who} couldn’t sync, and nothing was in its way`);
    });
    if (mode === 0) {
      const mine = moved.filter((m) => m.p === p).map((m) => ({ m, f: m.at.now(m.f) }));
      openApp(p);
      for (const { m, f } of mine) Object.assign(m, { f: f ?? m.f, at: p.store.follow() });
    }
    p.meet = seen(who);
    if (p.store.pendingPushes(1).length) return;
    handled.get(who)!.clear();
    if (mode > 1) done(who);
  }
  /** A Space of his own is made, with an idea put in it at once; or one goes, and what's in it stays, in none. Or sync goes off, or on. */
  async function spaces(who: string, p: Phone, f: string): Promise<void> {
    if (roll(3)) {
      const on = p.store.getState().kv['sync.whole'] === 'on';
      say(`${who}: turns sync ${on ? 'off' : 'on'}`);
      await during(who, () => (on ? p.sync.disableWhole() : turnOn(who, p)));
      return putByOff();
    }
    const own = Object.values(p.store.getState().spaces).filter((x) => !['Yard', 'Club'].includes(x.name)).map((x) => x.name).sort();
    if (roll(2)) act(who, `makes a Space, and moves ${f} there`, () => p.store.setFolderSpaces(f, [p.store.createSpace(`Own ${++made}`, '#333333')!.id]));
    else if (own.length) {
      const gone = pick(own);
      act(who, `deletes ${gone}`, () => p.store.deleteSpace(spaceNamed(p, gone)));
    }
  }
  /** Everything is read again; or Ed is out of Yard, or Olive out of Club, one way or another. */
  async function rarely(who: string, p: Phone): Promise<void> {
    const kind = roll(8);
    const [name, how] = kind < 6 ? ['Yard', kind] as const : ['Club', kind] as const;
    const mine = Object.values(p.store.getState().spaces).find((x) => x.name === name)?.id;
    if (kind < 3 || over.has(sid[name]) || (kind > 3 && (!mine || (kind > 4 && kind < 6) !== (who === 'olive')))) {
      say(`${who} will read everything`);
      return void p.store.queuePushes([], { 'sync.whole.apart': '1' });
    }
    say(how === 3 ? 'Ed is removed from Yard' : `${who} ${how === 4 ? 'leaves' : 'stops sharing'} ${name}`);
    over.add(sid[name]);
    outOf();
    for (const p of [phones.a, phones.b]) for (const x of p.store.pendingPushes(100000)) if (x.table === 'folders' && x.kind === 'tombstone' && x.spaceId === spaceNamed(p, name)) unheard.add(x.id);
    if (how === 3) return void (await sql(`delete from public.members where space_id = ${lit(sid.Yard)} and user_id = ${lit(ed.me)}`));
    if (how > 4) shared.delete(sid[name]);
    await during(who, () => p.sync.leave(mine!));
  }
  for (let i = 0; i < 16; i++) await step(pick(['olive', 'a', 'b'] as const));

  // Everyone's back, with sync on.
  for (const [who, p] of Object.entries(phones)) {
    p.meet = seen(who);
    await syncs(p);
    if (p.store.getState().kv['sync.whole'] !== 'on') await turnOn(who, p);
  }
  for (let i = 0; i < 4; i++) await syncs(...Object.values(phones));
  const now = Object.values(phones).map(says);
  if (ONE) for (const [who, p] of Object.entries(phones)) say(`${who} ends with ${Object.values(p.store.getState().folders).map((f) => `${f.id} ${JSON.stringify(shows(p, f.id))} in ${spacesOf(p, f.id)}`).join('; ')}`);
  const ever = new Set([...typed.values()].flatMap((x) => [...x]));
  const lost = Array.from({ length: n }, (_, i) => `w${i + 1}`).filter((w) => (ever.has(w) || said.has(w)) && !taken.has(w) && !unsaid.has(w) && !now.some((x) => x.has(w)));
  assert.deepEqual(lost, [], 'words that nobody took away');
  assert.deepEqual(wrong, []);
  // (Which Spaces an idea is in isn't compared for some, or for his own version of one: see `again`.
  // A line one phone wrote while another was moving the idea can stay on the phones that heard of it first, and there
  // only: the move didn't know of it. And when a Space is deleted, or a phone's sync is off, nothing says what was deleted
  // there: a phone that hadn't heard keeps that line. As ever, too.)
  await agree(Object.values(phones), 'at the end', { but: two, unheard, places: (f) => !again.has(f) && !(f.length === 28 && [...parted].some((x) => again.has(x))), extra: (f, x) => {
    const w = x.startsWith('w') ? x : `w${x}`; // (a time, by its minute)
    return removed.has(`${f} ${w}`) && !parted.has(f) ? spaceless.has(f) || quietly.has(w) : crossed.has(w);
  }, lacks: (p, f, x) => missed.has(`${Object.entries(phones).find(([, y]) => y === p)![0]} ${f} ${x.startsWith('w') ? x : `w${x}`}`) });
}

test(`${ONE ? `seed ${ONE}` : `${RUNS} random runs, from seed ${FROM}`}: nothing private is shared, nothing is lost, and every phone ends the same`, async () => {
  const failed: string[] = [];
  await each(ONE ? [Number(ONE)] : Array.from({ length: RUNS }, (_, i) => FROM + i), async (seed) => {
    const log: string[] = [];
    try {
      await run(seed, (s) => log.push(s));
    } catch (e) {
      failed.push(`seed ${seed}: ${(e as Error).message}`);
    }
    if (ONE) console.log(log.join('\n'));
  });
  assert.deepEqual(failed, []);
});
