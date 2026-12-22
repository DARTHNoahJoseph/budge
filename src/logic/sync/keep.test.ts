import test from 'node:test';
import assert from 'node:assert/strict';
import { apart, setAside } from './keep';
import { waitingFrom, type Pulled, type SyncState } from './incoming';
import { UNSORTED, type Push } from './outgoing';
import type { Row, Table } from '../../data/rows';
import type { Pending } from '../../data/store';

const ME = 'u-me';
const STATE: SyncState = {
  cursor: '5',
  spaces: {
    mine: { server: 'srvM', owner: true, personal: true }, attic: { server: 'srvA', owner: true, personal: true },
    [UNSORTED]: { server: 'srvU', owner: true, personal: true }, yard: { server: 'srvY', owner: false }, club: { server: 'srvC', owner: true },
  },
};
const meta = { created_by: 'u-sam', updated_at: 't1', updated_by: 'u-sam', deleted_at: null };
const time = { recur: 'weekly', days: '1', date: null, start_minute: 600, duration_minutes: 60, travel_minutes: null, travel_source: null };
/** A copy of X in a Space: a title, two lines, a time for the second line, and a check-in made from it. */
function copy(space_id: string, words: string, over: { folder?: Row; row?: Row; tag?: string } = {}): Record<'folders' | 'blocks' | 'schedules' | 'occurrences', Row[]> {
  const s = { space_id, ...meta, ...over.row };
  const t = over.tag ?? '';
  return {
    folders: [{ ...s, id: 'x', title: words, color: null, symbol: null, gravity: null, created_at: 1, touched_at: 2, completed_at: null, kind: 'task', notes_custom: 0, live_since: 't1', ...over.folder }],
    blocks: ['a', 'b'].map((id, i) => ({ ...s, id: id + t, folder_id: 'x', kind: 'text', body: `${words}: ${id}`, checked: 0, position: i, created_at: 1, edited_at: 1, pinned: 0 })),
    schedules: [{ ...s, id: `w${t}`, folder_id: 'x', ...time, assigned_to: null, block_id: `b${t}` }],
    occurrences: [{ ...s, id: `w${t}@2026-12-14`, folder_id: 'x', schedule_id: `w${t}`, date: '2026-12-14', start_minute: 600, duration_minutes: 60, origin: 'user', status: 'done', completed_at: 3, recovery_choice: null, assigned_to: null }],
  };
}
function pulled(copies: Partial<Pick<Pulled, 'folders' | 'blocks' | 'schedules' | 'occurrences'>>[], over: Partial<Pulled> = {}): Pulled {
  const of = (t: 'folders' | 'blocks' | 'schedules' | 'occurrences') => copies.flatMap((c) => c[t] ?? []);
  return {
    cursor: '10', members: [], folders: of('folders'), blocks: of('blocks'), schedules: of('schedules'), occurrences: of('occurrences'),
    spaces: Object.entries(STATE.spaces).map(([id, s]) => ({ id: s.server, name: id, color: 'teal', symbol: null, owner_id: s.owner ? ME : 'u-sam', personal: s.personal && id !== UNSORTED ? 1 : 0, unsorted: id === UNSORTED ? 1 : 0 })),
    ...over,
  };
}
const split = (p: Pulled, over: Partial<Parameters<typeof apart>[0]> = {}) => apart({ pulled: p, state: STATE, whole: true, me: ME, ...over });
/** The rows a parting would make, by table. */
const rowsOf = (make: ReturnType<typeof apart>[number]['make'], table: string) => make.flatMap((o) => (o.op === 'upsert' && o.table === table ? o.rows : []));

