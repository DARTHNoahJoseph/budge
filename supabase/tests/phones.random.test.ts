/**
 * Three phones, Olive's and two of Ed's, doing what people do in any order, with the server's real functions (phones.ts).
 * Each run is a seed's: `PHONES_SEED=17` runs that one, and says what it does; `PHONES_RUNS=2000 PHONES_FROM=5000` runs
 * that many, from that one on.
 *
 * Every word written is one of a kind, so it can be followed. As each write is sent:
 * - nothing Ed wrote in an idea of his own goes to a Space he shares, unless he puts the idea there;
 * - no phone writes over words, or deletes them, unless its person did that.
 * And once everything's sent and heard, no word is missing that nobody took away, and every phone shows what the server
 * has (`agree`).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { BatchOp } from '../../src/sync/engine';
import { agree, each, lit, openApp, person, phone, serverId, shows, spaceNamed, spacesOf, sql, syncs, type Phone } from './phones';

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
type Words = Map<string, { idea: string; row: string }>;
/** Every word a phone shows: the titles, and the lines. */
function words(p: Phone): Words {
  const { folders, blocks } = p.store.getState();
  return new Map([
    ...Object.values(folders).map((f) => [f.title, { idea: f.id, row: f.id }] as const),
    ...Object.values(blocks).map((b) => [b.body, { idea: b.folderId, row: b.id }] as const),
  ]);
}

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
  const phones = { olive, a: ed, b: await phone(ed.me, true, spaceId) };
  const began = new Map(Object.entries(phones).map(([who, p]) => [who, p.store.undoMark() ?? 0])); // (what's above stays done)
  const shared = new Set([serverId(olive, spaceNamed(olive, 'Yard')), serverId(olive, spaceNamed(olive, 'Club'))]);

  /** Ed's words in his own ideas; and the ideas he put in a Space he shares: what's in those may go there. */
  const his = new Set<string>();
  const put = new Set<string>();
  /** Words someone took out of an idea themselves (`idea word`); and those, with the ones that went by what they did: they needn't be anywhere. */
  const removed = new Set<string>();
  const taken = new Set<string>();
  /** Ideas with two copies that are both his own, which this run says nothing about, and the words in them. */
  const two = new Set<string>();
  const unsaid = new Set<string>();
  function leaveOut(f: string): void {
    two.add(f);
    for (const p of [phones.a, phones.b]) for (const [w, { idea }] of words(p)) if (idea === f) unsaid.add(w);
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
  /** Words one phone put in an idea that another was moving or deleting, when one hadn't heard of the other… */
  const crossed = new Set<string>();
  /** …ideas whose Space was deleted; and lines deleted where no other phone hears of it, with sync off. */
  const spaceless = new Set<string>();
  const quietly = new Set<string>();
  /** Ideas that became two: a word taken out of his own version wasn't taken out of the shared one. */
  const parted = new Set<string>();
  /**
   * Ideas a phone deleted and then had back once the server had that: a line another phone wrote meanwhile isn't there
   * until it changes. As ever.
   */
  const unheard = new Set<string>();
  /** Whether a phone's person did something to an idea, or to a row in it: the version of his own it became counts too. */
  const worked = (who: string, f: string, row = f): boolean =>
    [f, row].some((x) => handled.get(who)!.has(x)) || (f.length === 28 && [...parted].some((x) => handled.get(who)!.has(x)));
  function touch(who: string, f: string, moved: boolean, put: string[] = []): void {
    for (const d of did) if (d.f === f && d.who !== who && !d.heard.has(who) && (moved || d.moved)) for (const w of [...d.put, ...put]) crossed.add(w);
    did.push({ who, f, moved, put, sent: false, heard: new Set() });
  }
  /** A phone has synced: it's heard what was sent, and has sent what it did. */
  function done(who: string): void {
    for (const d of did) d.who === who ? (d.sent = true) : d.sent && d.heard.add(who);
  }
  for (const w of words(ed).keys()) if (!words(olive).has(w)) his.add(w);

  const inShared = (p: Phone, f: string) => (p.store.getState().folderSpaces[f] ?? []).some((s) => ['Yard', 'Club'].includes(p.store.getState().spaces[s]?.name));

  /** Something its person does on a phone, and what that means for the words. */
  function act(who: string, what: string, go: () => unknown): void {
    const then = n;
    const p = phones[who as keyof typeof phones];
    const before = words(p);
    const queued = p.store.pendingPushes(100000).filter((x) => x.table === 'folders');
    const was = new Map(Object.keys(p.store.getState().folders).map((f) => [f, inShared(p, f)]));
    const places = new Map([...was.keys()].map((f) => [f, spacesOf(p, f)]));
    if (go() === false) return;
    say(`${who}: ${what}`);
    const after = words(p);
    for (const f of Object.keys(p.store.getState().folders)) if (what === 'undoes' && !was.has(f) && !queued.some((x) => x.id === f && x.kind === 'tombstone')) unheard.add(f);
    for (const [w, { idea, row }] of before) {
      if (after.has(w)) continue;
      removed.add(`${idea} ${w}`), taken.add(w), handled.get(who)!.add(idea).add(row), touch(who, idea, !p.store.getState().folders[idea]);
      if (p.store.getState().kv['sync.whole'] !== 'on' && !was.get(idea)) quietly.add(w);
    }
    for (const [w, { idea, row }] of after) {
      // (An Undo can put a line back whose idea has left this phone since: nobody sees it there, and it isn't sent. As ever.)
      if (before.has(w) || !p.store.getState().folders[idea]) continue;
      touch(who, idea, !was.has(idea), [w]);
      removed.delete(`${idea} ${w}`), taken.delete(w); // new, or back by an Undo
      typed.get(who)!.add(w);
      handled.get(who)!.add(row);
      if (who !== 'olive' && Number(w.slice(1)) > then && !inShared(p, idea)) his.add(w);
    }
    for (const f of Object.keys(p.store.getState().folders)) {
      const now = inShared(p, f);
      if (String(places.get(f)) !== String(spacesOf(p, f))) handled.get(who)!.add(f), touch(who, f, true);
      if (who !== 'olive' && now && was.get(f) !== true) put.add(f);
    }
  }

  /** What a phone's batch would do, just before it does. */
  async function watch(who: string, ops: BatchOp[]): Promise<void> {
    if (ONE) for (const op of ops) say(`  ${who} sends ${JSON.stringify(op, (k, v) => (v === null || /_at$|^(color|position|symbol|gravity|kind|checked|pinned|notes_custom)$/.test(k) ? undefined : v))}`);
    for (const op of ops) {
      if (op.op === 'upsert' || op.op === 'patch') {
        const rows = op.op === 'upsert' ? op.rows : [{ ...op.fields, id: op.id, space_id: op.space_id }];
        for (const r of rows) {
          const said = (op.table === 'folders' ? r.title : r.body) as string | undefined;
          if (said === undefined || !(op.table === 'folders' || op.table === 'blocks')) continue;
          const [had, f] = (await sql(`select ${op.table === 'folders' ? 'title, id' : 'body, folder_id'} from public.${op.table}
            where space_id = ${lit(String(r.space_id))} and id = ${lit(String(r.id))} and deleted_at is null`)).split('|');
          if (op.op === 'patch' && !had) continue; // not there: it changes nothing
          const idea = String(op.table === 'folders' ? r.id : r.folder_id ?? f);
          if (shared.has(String(r.space_id)) && his.has(said) && !put.has(idea)) wrong.push(`${who} sent ${said}, his own, to a Space he shares`);
          const resent = told.get(who)!.has(`${r.id} ${said}`);
          told.get(who)!.add(`${r.id} ${said}`);
          // New there, or back for everyone: a phone with an edit to it hadn't heard it was gone.
          if (!had) removed.delete(`${idea} ${said}`), touch(who, idea, false, [said]);
          if (!had || had === said) continue;
          const back = op.op === 'upsert' && left.has(idea) && [...words(phones[who as keyof typeof phones]).values()].some((x) => x.idea === idea && handled.get(who)!.has(x.row));
          if (!typed.get(who)!.has(said) && !worked(who, f) && !resent && !back) wrong.push(`${who} wrote ${said} over ${had}, and nobody did that`);
          say(`  ${who} writes ${said} over ${had}`);
          taken.add(had);
        }
      }
      if (op.op === 'tombstone' && op.table === 'folders') for (const f of op.ids) left.add(f);
      if (op.op === 'tombstone' && op.table === 'folders' && !shared.has(op.space_id)) {
        for (const f of op.ids) if (await sql(`select 1 from public.folders where id = ${lit(f)} and space_id = any (${lit(`{${[...shared].join()}}`)}) and deleted_at is null limit 1`)) parted.add(f);
      }
      if (op.op === 'tombstone' && (op.table === 'folders' || op.table === 'blocks')) {
        const gone = JSON.parse(await sql(`select coalesce(jsonb_agg(jsonb_build_object('w', body, 'f', folder_id, 'r', id)), '[]')
          from (select space_id, body, folder_id, id, deleted_at from public.blocks union all select space_id, title, id, id, deleted_at from public.folders) x
          where space_id = ${lit(op.space_id)} and deleted_at is null and ${op.table === 'folders' ? 'folder_id' : 'id'} = any (${lit(`{${op.ids.join()}}`)})`)) as { w: string; f: string; r: string }[];
        for (const { w, f, r } of gone) if (worked(who, f, r)) taken.add(w);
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

  for (let i = 0; i < 14; i++) {
    const who = pick(['olive', 'a', 'b'] as const);
    const p = phones[who];
    const s = p.store.getState();
    // (In the order of their words, not their ids: those are new every time.)
    const linesOf = (f: string) => Object.values(s.blocks).filter((b) => b.folderId === f).map((b) => ({ id: b.id, says: b.body })).sort((x, y) => (x.says < y.says ? -1 : 1));
    const f = pick(Object.values(s.folders).map((x) => ({ id: x.id, says: [x.title, ...linesOf(x.id).map((l) => l.says)].join() })).sort((x, y) => (x.says < y.says ? -1 : 1)))?.id;
    const l = pick(linesOf(f))?.id;
    const places = Object.values(s.spaces).map((x) => x.name).sort();
    p.meet = seen(who);
    const what = roll(20);
    if (what < 7) {
      const lost = roll(6) === 0 ? roll(6) : -1; // now and then the signal goes, or the app's closed, midway
      if (lost >= 0) {
        let k = 0;
        const meet = p.meet;
        p.meet = async (when, asked, ops) => {
          await meet!(when, asked, ops);
          if (k++ >= lost) throw new Error('no signal');
        };
      }
      say(`${who}: syncs${lost >= 0 ? `, cut off at ${lost}` : ''}`);
      await p.sync.now().catch((e) => { if (!/no signal/.test(String(e))) throw e; });
      if (lost >= 0) openApp(p);
      if (!p.store.pendingPushes(1).length) handled.get(who)!.clear(), lost < 0 && done(who);
    } else if (!f) continue;
    else if (what < 9) act(who, `adds a line to ${f}`, () => p.store.addNote(f, word()));
    else if (what < 11) l && act(who, `changes ${s.blocks[l].body} in ${f}`, () => p.store.updateBlock(l, { body: word() }));
    else if (what < 12) act(who, `renames ${f}`, () => p.store.updateFolder(f, { title: word() }));
    else if (what < 13) l && act(who, `deletes ${s.blocks[l].body} in ${f}`, () => p.store.deleteBlock(l));
    else if (what < 14) again.add(f), act(who, `deletes ${f}`, () => p.store.deleteFolder(f));
    else if (what < 16) act(who, 'undoes', () => (p.store.undoMark() ?? 0) > began.get(who)! && p.store.undo(p.store.undoMark()));
    else if (what < 19) {
      const to = roll(5) ? [pick(places)] : [];
      if (who === 'olive' && !to.length) continue;
      if (to.length && roll(4) === 0) act(who, `puts ${f} in ${to[0]} too`, () => p.store.addToSpace([f], spaceNamed(p, to[0])));
      else act(who, `moves ${f} to ${to[0] ?? 'no Space'}`, () => p.store.setFolderSpaces(f, to.map((x) => spaceNamed(p, x))));
    } else if (who !== 'olive' && roll(3) === 0) {
      // A Space of his own is made, with an idea put in it at once; or one goes, and what's in it stays, in none.
      const own = Object.values(s.spaces).filter((x) => !['Yard', 'Club'].includes(x.name)).map((x) => x.name).sort();
      if (roll(2)) act(who, `makes a Space, and moves ${f} there`, () => p.store.setFolderSpaces(f, [p.store.createSpace(`Own ${++made}`, '#333333')!.id]));
      else if (own.length) {
        const gone = pick(own);
        for (const q of [phones.a, phones.b]) for (const x of Object.keys(q.store.getState().folders)) if (spacesOf(q, x).includes(gone)) spaceless.add(x);
        act(who, `deletes ${gone}`, () => p.store.deleteSpace(spaceNamed(p, gone)));
      }
    } else if (who !== 'olive') {
      const on = p.store.getState().kv['sync.whole'] === 'on';
      say(`${who}: turns sync ${on ? 'off' : 'on'}`);
      await (on ? p.sync.disableWhole() : turnOn(who, p));
    }
  }

  // Everyone's back, with sync on.
  for (const [who, p] of Object.entries(phones)) {
    p.meet = seen(who);
    await syncs(p);
    if (p.store.getState().kv['sync.whole'] !== 'on') await turnOn(who, p);
  }
  for (let i = 0; i < 4; i++) await syncs(...Object.values(phones));
  const now = Object.values(phones).map((p) => words(p));
  if (ONE) for (const [who, p] of Object.entries(phones)) say(`${who} ends with ${Object.values(p.store.getState().folders).map((f) => `${f.id} ${JSON.stringify(shows(p, f.id))} in ${spacesOf(p, f.id)}`).join('; ')}`);
  const lost = Array.from({ length: n }, (_, i) => `w${i + 1}`).filter((w) => !taken.has(w) && !unsaid.has(w) && !now.some((x) => x.has(w)));
  assert.deepEqual(lost, [], 'words that nobody took away');
  assert.deepEqual(wrong, []);
  // (Which Spaces an idea is in isn't compared for some: see `again`.
  // A line one phone wrote while another was moving the idea can stay on the phones that heard of it first, and there
  // only: the move didn't know of it. And when a Space is deleted, or a phone's sync is off, nothing says what was deleted
  // there: a phone that hadn't heard keeps that line. As ever, too.)
  await agree(Object.values(phones), 'at the end', { but: two, unheard, places: (f) => !again.has(f), extra: (f, l) => (removed.has(`${f} ${l}`) && !parted.has(f) ? spaceless.has(f) || quietly.has(l) : crossed.has(l)) });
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
