/**
 * Three phones, Olive's and two of Ed's, doing what people do in any order, with the server's real functions (phones.ts).
 * Each run is a seed's: `PHONES_SEED=17` runs that one, and says what it does; `PHONES_RUNS=2000 PHONES_FROM=5000` runs
 * that many, from that one on.
 *
 * Some start as the app and the server before this left them: an idea live in his own Space and in a shared one, that
 * nobody will look for. A sync can have another phone's in the middle of it, or its own person still writing; and one
 * request can fail, or all after it. In some, somebody else's write is under way for a while, as on any real server: what's
 * new comes with every pull till that's done. (It does for the runs beside that one, too. So a seed that failed and passes
 * by itself may fail with `PHONES_OLDER=1`, which has one under way all along.)
 *
 * Every word written is one of a kind (a time, or a check-in, by when it starts), so it can be followed. As each write is
 * sent:
 * - nothing Ed wrote in an idea of his own goes to a Space he shares, unless he puts it there: that very version, with
 *   those words, on a phone that showed them, or had them from the server by the time that got there. So not what another
 *   phone of his hadn't sent by then; nor if what he put there is the other one of two that one idea had become, and he
 *   wrote in the one he kept, whether that phone showed him both or hadn't heard. (What he writes in an idea that phone
 *   shows in a shared Space is for the people there, also if it's in another one by then: R118.)
 * - no phone writes over words, or deletes them, unless its person did that;
 * - a sync fails only if a request did.
 * And once everything's sent and heard, no word is missing that nobody took away, and every phone shows what the server
 * has (`agree`); and no idea of his own that he deleted is back, unless somebody had something in it to send.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Row } from '../../src/data/rows';
import type { Store } from '../../src/data/store';
import { madeOf } from '../../src/logic/sync/keep';
import { UNSORTED } from '../../src/logic/sync/outgoing';
import type { BatchOp } from '../../src/sync/engine';
import { agree, asBefore, each, hears, lit, olderWrite, openApp, person, phone, serverId, shows, spaceNamed, spacesOf, sql, syncs, type Phone } from './phones';

const RUNS = Number(process.env.PHONES_RUNS ?? 240);
const FROM = Number(process.env.PHONES_FROM ?? 1);
const ONE = process.env.PHONES_SEED;
const OLDER = !!process.env.PHONES_OLDER;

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
/** The Spaces that sync, as a phone knows them. */
const spacesIn = (p: Phone) => (JSON.parse(p.store.getState().kv['sync.v1']) as { spaces: Record<string, { server: string; personal?: boolean } | undefined> }).spaces;
const TABLES = { folders: 'title', blocks: 'body', schedules: 'start_minute', occurrences: 'start_minute' } as const;