test('a copy in a Space of their own and a shared one become two ideas: theirs under new ids, that hold together', () => {
  const [{ make, then }, ...more] = split(pulled([copy('srvM', 'His'), copy('srvY', 'Hers')]));
  assert.deepEqual(more, []);
  const [f] = rowsOf(make, 'folders');
  const [a, b] = rowsOf(make, 'blocks');
  const [w] = rowsOf(make, 'schedules');
  const [o] = rowsOf(make, 'occurrences');
  assert.deepEqual([f.title, a.body, b.body, w.start_minute, o.status], ['His', 'His: a', 'His: b', 600, 'done']);
  assert.deepEqual([a, b, w, o].map((r) => r.folder_id), [f.id, f.id, f.id, f.id]);
  assert.deepEqual([w.block_id, o.schedule_id, o.id], [b.id, w.id, `${w.id}@2026-12-14`]);
  for (const r of [f, a, b, w, o]) {
    assert.equal(r.space_id, 'srvM');
    assert.match(String(r.id), /^[a-z0-9]{8,40}(@2026-12-14)?$/);
  }
  assert.equal(new Set(['x', 'a', 'b', 'w', f.id, a.id, b.id, w.id]).size, 8);
  assert.deepEqual(make.at(-1), { op: 'place', rows: [{ space_id: 'srvM', folder_id: f.id }] });
  // It's theirs alone: what was for someone else is for anyone.
  const whose = (who: string) => {
    const c = copy('srvM', 'His');
    c.schedules[0].assigned_to = who;
    return rowsOf(split(pulled([c, copy('srvY', 'Hers')]))[0].make, 'schedules')[0].assigned_to;
  };
  assert.deepEqual([whose(ME), whose('u-sam')], [ME, null]);
  // Hers isn't touched, and his old one goes whole.
  assert.ok(then.every((op) => op.op === 'unplace' ? op.space_ids.join() === 'srvM' : op.op === 'tombstone' && op.space_id === 'srvM'));
  assert.deepEqual(then.flatMap((op) => (op.op === 'tombstone' ? op.ids : [])).sort(), ['a', 'b', 'w', 'w@2026-12-14', 'x']);
});

test('…the same new ids on any phone, whatever order the rows come in; others for another Space, or another sharing', () => {
  const ids = (p: Pulled) => split(p).flatMap(({ make }) => ['folders', 'schedules', 'blocks', 'occurrences'].flatMap((t) => rowsOf(make, t).map((r) => r.id))).sort().join();
  const p = pulled([copy('srvM', 'His'), copy('srvY', 'Hers')]);
  const back = <T,>(rows: T[]) => [...rows].reverse();
  assert.equal(ids(p), ids({ ...p, folders: back(p.folders), blocks: back(p.blocks), schedules: back(p.schedules) }));
  assert.notEqual(ids(p), ids(pulled([copy('srvA', 'His'), copy('srvY', 'Hers')])));
  assert.notEqual(ids(p), ids(pulled([copy('srvM', 'His'), copy('srvY', 'Hers', { folder: { live_since: 't5' } })])));
});

test('…and when the two say the same, there’s no second idea: his goes, and it stays in his Space', () => {
  // The same but for ids, when and by whom, a time that's his, and where its lines are in the order.
  const his = copy('srvM', 'Ours', { tag: '2', folder: { created_at: 9, touched_at: 9 }, row: { updated_by: ME } });
  his.blocks.forEach((b) => ((b.position as number) += 5));
  const [{ make, then }] = split(pulled([his, copy('srvY', 'Ours')]));
  assert.deepEqual(make, []);
  assert.deepEqual(then.filter((op) => op.op !== 'tombstone'), [{ op: 'place', rows: [{ space_id: 'srvM', folder_id: 'x' }] }]);
  const differ: Record<string, (c: ReturnType<typeof copy>) => unknown> = {
    'the title': (c) => (c.folders[0].title = 'Other'),
    'how urgent it is': (c) => (c.folders[0].gravity = 3),
    'whether it’s done': (c) => (c.folders[0].completed_at = 5),
    'a line’s words': (c) => (c.blocks[0].body = 'other'),
    'its symbol': (c) => (c.folders[0].symbol = 'star'),
    'a line ticked': (c) => (c.blocks[0].checked = 1),
    'a line’s kind': (c) => (c.blocks[0].kind = 'task'),
    'a line pinned': (c) => (c.blocks[0].pinned = 1),
    'the lines’ order': (c) => (c.blocks[0].position = 9),
    'a line less': (c) => c.blocks.shift(),
    'a line more': (c) => c.blocks.push({ ...c.blocks[0], id: 'c', position: 9 }),
    'a time': (c) => (c.schedules[0].start_minute = 700),
    'a time more': (c) => c.schedules.push({ ...c.schedules[0], id: 'v' }),
    'which line a time is for': (c) => (c.schedules[0].block_id = 'a2'),
    'who a time is for': (c) => (c.schedules[0].assigned_to = ME),
    'a check-in': (c) => (c.occurrences[0].status = 'missed'),
    'a check-in less': (c) => c.occurrences.pop(),
    'which time a check-in is for': (c) => (c.occurrences[0].schedule_id = null),
  };
  for (const [what, change] of Object.entries(differ)) {
    const c = copy('srvM', 'Ours', { tag: '2' });
    change(c);
    assert.equal(rowsOf(split(pulled([c, copy('srvY', 'Ours')]))[0].make, 'folders').length, 1, what);
  }
});

test('…only what a new idea lacks is sent again; and one that’s been changed, or deleted, since is left as it is', () => {
  const p = pulled([copy('srvM', 'His'), copy('srvY', 'Hers')]);
  const { make } = split(p)[0];
  const at = (rows: Row[], over: Row = {}) => rows.map((r) => ({ ...meta, live_since: 't2', ...r, ...over }) as Row);
  const made = (over: Row = {}) => ({ folders: at(rowsOf(make, 'folders'), over), blocks: at(rowsOf(make, 'blocks').slice(0, 1), over), schedules: at(rowsOf(make, 'schedules'), over), occurrences: at(rowsOf(make, 'occurrences'), over) });
  // Half there already, and its title changed since: only the line it lacks.
  const again = split(pulled([copy('srvM', 'His'), copy('srvY', 'Hers'), made({ title: 'changed since' })]))[0];
  assert.deepEqual(again.make.map((o) => (o.op === 'upsert' ? [o.table, o.rows.map((r) => r.body)] : o.op)), [['blocks', ['His: b']]]);
  // Deleted since, or the old copy changed after it was made: another new idea, with everything.
  for (const [what, q] of [
    ['deleted', pulled([copy('srvM', 'His'), copy('srvY', 'Hers'), made({ deleted_at: 't3' })])],
    ['the old one changed', pulled([copy('srvM', 'His', { row: { updated_at: 't3' } }), copy('srvY', 'Hers'), made()])],
  ] as const) {
    const [f] = rowsOf(split(q)[0].make, 'folders');
    assert.ok(f && f.id !== rowsOf(make, 'folders')[0].id, what);
  }
});

test('…two of their own beside a shared one: one idea each, or one in both if they say the same', () => {
  const two = split(pulled([copy('srvM', 'One'), copy('srvA', 'Two'), copy('srvY', 'Hers')]))[0];
  assert.deepEqual(rowsOf(two.make, 'folders').map((f) => [f.title, f.space_id]).sort(), [['One', 'srvM'], ['Two', 'srvA']]);
  const one = split(pulled([copy('srvM', 'One'), copy('srvA', 'One'), copy('srvY', 'Hers')]))[0];
  const [f, ...no] = rowsOf(one.make, 'folders');
  assert.deepEqual(no, []);
  assert.deepEqual(one.make.at(-1), { op: 'place', rows: [{ space_id: 'srvA', folder_id: f.id }, { space_id: 'srvM', folder_id: f.id }] });
  // One of theirs is the same as the shared one; or as one of two shared ones; or as neither.
  const said = (...c: [string, string][]) => {
    const { make, then } = split(pulled(c.map(([space, words]) => copy(space, words))))[0];
    return [rowsOf(make, 'folders').map((r) => [r.title, r.space_id]), then.flatMap((op) => (op.op === 'tombstone' && op.table === 'folders' ? [op.space_id] : []))];
  };
  assert.deepEqual(said(['srvM', 'One'], ['srvA', 'Hers'], ['srvY', 'Hers']), [[['One', 'srvM']], ['srvA', 'srvM']]);
  assert.deepEqual(said(['srvM', 'Club’s'], ['srvC', 'Club’s'], ['srvY', 'Hers']), [[], ['srvM']]);
  assert.deepEqual(said(['srvM', 'One'], ['srvC', 'Club’s'], ['srvY', 'Hers']), [[['One', 'srvM']], ['srvM']]);
  // Another Space of theirs it was put in has their own version from now on.
  const placements = [{ owner_id: ME, space_id: 'srvA', folder_id: 'x', deleted_at: null }];
  const put = split(pulled([copy('srvU', 'His'), copy('srvY', 'Hers')], { placements }))[0];
  assert.deepEqual([put.make.at(-1), put.then[0]], [
    { op: 'place', rows: [{ space_id: 'srvA', folder_id: rowsOf(put.make, 'folders')[0].id }] },
    { op: 'unplace', space_ids: ['srvU', 'srvA'], folder_ids: ['x'] },
  ]);
  // It goes on living where their version did, whichever id is first.
  assert.equal(rowsOf(split(pulled([copy('srvM', 'His'), copy('srvY', 'Hers')], { placements }))[0].make, 'folders')[0].space_id, 'srvM');
});