let checked = 0; // (ideas, by the last check but these: said at the end)
async function run(seed: number, say: (s: string) => void): Promise<void> {
  const roll = dice(seed);
  const also = dice(seed + 0.5); // (for what was added later: a seed still does what it did, and this besides)
  const still = dice(seed + 0.25); // (…and after that)
  const later = dice(seed + 0.125); // (…and after that)
  const latest = dice(seed + 0.0625); // (…and after that)
  const newest = dice(seed + 0.03125); // (…and after that)
  const pick = <T>(of: readonly T[]): T => of[roll(of.length)];
  const pickAlso = <T>(of: readonly T[]): T => of[also(of.length)];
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
  const inTwo = new Set(old ? Object.keys(ed.store.getState().folders) : []);
  const phones = { olive, a: ed, b: b ?? (await phone(ed.me, true, spaceId)) };
  const said = new Set(Object.values(phones).flatMap((p) => [...says(p)]));
  const began = new Map(Object.entries(phones).map(([who, p]) => [who, p.store.undoMark() ?? 0])); // (what's above stays done)
  const shared = new Set([sid.Yard, sid.Club]);
  /** Shared Spaces Ed isn't in any more, or Olive isn't: what one of them hadn't sent to it goes, as ever. */
  const over = new Set<string>();

  /** Ed's words in his own ideas; and the ideas he put in a Space he shares, with the words that phone had in them: those may go there. */
  const his = new Set<string>();
  const put = new Map<string, Set<string>>();
  /** …and those whose version he was moving when that turned out to be another idea already: it's that one he put there. */
  const moved: { p: Phone; f: string; at: ReturnType<Phone['store']['follow']>; words: Set<string> }[] = [];
  const wordsOf = (p: Phone, f: string) => new Set([...words(p).values()].flatMap((x) => (x.idea === f ? [x.w] : [])));
  const puts = (p: Phone, f: string) => put.set(f, new Set([...(put.get(f) ?? []), ...wordsOf(p, f)]));
  /** Whether one of these is what the other became, or both are what one idea did. */
  const pair = (f: string, g: string) => f !== g && (madeOf(f) === g.slice(0, 14) || madeOf(g) === f.slice(0, 14) || (f.length === 28 && g.length === 28 && f.slice(0, 14) === g.slice(0, 14)));
  /** What he wrote in one of such two while that phone showed both, and this one was his alone → the others, which it isn't. */
  const kept = new Map<string, Set<string>>();
  const isPut = (f: string, w: string) => !!put.get(f)?.has(w) || moved.some((m) => m.words.has(w) && m.at.now(m.f) === f);
  /**
   * The phones that show his own version of an idea that has just been made two on another (`phone idea` → when): what he
   * writes in it there before that phone has read again is the private one's, whatever he does with the other (word → the
   * idea).
   */
  const unaware = new Map<string, number>();
  const wasHis = new Map<string, string>();
  const hisHere = (who: string, f: string) => (unaware.get(`${who} ${f}`) ?? 0) > read.get(who)!;
  /**
   * Ideas of his own he put in one he shares as well: that says where his is, not what's in it. But with sync off a phone
   * has one version, and it's the shared one, as ever.
   */
  const placed = new Set<string>();
  const inOff = (p: Phone, f: string) => p.store.getState().kv['sync.whole'] !== 'on' && spacesOf(p, f).some((s) => s === 'Yard' || s === 'Club');
  function putByOff(): void {
    for (const p of [phones.a, phones.b]) for (const f of placed) if (inOff(p, f)) puts(p, f);
  }
  /** Words someone took out of an idea themselves (`idea word`); and those, with the ones that went by what they did: they needn't be anywhere. */
  const removed = new Set<string>();
  const taken = new Set<string>();
  /** Word → the phones whose person took it out: one that has it back by Undo doesn't bring it back for the other. */
  const outBy = new Map<string, Set<string>>();
  const takes = (who: string, w: string) => void (taken.add(w), outBy.set(w, new Set([...(outBy.get(w) ?? []), who])));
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
  /**
   * Ideas of his alone that he deleted, with nothing of them still to send on another phone → the Space that was in: they
   * stay deleted. (Not if the server can't say so: that Space went before it was told, or before all have heard. Nor if his
   * other phone did something with it, even moved it to where it is, and that isn't sent, or he hadn't heard he'd put it in
   * another Space there: it's not gone from that one. Nor if he had put it in another Space on one phone just as he deleted
   * the one it was in on the other: that phone lists it in the first, and it's in none, so that's where it stays. As ever.
   * Nor if this phone showed him the shared one, which she had just deleted, too: that's the one he deleted, not his.)
   */
  const buried = new Map<string, string>();
  /** The last write waiting on a phone that's for an idea, or something in it (0 if there's none). */
  function waiting(q: Phone, f: string): number {
    const { blocks, schedules, occurrences } = q.store.getState();
    return Math.max(0, ...q.store.pendingPushes(100000)
      .filter((x) => [x.id, x.row?.folder_id, blocks[x.id]?.folderId, schedules[x.id]?.folderId, occurrences[x.id]?.goalId].includes(f)).map((x) => x.seq));
  }
  async function bury(who: string, p: Phone, f: string): Promise<void> {
    const at = JSON.parse(await sql(`select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'his', s.personal and s.owner_id = ${lit(ed.me)}, 'none', s.unsorted)), '[]')
      from public.folders f join public.spaces s on s.id = f.space_id where f.id = ${lit(f)} and f.deleted_at is null`)) as { id: string; name: string; his: boolean; none: boolean }[];
    const placed = (await sql(`select space_id from public.placements where folder_id = ${lit(f)} and owner_id = ${lit(ed.me)} and deleted_at is null`)).split('\n').filter(Boolean);
    const elsewhere = did.some((d) => d.f === f && d.who !== who && d.moved && !d.heard.has(who)) && placed.some((s) => !p.store.syncView().spacesOf(f).some((x) => spacesIn(p)[x]?.server === s));
    const loose = at.some((x) => x.none) || p.store.pendingPushes(100000).some((x) => x.table === 'folders' && x.kind === 'whole' && x.id === f && x.spaceId === UNSORTED);
    const apart = loose && p.store.syncView().spacesOf(f).length > 0;
    // (His version, deleted along with its Space before the server had it anywhere else: nothing there says it was made of
    // the one his other phone still shows from that Space, so that takes the shared one for it once it's in one of his
    // own. A line only his version had then stays on that phone. As ever.)
    if (loose && who !== 'olive') for (const q of [phones.a, phones.b]) if (q !== p && !q.store.getState().folders[f]) {
      for (const g of Object.keys(q.store.getState().folders)) if (pair(f, g) && !inShared(q, g) && !Object.entries(spacesIn(p)).some(([k, v]) => v?.server === home(q, g) && (k === UNSORTED || p.store.getState().spaces[k]))) two.add(g);
    }
    const sawHers = inShared(p, f);
    act(who, `deletes ${f}`, () => p.store.deleteFolder(f));
    if (apart) unheard.add(f);
    if (who === 'olive' || sawHers || busy.size || at.length !== 1 || !at[0].his || elsewhere || apart || ['a', 'b'].some((x) => (knows.get(x) ?? 0) < turned)) return;
    // (Nor if his other phone has just put it in a Space it hasn't made there yet: that's still to be sent, too.)
    if ([phones.a, phones.b].some((q) => q !== p && spacesOf(q, f).some((x) => !spacesIn(q)[spaceNamed(q, x)]))) return;
    const has = (q: Phone) => at[0].none || Object.entries(spacesIn(q)).some(([k, v]) => v?.server === at[0].id && q.store.getState().spaces[k]);
    // (What he did there to his version of the idea this was made of is work in this one.)
    if (Object.values(phones).some((q) => q !== p && [f, ...Object.keys(q.store.getState().folders).filter((g) => pair(f, g))].some((g) => waiting(q, g)))) return;
    if ([phones.a, phones.b].every((q) => q.store.getState().kv['sync.whole'] === 'on' && has(q))) buried.set(f, at[0].none ? '' : at[0].name);
  }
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
  /** What was taken out of an idea in a sync that moved it, and said to be gone only where it never was: `idea word`. */
  const strays = new Set<string>();
  /** With sync off, ideas a phone has taken out of a Space he shares into one of his own, till it has synced: wherever they go next. */
  const aside = onEach(() => new Set<string>());
  /** Ideas that became two: a word taken out of his own version wasn't taken out of the shared one. */
  const parted = new Set<string>();
  /** The first halves of the new ideas' ids each phone has sent in the sync it's in. */
  const makes = onEach(() => new Set<string>());
  /**
   * Ideas a phone deleted and then had back once the server had that, or that another phone brought back by sending the
   * same again (its answer was lost): a line another phone wrote meanwhile isn't there until it changes. Or deleted in a Space they were out of before that was sent, when another phone had moved it. As ever.
   */
  const unheard = new Set<string>();
  /** Ideas whose delete the server has had (the phone may still have it to send, if the answer was lost). */
  const reached = new Set<string>();
  /** …or that it had still to send when it last asked what's new (`phone idea`): what's new in it then isn't taken. */
  const skipped = new Set<string>();
  /** …or by a move on another phone (`phone idea word`: what it hadn't heard of when it deleted that). As ever. */
  const missed = new Set<string>();
  /**
   * How often he's turned sync off or on, and what each phone has heard of that: what's on the server of his own goes when
   * it's off, so nothing says what was in it, or what he deletes then. One that hasn't heard sends up what it still has.
   */
  let turned = 0;
  const knows = new Map<string, number>();
  /** Whether a phone's person did something to an idea, or to a row in it: the version of his own it became counts too. */
  const worked = (who: string, f: string, row = f): boolean =>
    [f, row].some((x) => handled.get(who)!.has(x)) || (f.length === 28 && [...parted].some((x) => handled.get(who)!.has(x)));
  function touch(who: string, f: string, moved: boolean, put: string[] = []): void {
    if (!phones[who as keyof typeof phones].store.getState().folders[f]) for (const d of did) if (d.f === f && d.who !== who && !d.heard.has(who)) for (const w of d.put) missed.add(`${who} ${f} ${w}`);
    for (const d of did) if (d.f === f && d.who !== who && !d.heard.has(who) && (moved || d.moved)) for (const w of [...d.put, ...put]) crossed.add(w);
    // (With sync off, a line goes to the Space he then takes the idea out of, in one sync. If the idea is in another shared one
    // too, hers goes on there without that line, and only her phone shows it. As on b0599eb.)
    if (moved && phones[who as keyof typeof phones].store.getState().kv['sync.whole'] !== 'on') for (const d of did) if (d.f === f && d.who === who && !d.sent) for (const w of d.put) crossed.add(w);
    did.push({ who, f, moved, put, sent: false, heard: new Set() });
  }
  /** Whether another phone wrote this after this one last pulled. */
  const since = (who: string, w: string) => landed.slice(pulled.get(who)!.landed).some((x) => x.who !== who && x.w === w);
  /** A phone has synced: it's heard what was sent, and has sent what it did. */
  function done(who: string): void {
    makes.get(who)!.clear();
    for (const [i, d] of did.entries()) d.who === who ? (d.sent = true) : d.sent && i < pulled.get(who)!.at && d.heard.add(who);
  }
  for (const w of [...says(ed), ...says(phones.b)]) if (!says(olive).has(w)) his.add(w);

  /** The Space (server id) the copy a phone shows is in. */
  const homeOf = (p: Phone, f: string) => spacesIn(p)[(JSON.parse(p.store.getState().kv['sync.homes'] ?? '{}') as Record<string, string>)[f]];
  const home = (p: Phone, f: string): string | undefined => homeOf(p, f)?.server;
  const inShared = (p: Phone, f: string) => shared.has(home(p, f) ?? '');
  /** The words in the ideas a phone shows from a Space someone is out of now. */
  function outOf(): void {
    for (const p of Object.values(phones)) for (const { w, idea } of words(p).values()) if (over.has(home(p, idea) ?? '')) unsaid.add(w), again.add(idea), left.add(idea), spaceless.add(idea), crossed.add(w);
  }

  /**
   * Which phones moved each idea, deleted it, or deleted a Space it was in; where the last of them put it (null: it's
   * deleted, or nobody did); and which wrote in it where others are too: it can be back there for that, whoever takes it out.
   */
  const where = new Map<string, { by: Set<string>; in: string[] | null; wrote: Set<string> }>();
  const whereIs = (f: string) => where.get(f) ?? where.set(f, { by: new Set(), in: null, wrote: new Set() }).get(f)!;
  const spacesGone = new Map<string, string>(); // (name → the phone it was deleted on)
  /**
   * When each phone last asked what's new and was answered, and when each idea was last taken out of each place (`idea
   * space`). A sync reads and writes in two calls, and the first can fail: one that writes to an idea taken out of there
   * since hasn't heard. If it did something to the idea itself, it puts it back there, whole; if just to a line in it,
   * that's refused, and gone. As on b0599eb.
   */
  let clock = 0;
  const [asks, read] = [onEach(() => 0), onEach(() => 0)];
  const out = new Map<string, number>();
  const justOut = (who: string, f: unknown, space: unknown) => (out.get(`${f} ${space}`) ?? 0) > read.get(who)!;
  /** Lines and times taken out of an idea (`idea word` → on which phone, and the row), till that phone undoes something. */
  const tookOut = new Map<string, { who: string; row: string }>();
  /** Rows somebody wrote in (`phone row`). */
  const changed = new Set<string>();
  /** What a line or time that's been taken out said (row → word). */
  const outSaid = new Map<string, string>();
  /** Spaces he deleted, with what was in them. */
  const emptied: { who: 'a' | 'b'; ideas: string[] }[] = [];
  const lone = (f: string, by?: string) => emptied.some(({ who, ideas }) => (by === undefined || who === by) && ideas.some((x) => x === f || madeOf(x) === f.slice(0, 14)));
  /** Something its person does on a phone, and what that means for the words. */
  function act(who: string, what: string, go: () => unknown): void {
    const then = n;
    const p = phones[who as keyof typeof phones];
    const before = words(p);
    const queued = p.store.pendingPushes(100000).filter((x) => x.table === 'folders');
    const was = new Map(Object.keys(p.store.getState().folders).map((f) => [f, inShared(p, f)]));
    const places = new Map([...was.keys()].map((f) => [f, spacesOf(p, f)]));
    const unsent = p.store.pendingPushes(100000);
    const last = Math.max(0, ...unsent.map((x) => x.seq));
    const names = () => Object.values(p.store.getState().spaces).map((s) => s.name);
    const named = new Map(Object.values(p.store.getState().spaces).map((s) => [s.id, s.name]));
    const [had, held] = [names(), Object.values(phones).flatMap((q) => Object.keys(q.store.getState().folders).map((f) => ({ f, in: spacesOf(q, f) })))];
    if (go() === false) return;
    // (A line he took out goes unsaid if its Space is deleted before that's sent, wherever the idea is by now: his other
    // phone keeps it. As on b0599eb.)
    for (const x of unsent) if (x.kind === 'tombstone' && outSaid.has(x.id) && !p.store.getState().spaces[x.spaceId]) quietly.add(outSaid.get(x.id)!);
    for (const gone of had.filter((s) => !names().includes(s))) {
      for (const x of held) if (x.in.includes(gone)) spaceless.add(x.f);
      for (const [f, at] of buried) if (at === gone) buried.delete(f);
      if (who !== 'olive') emptied.push({ who: who as 'a' | 'b', ideas: held.filter((x) => x.in.includes(gone)).map((x) => x.f) });
    }
    for (const s of had.filter((x) => !names().includes(x))) {
      spacesGone.set(s, who);
      for (const x of where.values()) if (x.in?.includes(s)) x.by.add(who);
    }
    for (const f of new Set([...was.keys(), ...Object.keys(p.store.getState().folders)])) {
      const now = p.store.getState().folders[f] ? spacesOf(p, f) : null;
      if (String(places.get(f)) === String(now)) continue;
      whereIs(f).by.add(who), (whereIs(f).in = now);
      for (const s of now ?? []) if (spacesGone.has(s)) whereIs(f).by.add(spacesGone.get(s)!);
    }
    say(`${who}: ${what}`);
    const after = words(p);
    if (what === 'undoes') for (const [x, by] of tookOut) if (by.who === who) tookOut.delete(x);
    if (/^(deletes w|takes the time)/.test(what)) for (const [at, { w, idea, row }] of before) if (!after.has(at)) tookOut.set(`${idea} ${w}`, { who, row });
    for (const [at, { idea }] of [...before, ...after]) if (before.has(at) !== after.has(at) && inShared(p, idea)) whereIs(idea).wrote.add(who);
    for (const f of Object.keys(p.store.getState().folders)) if (what === 'undoes' && !was.has(f) && (reached.has(f) || skipped.has(`${who} ${f}`) || !queued.some((x) => x.id === f && x.kind === 'tombstone'))) unheard.add(f);
    for (const [at, { w, idea, row }] of before) {
      if (after.has(at)) continue;
      // (Another phone took it out as well, and hadn't been heard of: a line deleted there is back for this, and goes once
      // the idea moves, without a word to a third phone. As ever.)
      if (removed.has(`${idea} ${w}`)) quietly.add(w);
      outSaid.set(row, w);
      buried.delete(idea), removed.add(`${idea} ${w}`), takes(who, w), handled.get(who)!.add(idea).add(row), touch(who, idea, !p.store.getState().folders[idea]);
      if (p.store.getState().kv['sync.whole'] !== 'on' && (!was.get(idea) || aside.get(who)!.has(idea))) quietly.add(w);
    }
    for (const [at, { w, idea, row }] of after) {
      // (An Undo can put a line back whose idea has left this phone since: nobody sees it there, and it isn't sent. As ever.)
      if (before.has(at) || !p.store.getState().folders[idea]) continue;
      buried.delete(idea), touch(who, idea, !was.has(idea), [w]);
      removed.delete(`${idea} ${w}`); // new, or back by an Undo
      const by = outBy.get(w);
      if (!by?.delete(who) || !by.size) taken.delete(w);
      typed.get(who)!.add(w);
      handled.get(who)!.add(row), changed.add(`${who} ${row}`);
      if (who !== 'olive' && what === 'undoes' && inShared(p, idea)) put.set(idea, new Set([...(put.get(idea) ?? []), w])); // (back in one this phone shows in a Space he shares)
      if (who !== 'olive' && Number(w.slice(1)) > then && !inShared(p, idea)) {
        his.add(w);
        const others = Object.keys(p.store.getState().folders).filter((g) => pair(idea, g));
        if (others.length) kept.set(w, new Set(others));
        if (hisHere(who, idea)) wasHis.set(w, idea);
      }
    }
    for (const f of Object.keys(p.store.getState().folders)) {
      const now = inShared(p, f);
      if (p.store.getState().kv['sync.whole'] !== 'on' && was.get(f) && !now) aside.get(who)!.add(f);
      // (Moved to where it is: if somebody deletes it there, it's back for that, all as this phone has it. As ever.)
      if (what.startsWith('moves') && p.store.pendingPushes(100000).some((x) => x.seq > last && x.table === 'folders' && x.id === f)) handled.get(who)!.add(f), now && whereIs(f).wrote.add(who);
      if (waiting(p, f) > last) for (const g of [...buried.keys()]) if (g === f || pair(f, g)) buried.delete(g);
      if (String(places.get(f)) !== String(spacesOf(p, f))) buried.delete(f), handled.get(who)!.add(f), touch(who, f, true);
      if (who !== 'olive' && now && was.get(f) !== true) {
        puts(p, f);
        for (const { w, idea } of after.values()) if (idea === f) kept.delete(w), wasHis.delete(w); // (he put them there with it)
        if (hisHere(who, f)) for (const [w, g] of wasHis) if (g === f) wasHis.delete(w); // (it's his version he put there)
        moved.push({ p, f, at: p.store.follow(), words: wordsOf(p, f) });
      }
      // (Or back in one, from another he shares: his other phone can take it for his own meanwhile, if he stops sharing that.)
      else if (who !== 'olive' && now && what === 'undoes' && String(places.get(f)) !== String(spacesOf(p, f))) puts(p, f), moved.push({ p, f, at: p.store.follow(), words: wordsOf(p, f) });
      const into = spacesOf(p, f).filter((s) => (s === 'Yard' || s === 'Club') && !places.get(f)?.includes(s));
      if (who === 'olive' || !into.length) continue;
      placed.add(f);
      // (In Yard, which this phone takes for shared though Olive has stopped that, and then in Club too: when it hears of
      // Yard, it's in the one he shares that he put it in. Or in his own; that depends on what the pull brings again.)
      const at = homeOf(p, f);
      if (!now && at && !at.personal && into.some((s) => sid[s as keyof typeof sid] !== at.server && shared.has(sid[s as keyof typeof sid]))) puts(p, f);
    }
    putByOff();
    outOf();
  }

  /**
   * With sync back on, a phone's first sync takes an idea out of the Space it left meanwhile and lists it in the new one,
   * and the words follow in its next. If his other phone syncs in between, what that one has of it goes there first, and
   * is what counts; a line that's only on the first stays only there (`idea Space` → the first phone). As ever.
   */
  const listed = new Map<string, 'a' | 'b'>();
  function listing(who: string, ops: BatchOp[]): void {
    const rows = ops.flatMap((op) => (op.op === 'upsert' && op.table === 'folders' ? op.rows.map((r) => `${r.id} ${r.space_id}`) : []));
    for (const at of rows) {
      const first = listed.get(at);
      listed.delete(at);
      if (!first || first === who) continue;
      const f = at.split(' ')[0];
      two.add(f);
      for (const { w, idea } of words(phones[first]).values()) if (idea === f) unsaid.add(w);
    }
    const out = new Set(ops.flatMap((op) => (op.op === 'tombstone' && op.table === 'folders' ? op.ids : [])));
    for (const op of ops) if (op.op === 'place' && who !== 'olive') for (const x of op.rows) {
      const at = `${x.folder_id} ${x.space_id}`;
      if (out.has(x.folder_id) && !rows.includes(at)) listed.set(at, who as 'a' | 'b');
    }
  }
  /** What a phone's batch would do, just before it does. */
  async function watch(who: string, ops: BatchOp[]): Promise<void> {
    for (const op of ops) say(`  ${who} sends ${JSON.stringify(op, (k, v) => (v === null || /_at$|^(color|position|symbol|gravity|kind|checked|pinned|notes_custom)$/.test(k) ? undefined : v))}`);
    listing(who, ops);
    putByOff(); // (this phone may have just heard that sync is off)
    // (What his other phone had sent by now, this one has just read: it's in what he put there.)
    if (who !== 'olive') for (const op of ops) if (op.op === 'upsert' && op.table === 'folders') for (const { id, space_id } of op.rows) {
      const [p, f] = [phones[who as 'a' | 'b'], String(id)];
      if (shared.has(String(space_id))) shares.set(f, { by: who, rows: new Set([...words(p).values()].flatMap((x) => (x.idea === f ? [x.row] : []))) });
      const sent = [...wordsOf(p, f)].filter((w) => landed.some((x) => x.w === w));
      if (shared.has(String(space_id)) && moved.some((m) => m.p === p && (m.f === f || m.at.now(m.f) === f))) put.set(f, new Set([...(put.get(f) ?? []), ...sent]));
    }
    // (What came in after this phone moved the idea, and was taken out here before the move was sent: that's said only
    // where the idea is going, and it was never there. A phone that has it already keeps it. As ever.)
    for (const op of ops) if (op.op === 'tombstone' && (op.table === 'blocks' || op.table === 'schedules')) for (const id of op.ids) {
      const [w, f, from] = (await sql(`select ${op.table === 'blocks' ? 'body' : `'w' || start_minute`}, folder_id, space_id from public.${op.table} t where id = ${lit(id)} and deleted_at is null
        and not exists (select 1 from public.${op.table} x where x.id = t.id and x.space_id = ${lit(op.space_id)}) limit 1`)).split('|');
      const gone = (table: string, x: string) => ops.some((o) => o.op === 'tombstone' && o.table === table && o.space_id === from && o.ids.includes(x));
      if (from && gone('folders', f) && !gone(op.table, id)) strays.add(`${f} ${w}`);
    }
    for (const op of ops) {
      if (op.op === 'upsert' || op.op === 'patch') {
        const rows = op.op === 'upsert' ? op.rows : [{ ...op.fields, id: op.id, space_id: op.space_id }];
        for (const r of rows) {
          const col = TABLES[op.table as keyof typeof TABLES];
          if ((r as Row)[col] === undefined) continue;
          const said = col === 'start_minute' ? `w${(r as Row)[col]}` : String((r as Row)[col]);
          const [had, f] = (await sql(`select ${col === 'start_minute' ? `'w' || ${col}` : col}, ${op.table === 'folders' ? 'id' : 'folder_id'} from public.${op.table}
            where space_id = ${lit(String(r.space_id))} and id = ${lit(String(r.id))} and deleted_at is null`)).split('|');
          // A sync whose pull failed and whose writes get through can send work to a Space another phone has deleted. That's
          // refused, and gone. As ever.
          if (!(await sql(`select 1 from public.spaces where id = ${lit(String(r.space_id))}`))) unsaid.add(said);
          // Nor does a check-in bring back an idea, or a time, that has gone from there: it's on that phone till the idea goes.
          if (op.table === 'occurrences') for (const [table, id] of [['folders', (r as Row).folder_id], ['schedules', (r as Row).schedule_id]] as const) {
            if (!id || ops.some((o) => o.op === 'upsert' && o.table === table && o.rows.some((x) => x.id === id && x.space_id === r.space_id))) continue;
            if (!(await sql(`select 1 from public.${table} where id = ${lit(String(id))} and space_id = ${lit(String(r.space_id))} and deleted_at is null`))) unsaid.add(said);
          }
          if (op.op === 'patch' && !had) continue; // not there: it changes nothing
          if (op.op === 'upsert' && op.table === 'folders' && justOut(who, r.id, r.space_id)) whereIs(String(r.id)).by.add(who);
          if (!had && op.table !== 'folders' && justOut(who, (r as Row).folder_id, r.space_id) && !ops.some((o) => o.op === 'upsert' && o.table === 'folders' && o.rows.some((x) => x.id === (r as Row).folder_id && x.space_id === r.space_id))) unsaid.add(said);
          const idea = String(op.table === 'folders' ? r.id : r.folder_id ?? f);
          if (shared.has(String(r.space_id)) && his.has(said) && !isPut(idea, said)) wrong.push(`${who} sent ${said}, his own, to a Space he shares`);
          if (shared.has(String(r.space_id)) && wasHis.get(said) === idea && !isPut(idea, said)) wrong.push(`${who} sent ${said}, from his own version, to the one he shares`);
          if (shared.has(String(r.space_id)) && kept.get(said)?.has(idea)) wrong.push(`${who} sent ${said}, from the one he kept, to the one he shares`);
          const resent = told.get(who)!.has(`${r.id} ${said}`);
          told.get(who)!.add(`${r.id} ${said}`), landed.push({ who, w: said });
          // An idea back because a phone whose answer was lost sends it again, just after someone deleted it.
          if (!had && resent && op.op === 'upsert' && op.table === 'folders' && reached.has(idea)) unheard.add(idea);
          // New there, or back for everyone: a phone with an edit to it hadn't heard it was gone.
          if (!had) removed.delete(`${idea} ${said}`), touch(who, idea, false, [said]);
          if (!had || had === said) continue;
          const back = op.op === 'upsert' && left.has(idea) && [...words(phones[who as keyof typeof phones]).values()].some((x) => x.idea === idea && handled.get(who)!.has(x.row));
          // It makes the two from what it read, and another phone has made them, and written there, since: that goes. (A
          // sync reads and writes in two calls; nobody has the new idea long enough before to have much in it.)
          const between = op.op === 'upsert' && idea.length === 28 && !phones[who as keyof typeof phones].store.getState().folders[idea] && since(who, had);
          // Nor what it has of an idea whose Space someone is out of now, sent to one of his own: his other phone did that too,
          // since this one read. As ever.
          const both = op.op === 'upsert' && spaceless.has(idea) && since(who, had);
          if (!typed.get(who)!.has(said) && !worked(who, f) && !resent && !back && !between && !both) wrong.push(`${who} wrote ${said} over ${had}, and nobody did that`);
          say(`  ${who} writes ${said} over ${had}`);
          takes(who, had);
        }
      }
      if (op.op === 'upsert' && op.table === 'folders') for (const { id } of op.rows) if (String(id).length === 28) {
        const half = String(id).slice(0, 14);
        makes.get(who)!.add(half);
        if (await sql(`select 1 from public.folders where id = ${lit(String(id))} limit 1`)) continue; // (nothing new)
        for (const k of ['a', 'b'] as const) for (const f of Object.keys(phones[k].store.getState().folders)) {
          if (madeOf(f) !== half || inShared(phones[k], f) || phones[k].store.getState().kv['sync.whole'] !== 'on') continue;
          unaware.set(`${k} ${f}`, ++clock);
          for (const { w, idea } of words(phones[k]).values()) if (idea === f && his.has(w) && !landed.some((x) => x.w === w)) wasHis.set(w, f); // (what was still to be sent there, too)
        }
      }
      // (Another phone can have taken the shared one away since this one read both.)
      if (op.op === 'tombstone' && op.table === 'folders' && !shared.has(op.space_id)) for (const f of op.ids) if (makes.get(who)!.has(madeOf(f))) parted.add(f);
      if (op.op === 'tombstone' && op.table === 'folders') for (const f of op.ids) left.add(f);
      if (op.op === 'tombstone' && op.table === 'folders' && !shared.has(op.space_id)) {
        // (In both now: not one that's in the other as this phone's own move got there, and is sent again.)
        for (const f of op.ids) if (await sql(`select 1 from public.folders x join public.folders y using (id) where id = ${lit(f)} and x.space_id = any (${lit(`{${[...shared].join()}}`)}) and x.deleted_at is null
          and y.space_id = ${lit(op.space_id)} and y.deleted_at is null limit 1`)) parted.add(f);
      }
      if (op.op === 'tombstone') {
        const gone = JSON.parse(await sql(`select coalesce(jsonb_agg(jsonb_build_object('w', body, 'f', folder_id, 'r', id)), '[]')
          from (select space_id, body, folder_id, id, deleted_at from public.blocks union all select space_id, title, id, id, deleted_at from public.folders
            union all select space_id, 'w' || start_minute, folder_id, id, deleted_at from public.schedules union all select space_id, 'w' || start_minute, folder_id, id, deleted_at from public.occurrences) x
          where space_id = ${lit(op.space_id)} and deleted_at is null and ${op.table === 'folders' ? 'folder_id' : 'id'} = any (${lit(`{${op.ids.join()}}`)})`)) as { w: string; f: string; r: string }[];
        for (const { w, f, r } of gone) if (worked(who, f, r) || (parted.has(f) && since(who, w))) taken.add(w), op.table !== 'folders' && removed.add(`${f} ${w}`); // (or in between, as above)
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
  /**
   * He deletes a Space of his. Its ideas go to none, and then, in a call of its own, the Space goes. What his other phone
   * wrote there after this one last read goes with it, as on b0599eb (word → the idea). The idea doesn't.
   */
  const went = new Map<string, string>();
  const going = onEach((): { space: string; f: string; w: string }[] => []);
  async function withIt(who: string, when: 'ask' | 'answer'): Promise<void> {
    if (when === 'ask') return void going.set(who, JSON.parse(await sql(`select coalesce(jsonb_agg(x), '[]') from (select space_id space, id f, title w from public.folders where deleted_at is null
      union all select space_id, folder_id, body from public.blocks where deleted_at is null union all select space_id, folder_id, 'w' || start_minute from public.schedules where deleted_at is null) x`)));
    const left = new Set((await sql('select id from public.spaces')).split('\n'));
    for (const { space, f, w } of going.get(who)!) if (!left.has(space) && since(who, w)) went.set(w, f);
  }
  /**
   * Ideas one of his phones was putting in a Space he shares → which, and the rows it had in them; and those of which the
   * other had more just before it heard: something still to be sent, or a row that got there too late for the first. Only
   * then is there a private one, too.
   */
  const shares = new Map<string, { by: string; rows: Set<string> }>();
  const hadMore = new Set<string>();
  function compare(who: 'a' | 'b'): void {
    const p = phones[who];
    for (const [f, { by, rows }] of shares) {
      if (by === who || !p.store.getState().folders[f] || inShared(p, f)) continue;
      const tookIt = (row: string) => [...tookOut].some(([x, y]) => x.startsWith(`${f} `) && y.row === row && y.who !== 'olive');
      const has = new Set([...words(p).values()].flatMap((x) => (x.idea === f ? [x.row] : [])));
      const waits = p.store.pendingPushes(100000).some((x) => x.table !== 'placements' && !(x.kind === 'patch' && Object.keys(x.row).every((c) => c === 'touched_at')) && (x.id === f || has.has(x.id) || x.row?.folder_id === f || tookIt(x.id)));
      // (One that the first phone took out is none, unless that deleted the Space it was in as well: nothing says then that it
      // was there, and this phone keeps a private one with it. A known issue, N2.)
      if (waits || [...has].some((x) => !rows.has(x) && (!tookIt(x) || lone(f, by)))) hadMore.add(f);
    }
  }
  const seen = (who: string): Phone['meet'] => async (when, what, ops) => {
    if (what === 'delete a Space') await withIt(who, when);
    if (what === 'pull' && when === 'answer' && who !== 'olive') compare(who as 'a' | 'b');
    if (what === 'pull' && when === 'answer') knows.set(who, turned), read.set(who, asks.get(who)!);
    if (what === 'pull' && when === 'ask') {
      asks.set(who, ++clock);
      pulled.set(who, { at: did.length, landed: landed.length });
      const { store } = phones[who as keyof typeof phones];
      for (const x of store.pendingPushes(100000)) if (x.table === 'folders' && x.kind === 'tombstone' && !store.getState().folders[x.id]) skipped.add(`${who} ${x.id}`);
    }
    if (what !== 'push') return;
    if (when === 'ask') await watch(who, ops);
    else for (const op of ops) if (op.op === 'tombstone' && op.table === 'folders') for (const f of op.ids) reached.add(f), out.set(`${f} ${op.space_id}`, ++clock);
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
    else if (what < 14) again.add(f), await bury(who, p, f);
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
    const meet = (p.meet ??= seen(who)!);
    p.meet = async (when, asked, ops) => {
      const now = k++;
      if (mid && now === mid.at) {
        say(`  …meanwhile (${when} ${asked})`);
        for (let j = 0; j < mid.steps; j++) await step(mid.who, true);
        if (mid.who !== who) await sync(mid.who, phones[mid.who], true);
        say('  …');
      }
      const before = read.get(who)!;
      await meet(when, asked, ops);
      if (mode === 0 ? now >= at : mode === 1 && now === at) {
        if (when === 'answer') read.set(who, before);
        throw new Error('no signal');
      }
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
    handled.get(who)!.clear(), aside.get(who)!.clear();
    if (mode > 1) done(who);
  }
  /** A Space of his own is made, with an idea put in it at once; or one goes, and what's in it stays, in none. Or sync goes off, or on. */
  async function spaces(who: string, p: Phone, f: string): Promise<void> {
    if (roll(3)) {
      const on = p.store.getState().kv['sync.whole'] === 'on';
      say(`${who}: turns sync ${on ? 'off' : 'on'}`);
      turned++;
      buried.clear(); // (the server's copies all go, and what a phone still has goes up again)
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
  // In one run in four, someone else's write is under way for some of it.
  const [from, to] = also(4) === 0 || OLDER ? [OLDER ? 0 : also(14), OLDER ? 16 : 3 + also(14)] : [-1, -1];
  let older: Awaited<ReturnType<typeof olderWrite>> | null = null;
  // In one in three, he deletes a Space with something in it at some point; and here and there he does so anyway.
  const tidy = also(3) ? -1 : also(16);
  for (let i = 0; i < 16; i++) {
    if (i === from) say('someone’s write begins'), (older = await olderWrite());
    if (i === to) say('…and is done'), await older?.end(), (older = null);
    await step(pick(['olive', 'a', 'b'] as const));
    // A phone shows both of the two an idea is becoming: he writes in one, and shares the other, there or on his other phone.
    for (const who of ['a', 'b'] as const) {
      const p = phones[who];
      const mine = Object.keys(p.store.getState().folders).filter((f) => !inShared(p, f));
      const two = mine.flatMap((f) => mine.filter((g) => pair(f, g) && g.length === 28).map((g) => [f, g])).sort(([f], [g]) => f.length - g.length)[0];
      if (!two || !also(3)) continue;
      const [f, g] = two;
      const where = Object.values(p.store.getState().spaces).filter((x) => ['Yard', 'Club'].includes(x.name)).map((x) => x.name).sort();
      const [by, first, how] = [pickAlso([who, who, 'a', 'b'] as const), also(2), also(2)];
      const write = () => act(who, `writes in ${f}`, () => (how ? p.store.addNote(f, word()) : p.store.updateFolder(f, { title: word() })));
      if (first) write();
      const to = where.length ? pickAlso(where) : '';
      if (to && phones[by].store.getState().folders[g] && Object.values(phones[by].store.getState().spaces).some((x) => x.name === to)) act(by, `moves ${g} to ${to}`, () => phones[by].store.setFolderSpaces(g, [spaceNamed(phones[by], to)]));
      if (!also(3)) await sync(by, phones[by], true);
      if (!first && p.store.getState().folders[f]) write();
    }
    // Or one phone has made the two, and his other one hasn't heard: he writes there, in his own version, and here he
    // deletes the idea made of it, and the Space it was in, and takes the other to a Space he shares.
    for (const [who, other] of [['a', 'b'], ['b', 'a']] as const) {
      const [p, q] = [phones[who], phones[other]];
      p.meet ??= seen(who);
      const alone = async () => {
        await during(who, () => p.sync.now());
        if (!p.store.pendingPushes(1).length) handled.get(who)!.clear(), aside.get(who)!.clear(), done(who);
      };
      const f = Object.keys(q.store.getState().folders).find((x) => hisHere(other, x) && inShared(p, x));
      const g = f && Object.keys(p.store.getState().folders).find((x) => pair(f, x) && !inShared(p, x));
      if (!f || !g || !later(2)) continue;
      const [gone] = spacesOf(p, g);
      const has = (name: string) => Object.values(p.store.getState().spaces).some((x) => x.name === name); // (each sync can take one)
      act(other, `writes in ${f}`, () => (later(2) ? q.store.addNote(f, word()) : q.store.updateFolder(f, { title: word() })));
      again.add(g), await bury(who, p, g);
      if (later(2)) await alone();
      const where = Object.values(p.store.getState().spaces).filter((x) => ['Yard', 'Club'].includes(x.name)).map((x) => x.name).sort();
      if (where.length && p.store.getState().folders[f]) {
        const to = where[later(where.length)];
        if (later(2)) act(who, `moves ${f} to no Space`, () => p.store.setFolderSpaces(f, [])), await alone();
        if (has(to)) act(who, `moves ${f} to ${to}`, () => p.store.setFolderSpaces(f, [spaceNamed(p, to)])), await alone();
      }
      if (gone && later(4) && has(gone)) act(who, `deletes ${gone}`, () => p.store.deleteSpace(spaceNamed(p, gone))), await alone();
    }
    // Or he moves hers to another Space he shares by way of the one his own is in, or of none, all in one sync: in the
    // Spaces sheet every tap is a write of its own.
    for (const [who, other] of [['a', 'b'], ['b', 'a']] as const) {
      const [p, q] = [phones[who], phones[other]];
      const f = Object.keys(q.store.getState().folders).find((x) => hisHere(other, x) && inShared(p, x));
      const g = f && Object.keys(p.store.getState().folders).find((x) => pair(f, x) && !inShared(p, x));
      const to = f && Object.values(p.store.getState().spaces).map((x) => x.name).filter((x) => ['Yard', 'Club'].includes(x) && !spacesOf(p, f).includes(x)).sort()[0];
      if (!f || !g || !to || !latest(2)) continue;
      p.meet ??= seen(who);
      act(other, `writes in ${f}`, () => (latest(2) ? q.store.addNote(f, word()) : q.store.updateFolder(f, { title: word() })));
      const [his] = spacesOf(p, g);
      for (const by of [...(latest(3) ? [his] : []), ...(latest(3) ? [] : [undefined])]) act(who, `moves ${f} to ${by ?? 'no Space'}`, () => p.store.setFolderSpaces(f, by ? [spaceNamed(p, by)] : []));
      act(who, `moves ${f} to ${to}, in the same sync`, () => p.store.setFolderSpaces(f, [spaceNamed(p, to)]));
      await during(who, () => p.sync.now());
      if (!p.store.pendingPushes(1).length) handled.get(who)!.clear(), aside.get(who)!.clear(), done(who);
    }
    // Or one phone makes the two and loses its signal before the old copy goes; he writes in his own there, and the other
    // phone, that shows hers, takes that to another Space he shares, by way of his own Space, or none, or neither.
    for (const [who, other] of [['a', 'b'], ['b', 'a']] as const) {
      const [p, q] = [phones[who], phones[other]];
      const f = Object.keys(q.store.getState().folders).find((x) => !inShared(q, x) && home(q, x) && inShared(p, x) && q.store.getState().kv['sync.whole'] === 'on' && !q.store.pendingPushes(1000).some((y) => y.table === 'folders' && y.id === x && y.kind !== 'patch'));
      const to = f && Object.values(p.store.getState().spaces).map((x) => x.name).filter((x) => ['Yard', 'Club'].includes(x) && !spacesOf(p, f).includes(x)).sort()[0];
      if (!f || !to || !newest(2)) continue;
      const [his] = spacesOf(q, f);
      let gone = false;
      p.meet ??= seen(who);
      q.meet = async (when, asked, ops) => {
        if (gone || (gone = when === 'ask' && ops.some((op) => op.op === 'tombstone' && op.table === 'folders' && op.ids.includes(f)))) throw new Error('no signal');
        await seen(other)!(when, asked, ops);
      };
      say(`${other}: syncs, and its signal goes before an old copy does`);
      await during(other, () => q.sync.now());
      q.meet = seen(other);
      if (!gone) continue;
      if (q.store.getState().folders[f]) act(other, `writes in ${f}`, () => (newest(2) ? q.store.addNote(f, word()) : q.store.updateFolder(f, { title: word() })));
      for (const by of [[his], [undefined], []][newest(3)]) if (!by || Object.values(p.store.getState().spaces).some((x) => x.name === by)) act(who, `moves ${f} to ${by ?? 'no Space'}`, () => p.store.setFolderSpaces(f, by ? [spaceNamed(p, by)] : []));
      act(who, `moves ${f} to ${to}, in the same sync`, () => p.store.setFolderSpaces(f, [spaceNamed(p, to)]));
      await during(who, () => p.sync.now());
      if (!p.store.pendingPushes(1).length) handled.get(who)!.clear(), aside.get(who)!.clear(), done(who);
      if (newest(2)) await during(other, () => q.sync.now());
    }
    if (i === tidy) {
      const who = pickAlso(['a', 'b'] as const);
      const p = phones[who];
      const full = Object.values(p.store.getState().spaces).filter((x) => !['Yard', 'Club'].includes(x.name) && Object.keys(p.store.getState().folders).some((f) => String(spacesOf(p, f)) === x.name)).sort((x, y) => (x.name < y.name ? -1 : 1));
      const gone = pickAlso(full);
      // (In half of those he has just taken something out of an idea in it, and moves it or not, before any sync.)
      if (gone && still(2)) {
        const f = Object.keys(p.store.getState().folders).filter((x) => String(spacesOf(p, x)) === gone.name).sort((x, y) => (p.store.getState().folders[x].title < p.store.getState().folders[y].title ? -1 : 1))[0];
        const l = Object.values(p.store.getState().blocks).filter((b) => b.folderId === f).sort((x, y) => (x.body < y.body ? -1 : 1))[0];
        const on = Object.values(p.store.getState().spaces).filter((x) => x.id !== gone.id).sort((x, y) => (x.name < y.name ? -1 : 1));
        if (l) act(who, `deletes ${l.body} in ${f}`, () => p.store.deleteBlock(l.id));
        if (still(3)) act(who, `moves ${f} too`, () => p.store.setFolderSpaces(f, [on[still(on.length)].id]));
      }
      if (gone) act(who, `deletes ${gone.name}`, () => p.store.deleteSpace(gone.id));
    }
    // Then he deletes something that was in it, too, which the other phone may hear of all at once.
    const last = emptied.at(-1);
    const was = last?.ideas.filter((f) => phones[last.who].store.getState().folders[f] && !inShared(phones[last.who], f)).sort((x, y) => (phones[last.who].store.getState().folders[x].title < phones[last.who].store.getState().folders[y].title ? -1 : 1));
    if (last && was?.length && also(3)) {
      if (also(4)) await sync(last.who, phones[last.who], true);
      const f = pickAlso(was);
      if (phones[last.who].store.getState().folders[f]) again.add(f), await bury(last.who, phones[last.who], f);
      if (also(4)) await sync(last.who, phones[last.who], true);
    }
  }

  // Everyone's back, with sync on.
  for (const [who, p] of Object.entries(phones)) {
    p.meet = seen(who);
    await syncs(p);
    if (p.store.getState().kv['sync.whole'] !== 'on') await turnOn(who, p);
  }
  await syncs(...Object.values(phones));
  await older?.end();
  for (let i = 0; i < 4; i++) await syncs(...Object.values(phones));
  for (const f of buried.keys()) if (Object.values(phones).some((p) => p.store.getState().folders[f])) wrong.push(`${f}, which he deleted, is back`);
  // One that a single phone moved, with sync on all along, is one idea, where that phone put it last.
  // (Not one that was in two places from the start, or in a Space somebody's out of. What a phone did to his own version
  // before it heard that has an id of its own counts for that. Nor if he put it in one he shares, and his other phone had
  // something of it that hadn't synced: that one keeps its own version, which says something else, and is his alone until he
  // puts it somewhere himself.)
  const movers = (f: string) => [...(where.get(f)?.by ?? []), ...(f.length === 28 ? [...where].flatMap(([g, x]) => (madeOf(g) === f.slice(0, 14) ? [...x.by].filter((y) => y !== 'olive') : [])) : [])];
  if (!turned && !over.size) for (const [f, { in: at, wrote }] of where) {
    const [who, more] = new Set(movers(f));
    if (!who || more || [...wrote].some((x) => x !== who) || inTwo.has(f)) continue;
    checked++;
    for (const p of Object.values(phones).filter((q) => q.me === phones[who as keyof typeof phones].me)) {
      const twins = f.length === 28 ? [] : Object.keys(p.store.getState().folders).filter((g) => pair(f, g));
      const keeps = put.has(f) && hadMore.has(f) && twins.every((g) => (!inShared(p, g) || [...(where.get(g)?.by ?? [])].some((y) => y !== 'olive')) && JSON.stringify(shows(p, g)) !== JSON.stringify(shows(p, f)));
      if (twins.length && !keeps) wrong.push(`${f}, which only ${who} moved, is more than one idea: ${twins}`);
      const now = p.store.getState().folders[f] ? spacesOf(p, f) : null;
      if (at && String(now) !== String(at)) wrong.push(`${f} is in ${now}, and ${who} put it in ${at}`);
    }
  }
  // What a phone took out of an idea that no other phone moved, or wrote in where others are, isn't back there, nor on Olive's phone.
  // (Not one that was deleted as well: it can be back as another phone had it. Nor a line that he changed on his other phone,
  // which hadn't heard. Known issues, and as on b0599eb.)
  if (!turned && !over.size) for (const [x, { who, row }] of tookOut) {
    const [f, w] = x.split(' ');
    const others = did.some((d) => d.f === f && d.who !== who && d.moved);
    if (others || [...movers(f), ...(where.get(f)?.wrote ?? [])].some((y) => y !== who) || inTwo.has(f) || again.has(f) || [...changed].some((y) => y !== `${who} ${row}` && y.endsWith(` ${row}`))) continue;
    for (const k of new Set([who, 'olive'])) if ([...words(phones[k as keyof typeof phones]).values()].some((y) => y.w === w && y.idea === f)) wrong.push(`${w}, which ${who} took out of ${f}, is on ${k}'s phone`);
  }
  // Nor are two of his that came from one the same. (Unless he deleted the Space the first was in on a phone that hadn't
  // heard of it: that one makes its own, in no Space, and so does the other. Or turned sync off just as that phone made two
  // of it, and on again: the others send theirs too. Known issues, and nothing is lost by either.)
  if (!turned) for (const p of [phones.a, phones.b]) {
    const made = Object.keys(p.store.getState().folders).filter((f) => f.length === 28);
    const all = (f: string) => JSON.stringify([shows(p, f), spacesOf(p, f)]);
    for (const f of made) for (const g of made) if (f < g && pair(f, g) && !lone(f) && !lone(g) && all(f) === all(g)) wrong.push(`${f} and ${g} are the same: ${all(f)}`);
  }
  const now = Object.values(phones).map(says);
  for (const [who, p] of Object.entries(phones)) say(`${who} ends with ${Object.values(p.store.getState().folders).map((f) => `${f.id} ${JSON.stringify(shows(p, f.id))} in ${spacesOf(p, f.id)}`).join('; ')}`);
  const ever = new Set([...typed.values()].flatMap((x) => [...x]));
  const lost = Array.from({ length: n }, (_, i) => `w${i + 1}`).filter((w) => (ever.has(w) || said.has(w)) && !taken.has(w) && !unsaid.has(w) && !now.some((x) => x.has(w))
    && !(went.has(w) && Object.values(phones).some((p) => Object.keys(p.store.getState().folders).some((g) => g === went.get(w) || pair(g, went.get(w)!)))));
  assert.deepEqual(lost, [], 'words that nobody took away');
  assert.deepEqual(wrong, []);
  // (Which Spaces an idea is in isn't compared for some, or for his own version of one: see `again`.
  // A line one phone wrote while another was moving the idea can stay on the phones that heard of it first, and there
  // only: the move didn't know of it. And when a Space is deleted, or a phone's sync is off, nothing says what was deleted
  // there: a phone that hadn't heard keeps that line. Nor that a line which one phone wrote while another was moving the
  // idea away is in it again, once it's back: the first can lack that line till it changes. As ever, too.)
  // (And a phone can end with a Space it's out of twice, one of them only there. What's put in that one is there, too.)
  const doubled = (f: string) => Object.values(phones).some((p) => {
    const all = Object.values(p.store.getState().spaces).map((x) => x.name);
    return spacesOf(p, f).some((x) => all.indexOf(x) !== all.lastIndexOf(x));
  });
  await agree(Object.values(phones), 'at the end', { but: two, unheard, places: (f) => !again.has(f) && !doubled(f) && !(f.length === 28 && [...parted].some((x) => again.has(x))), extra: (f, x) => {
    const w = x.startsWith('w') ? x : `w${x}`; // (a time, by its minute)
    const out = removed.has(`${f} ${w}`) || [...removed].some((r) => r.endsWith(` ${w}`) && pair(f, r.split(' ')[0])); // (in this one, or the one it was made of)
    return out && !parted.has(f) ? spaceless.has(f) || quietly.has(w) || strays.has(`${f} ${w}`) : crossed.has(w);
  }, lacks: (p, f, x) => {
    const w = x.startsWith('w') ? x : `w${x}`;
    return missed.has(`${Object.entries(phones).find(([, y]) => y === p)![0]} ${f} ${w}`) || (turned > 0 && crossed.has(w));
  } });
}

test(`${ONE ? `seed ${ONE}` : `${RUNS} random runs, from seed ${FROM}`}: nothing private is shared, nothing is lost, and every phone ends the same`, async () => {
  const failed: string[] = [];
  await each(ONE ? [Number(ONE)] : Array.from({ length: RUNS }, (_, i) => FROM + i), async (seed) => {
    const log: string[] = [];
    try {
      await run(seed, (s) => log.push(s));
    } catch (e) {
      failed.push(`seed ${seed}: ${(e as Error).message}`);
      // (What two phones do at once isn't the same every time: these are the steps that failed.)
      if (!ONE) console.log([`seed ${seed}, step by step:`, ...log, ''].join('\n'));
    }
    if (ONE) console.log(log.join('\n'));
  });
  console.log(`${checked} ideas that a single phone moved`);
  assert.deepEqual(failed, []);
});