test('…and nothing else is made two: two of their own, two shared, one that’s being moved here, or with whole-Budge sync off', () => {
  assert.deepEqual(split(pulled([copy('srvM', 'One'), copy('srvA', 'Two')])), []);
  assert.deepEqual(split(pulled([copy('srvY', 'One'), copy('srvC', 'Two')])), []);
  const both = pulled([copy('srvM', 'His'), copy('srvY', 'Hers')]);
  assert.deepEqual(split(both, { queue: [{ kind: 'tombstone', table: 'folders', id: 'x', spaceId: 'mine', row: null }] }), []);
  assert.deepEqual(split(both, { whole: false }), []);
  // A Space that's about to go does: his own, or one he stops sharing.
  const all = { going: new Set(['srvM', 'srvA', 'srvU']) };
  assert.equal(split(pulled([copy('srvM', 'One'), copy('srvA', 'Two')]), { going: new Set(['srvM']) }).length, 1);
  assert.deepEqual([['One', 'Two'], ['One', 'One']].map(([a, b]) => split(pulled([copy('srvM', a), copy('srvA', b)]), all).flatMap((x) => rowsOf(x.make, 'folders').map((r) => r.title))), [['One'], []]);
  assert.equal(split(pulled([copy('srvY', 'One'), copy('srvC', 'Two')]), { whole: false, going: new Set(['srvC']) }).length, 1);
  // The only copy stays as it is, unless this phone is putting its own in a shared Space that isn't going.
  const only = (kind: 'whole' | 'patch', spaceId: string) =>
    split(pulled([copy('srvM', 'One')]), { going: new Set(['srvM', 'srvC']), queue: [{ kind, table: 'folders', id: 'x', spaceId, row: {} }] }).flatMap((x) => rowsOf(x.make, 'folders').map((r) => r.title));
  assert.deepEqual([only('whole', 'yard'), only('patch', 'yard'), only('whole', 'club'), only('whole', 'attic')], [['One'], [], [], []]);
  // One that's gone here too isn't where the new idea is.
  const lost = split(both, { going: new Set(['srvM']), lost: new Set(['srvM']) })[0];
  assert.deepEqual([rowsOf(lost.make, 'folders')[0].space_id, lost.make.some((o) => o.op === 'place')], ['srvU', false]);
});

// ── On a phone ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** A phone that shows a copy of X, in these Spaces of its own, with these writes still to go. */
function aside(p: Pulled, on: { shows?: ReturnType<typeof copy>; at?: string; in?: string[]; queue?: Push[]; whole?: boolean; draft?: boolean; deleted?: boolean; homes?: [string, string][] }) {
  const rows = on.deleted ? { folders: [], blocks: [], schedules: [], occurrences: [] } : on.shows ?? copy('', 'Here');
  const links = on.in ?? (on.at && on.at !== UNSORTED ? [on.at] : []);
  const view = {
    get: (t: Table, id: string) => (rows as Partial<Record<Table, Row[]>>)[t]?.find((r) => r.id === id) ?? null,
    spacesOf: (f: string) => (f === 'x' ? links : []),
    foldersIn: (s: string) => (links.includes(s) ? ['x'] : []),
    childrenOf: (f: string) => (['blocks', 'schedules', 'occurrences'] as const).flatMap((t) => rows[t].filter((r) => r.folder_id === f).map((row) => ({ table: t, row: row as Row }))),
  };
  let n = 0;
  return setAside({
    pull: p, full: false, queue: (on.queue ?? []).map((x, i) => ({ ...x, seq: i + 1 }) as Pending), view, state: STATE, whole: on.whole ?? true,
    homes: new Map([...(on.at ? [['x', on.at] as const] : []), ...(on.homes ?? [])]), me: ME, drafted: () => !!on.draft, newId: () => `new${++n}`,
  });
}
const line = (spaceId: string, id = 'a'): Push => ({ kind: 'patch', table: 'blocks', id, spaceId, row: { body: 'unsent' } });
const went = (space: string, at = 't2', over: Row = {}) => ({ folders: [{ ...copy(space, 'Gone').folders[0], deleted_at: at, ...over }] });

test('unsent work follows an idea that moved, to that copy and no other', () => {
  const r = aside(pulled([went('srvM'), copy('srvA', 'Moved', { folder: { live_since: 't2' } }), copy('srvY', 'Hers')]), { at: 'mine', queue: [line('mine')] });
  assert.deepEqual([r.follow, r.drop, r.made, [...r.swapped]], [[{ push: { ...line('mine'), seq: 1 }, to: 'srvA' }], [1], [], []]);
  assert.deepEqual([r.shown.get('x'), r.twice, r.changes], [{ at: 'srvA', how: 'moved' }, true, []]);
  // A line written and deleted here, neither of which has gone yet: both go along, or it would be there for good.
  const written: Push[] = [{ kind: 'whole', table: 'blocks', id: 'n', spaceId: 'mine', row: { id: 'n', folder_id: 'x', body: 'no' } }, { kind: 'tombstone', table: 'blocks', id: 'n', spaceId: 'mine', row: null }];
  const n = aside(pulled([went('srvM'), copy('srvA', 'Moved', { folder: { live_since: 't2' } })]), { at: 'mine', queue: written });
  assert.deepEqual(n.follow.map(({ push, to }) => [push.kind, to]), [['whole', 'srvA'], ['tombstone', 'srvA']]);
  // Another Space it was put in here is another matter: that's still to go, as it is.
  const put: Push = { kind: 'whole', table: 'placements', id: 'x', spaceId: 'attic', row: { folder_id: 'x' } };
  assert.deepEqual(aside(pulled([went('srvM'), copy('srvU', 'Moved', { folder: { live_since: 't2' } })]), { at: 'mine', queue: [line('mine'), put] }).drop, [1]);
  // And one deleted here is deleted there, and isn't put there either.
  const gone: Push[] = [{ kind: 'tombstone', table: 'folders', id: 'x', spaceId: 'mine', row: null }, { kind: 'tombstone', table: 'placements', id: 'x', spaceId: 'mine', row: null }];
  const d = aside(pulled([went('srvM'), copy('srvA', 'Moved', { folder: { live_since: 't2' } })]), { at: 'mine', queue: gone, deleted: true });
  assert.deepEqual(d.follow.map(({ push, to }) => [push.table, to]), [['folders', 'srvA'], ['placements', 'srvA']]);
  assert.deepEqual(aside(pulled([went('srvM'), copy('srvU', 'Moved', { folder: { live_since: 't2' } })]), { at: 'mine', queue: gone, deleted: true }).follow.map(({ push }) => push.table), ['folders']);
  // Once that's been sent, a copy someone else has is an idea this phone doesn't have yet.
  assert.deepEqual(aside(pulled([copy('srvY', 'Hers')]), { at: 'mine', deleted: true }).shown.get('x'), { at: 'srvY', how: 'same' });
});

test('…and if it didn’t, what’s here becomes an idea of its own, in the same Spaces: nothing of it goes to the copy that stays', () => {
  for (const [stays, gone, home, kept] of [['srvY', 'srvM', 'mine', ['mine', 'home']], ['srvC', 'srvY', 'yard', ['home']], ['srvM', 'srvY', 'yard', ['home']]] as const) {
    const p = pulled([went(gone), copy(stays, 'Other')]);
    const placed: Push = { kind: 'whole', table: 'placements', id: 'x', spaceId: home, row: { folder_id: 'x' } };
    const r = aside(p, { at: home, in: [home, 'home'], queue: [line(home), placed] });
    const why = `${gone} goes, ${stays} stays`;
    const [n] = r.made;
    assert.deepEqual([r.made.length, r.follow, r.drop, r.queue, [...r.swapped], [...r.became]], [1, [], [1, 2], [], ['x'], [['x', n]]], why);
    assert.deepEqual(r.view.childrenOf('x'), [], `${why}: the pull says what X is now`);
    assert.deepEqual([r.view.get('folders', n)!.title, r.view.childrenOf(n).filter((c) => c.table === 'blocks').map((c) => c.row.body)], ['Here', ['Here: a', 'Here: b']], why);
    assert.deepEqual([...r.view.spacesOf(n)].sort(), ([...kept] as string[]).sort(), why);
    assert.equal(r.homes.has('x'), false, why);
    // With nothing unsent, or the same words, there's nothing to keep; a note half written is.
    assert.deepEqual([aside(p, { at: home, in: [home] }).made, aside(p, { at: home, in: [home], shows: copy('', 'Other', { tag: '9' }), queue: [line(home)] }).made], [[], []], why);
    assert.equal(aside(p, { at: home, in: [home], draft: true }).made.length, stays === 'srvM' ? 0 : 1, `${why}: a note`);
  }
});

test('…and if another phone of theirs has made the two already, it goes to the one that’s theirs', () => {
  const his = copy('srvM', 'Here');
  const made = split(pulled([his, copy('srvY', 'Hers')]))[0].make;
  const at = (t: string) => rowsOf(made, t).map((r) => ({ ...meta, live_since: 't2', ...r }) as Row);
  const there = { folders: at('folders'), blocks: at('blocks'), schedules: at('schedules'), occurrences: at('occurrences') };
  const n = String(there.folders[0].id);
  const [a] = there.blocks;
  const r = aside(pulled([went('srvM'), copy('srvY', 'Hers'), there]), { at: 'mine', queue: [line('mine')] });
  assert.deepEqual([r.made, [...r.became]], [[], [['x', n]]]);
  assert.deepEqual(r.follow.map(({ push, to }) => [push.kind, push.id, push.row, to]), [['patch', a.id, { body: 'unsent' }, 'srvM']]);
  assert.deepEqual([...waitingFrom(r.queue)], [[`blocks\u0001${a.id}`, new Set(['body'])]]);
  // It's on this phone already, and was changed elsewhere since: only what's unsent here is put in it.
  const here = copy('', 'Here');
  here.folders.push({ ...there.folders[0], title: 'Changed since' });
  here.blocks.push({ ...a, checked: 1 });
  const had = aside(pulled([went('srvM'), copy('srvY', 'Hers')]), { shows: here, at: 'mine', homes: [[n, 'mine']], queue: [line('mine')] });
  assert.deepEqual([had.made, had.view.get('folders', n)!.title], [[], 'Changed since']);
  assert.deepEqual((({ body, checked }) => [body, checked])(had.view.get('blocks', String(a.id))!), ['Here: a', 1]);
  // It's put in another Space here, and that isn't sent: that's about their version. If the one that stays is theirs, too,
  // both are there.
  const put: Push = { kind: 'whole', table: 'placements', id: 'x', spaceId: 'attic', row: {} };
  const goes = (stays: string) => {
    const x = aside(pulled([went('srvM'), copy(stays, 'Hers'), there]), { at: 'mine', in: ['mine', 'attic'], queue: [put] });
    return [x.queue.map((p) => [p.table, p.id, p.spaceId]), ...[n, 'x'].map((f) => x.view.spacesOf(f).includes('attic'))];
  };
  assert.deepEqual(goes('srvY'), [[['placements', n, 'attic']], true, false]);
  assert.deepEqual(goes('srvU'), [[['placements', 'x', 'attic'], ['placements', n, 'attic']], true, true]);
  // Deleted since: what's here is another idea of its own.
  const again = aside(pulled([went('srvM'), copy('srvY', 'Hers'), { folders: at('folders').map((f) => ({ ...f, deleted_at: 't3' })) }]), { shows: here, at: 'mine', homes: [[n, 'mine']], queue: [line('mine')] });
  assert.deepEqual([again.made.length, again.made[0] === n, again.follow], [1, false, []]);
});
test('…and two phones with a version each that’s only there: one idea if they say the same, two if they don’t', () => {
  const hers = () => pulled([copy('srvY', 'Hers')]);
  /** The other phone's version, once it has sent it. */
  const sent = (words: string, more: Partial<Row> = {}) => {
    const first = aside(hers(), { in: ['home'], shows: copy('', words) });
    const rows = (t: Table) => first.changes.filter((c) => c.table === t && c.row?.[t === 'folders' ? 'id' : 'folder_id'] === first.made[0]).map((c) => ({ ...c.row, ...meta, space_id: 'srvU', live_since: 't2', ...more }) as Row);
    return { n: first.made[0], there: { folders: rows('folders'), blocks: rows('blocks'), schedules: rows('schedules'), occurrences: rows('occurrences') } };
  };
  const { n, there } = sent('Here');
  const with_ = (x: typeof there, shows?: ReturnType<typeof copy>) => aside(pulled([copy('srvY', 'Hers'), x]), { in: ['home'], shows });
  const same = with_(there);
  assert.deepEqual([same.made, [...same.became], same.view.spacesOf(n)], [[], [['x', n]], ['home']]);
  const differs = with_(sent('There').there);
  assert.deepEqual([differs.made, differs.view.get('folders', n)!.title], [[n], 'Here']);
  // Its id is taken: deleted since, or an idea that's here.
  const here = copy('', 'Here');
  here.folders.push({ ...there.folders[0], title: 'Changed since' });
  for (const r of [with_(sent('Here', { deleted_at: 't3' }).there), aside(hers(), { in: ['home'], shows: here })]) {
    assert.deepEqual([r.made.length, r.made[0] === n, r.view.get('folders', r.made[0])!.title], [1, false, 'Here']);
  }
});

test('…an idea only on this phone, when a shared one with its id arrives: two if they differ, one if they don’t', () => {
  for (const whole of [true, false]) {
    const differs = aside(pulled([copy('srvY', 'Hers')]), { in: ['home'], whole });
    assert.deepEqual([differs.made.length, differs.view.spacesOf(differs.made[0]), differs.view.spacesOf('x'), [...differs.swapped]], [1, ['home'], [], ['x']], String(whole));
    const same = aside(pulled([copy('srvY', 'Here')]), { in: ['home'], whole });
    assert.deepEqual([same.made, same.view.spacesOf('x'), same.changes, [...same.swapped]], [[], ['home'], [], []], String(whole));
  }
  // With sync off, what was still to go to a Space of their own isn't sent now, nor does it follow the idea anywhere.
  const off = aside(pulled([copy('srvY', 'Here')]), { at: 'mine', whole: false, queue: [line('mine'), { kind: 'patch', table: 'blocks', id: 'z', spaceId: 'yard', row: { folder_id: 'z' } }] });
  assert.deepEqual([off.drop, off.follow, off.made, off.queue.map((q) => q.spaceId)], [[1], [], [], ['yard']]);
  // One in none of theirs that's already in a Space that syncs is that one.
  assert.deepEqual(aside(pulled([copy('srvY', 'Hers')]), { in: ['yard'] }).made, []);
});

test('…a move of this phone’s own that’s still to go stands, whatever became of the copy it left', () => {
  const queue: Push[] = [{ kind: 'tombstone', table: 'folders', id: 'x', spaceId: 'yard', row: null }, { kind: 'whole', table: 'folders', id: 'x', spaceId: 'mine', row: { id: 'x' } }];
  const r = aside(pulled([went('srvY'), copy('srvC', 'Another')]), { at: 'mine', queue });
  assert.deepEqual([r.shown.get('x'), r.twice, r.drop, r.made], [{ at: 'srvM', how: 'same' }, true, [], []]);
  // Another phone moved it there as well, with a line that was deleted here before the move: it's deleted there too.
  const gone: Push = { kind: 'tombstone', table: 'blocks', id: 'z', spaceId: 'yard', row: null };
  const there = copy('srvM', 'Here');
  there.blocks.push({ ...there.blocks[0], id: 'z' });
  const both = aside(pulled([went('srvY'), there]), { at: 'mine', queue: [gone, ...queue] });
  assert.deepEqual([both.follow.map(({ push, to }) => [push.kind, push.id, to]), both.drop], [[['tombstone', 'z', 'srvM']], []]);
  assert.deepEqual(aside(pulled([went('srvY'), copy('srvM', 'Here')]), { at: 'mine', queue: [gone, ...queue] }).follow, []);
});
