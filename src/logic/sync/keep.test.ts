import test from 'node:test';
import assert from 'node:assert/strict';
import { apart, halfway, madeOf, setAside } from './keep';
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

test('…and one of theirs that says the same is it, though hers has moved, or the old copy was sent again, since', () => {
  const whole = (over: Row = {}) => madeThere('srvM', 't1', over);
  const old = (words = 'Here', over: Row = {}) => copy('srvM', words, { row: { updated_at: 't3', ...over } });
  for (const [why, hers] of [['sent again', copy('srvY', 'Hers')], ['hers has moved', copy('srvC', 'Hers', { folder: { live_since: 't4' } })]] as const) {
    const makes = (...c: ReturnType<typeof copy>[]) => split(pulled([...c, hers]))[0];
    const { make, then } = makes(old(), whole());
    assert.deepEqual([make, then.filter((o) => o.op === 'tombstone').flatMap((o) => (o.op === 'tombstone' ? o.ids : [])).sort()], [[], ['a', 'b', 'w', 'w@2026-12-14', 'x']], why);
    assert.deepEqual(makes(old(), whole({ space_id: 'srvA' })).make, [], `${why}: he has moved it`);
    // Not one that says anything else, is deleted, is in a Space he shares, or was made of another idea: his words would be gone.
    const other = whole();
    other.folders[0].id = `${'0'.repeat(14)}${String(other.folders[0].id).slice(14)}`;
    for (const t of ['blocks', 'schedules', 'occurrences'] as const) for (const r of other[t]) r.folder_id = other.folders[0].id;
    for (const [what, c] of [['his own changed', [old('Changed'), whole()]], ['deleted', [old(), whole({ deleted_at: 't3' })]], ['shared', [old(), whole({ space_id: 'srvC' })]], ['another idea’s', [old(), other]]] as const) {
      assert.equal(rowsOf(makes(...c).make, 'folders').length, 1, `${why}: ${what}`);
    }
  }
});

test('…and the old copy still goes if hers isn’t there any more; not one that says something else, or beside one that isn’t theirs alone', () => {
  const goes = (...c: Parameters<typeof pulled>[0]) => split(pulled(c)).map(({ make, then }) => [make.length, then.filter((o) => o.op === 'tombstone' && o.table === 'folders').map((o) => (o.op === 'tombstone' ? [o.space_id, ...o.ids] : []))]);
  assert.deepEqual(goes(copy('srvM', 'Here'), madeThere()), [[0, [['srvM', 'x']]]]);
  // Hers, in another Space of his by now, stays there.
  assert.deepEqual(goes(copy('srvM', 'Here'), copy('srvA', 'Hers'), madeThere()), [[0, [['srvM', 'x']]]]);
  assert.deepEqual(goes(copy('srvM', 'Changed'), madeThere()), []);
  assert.deepEqual(goes(copy('srvM', 'Here'), madeThere('srvM', 't1', { deleted_at: 't3' })), []);
  assert.deepEqual(goes(copy('srvM', 'Here'), madeThere('srvM', 't1', { space_id: 'srvY' })), []);
  assert.deepEqual(goes(copy('srvM', 'Here'), ofAnother(madeThere())), []);
  // Nor one that they share, which happens to say the same, when they stop that.
  assert.deepEqual(split(pulled([copy('srvC', 'Here'), madeThere()]), { going: new Set(['srvC']) }), []);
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

test('…nor beside a shared one that this phone is about to make say the same; and one of their own that’s all in the other one needs no idea of its own', () => {
  const view = (c: ReturnType<typeof copy>) => ({ get: (t: Table, id: string) => (t === 'folders' && id === 'x' ? c.folders[0] : null), childrenOf: () => (['blocks', 'schedules', 'occurrences'] as const).flatMap((table) => c[table].map((row) => ({ table, row }))) }) as unknown as NonNullable<Parameters<typeof apart>[0]['view']>;
  const queue: Push[] = [{ kind: 'whole', table: 'folders', id: 'x', spaceId: 'yard', row: copy('', 'His').folders[0] }];
  const makes = (over: Partial<Parameters<typeof apart>[0]>) => split(pulled([copy('srvM', 'His'), copy('srvY', 'Hers')]), over).flatMap((x) => rowsOf(x.make, 'folders')).length;
  assert.equal(makes({ queue, view: view(copy('', 'His')) }), 0);
  assert.equal(makes({ queue, view: view(copy('', 'Another')) }), 1);
  assert.equal(makes({ view: view(copy('', 'His')) }), 1); // it isn't sending that
  // Two of their own, one in a Space that's about to go. What that one has, the other has too, or lacks.
  const two = (mine: ReturnType<typeof copy>, attic: ReturnType<typeof copy>) => split(pulled([mine, attic]), { going: new Set(['srvM']) }).flatMap((x) => rowsOf(x.make, 'folders')).length;
  const less = (c: ReturnType<typeof copy>) => ({ ...c, blocks: c.blocks.slice(1) });
  assert.equal(two(less(copy('srvM', 'Here')), copy('srvA', 'Here')), 0);
  assert.equal(two(copy('srvM', 'Here'), less(copy('srvA', 'Here'))), 1);
  assert.equal(two(copy('srvM', 'Here', { folder: { title: 'Another' } }), copy('srvA', 'Here')), 1);
  // Beside a shared one it's his own version all the same: a line less, say.
  assert.equal(split(pulled([less(copy('srvM', 'Here')), copy('srvY', 'Here')])).flatMap((x) => rowsOf(x.make, 'folders')).length, 1);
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

test('…nor is an idea of its own, in a Space that’s being deleted here, any reason to let the old copy go: it goes with that Space', () => {
  const attic = new Set(['srvA']);
  const twice = (over: Partial<Parameters<typeof apart>[0]> = {}, more = [copy('srvC', 'Hers')]) => split(pulled([copy('srvU', 'Here'), madeThere('srvA'), ...more]), over).map(({ make, then }) => [
    rowsOf(make, 'folders').map((r) => [r.title, r.space_id]), then.some((o) => o.op === 'tombstone' && o.table === 'folders' && o.ids.includes('x'))]);
  // What was in Attic is in no Space by now, and hers is in Club: it's made once more, there.
  assert.deepEqual(twice({ going: attic, lost: attic }), [[[['Here', 'srvU']], true]]);
  // The only one that stays isn't deleted.
  assert.deepEqual(twice({ going: attic, lost: attic }, []), []);
  // It counts if that Space stays, or goes from the server only (sync is turned off, and the phone has all of it).
  assert.deepEqual([twice(), twice({ going: attic })], [[[[], true]], [[[], true]]]);
});

// ── On a phone ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** A phone that shows a copy of X, in these Spaces of its own, with these writes still to go. */
function aside(p: Pulled, on: { shows?: ReturnType<typeof copy>; at?: string; in?: string[]; queue?: Push[]; whole?: boolean; draft?: boolean; deleted?: boolean; homes?: [string, string][]; full?: boolean; had?: string[]; state?: Partial<SyncState>; sent?: Pulled }) {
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
    pull: p, sent: on.sent, full: !!on.full, queue: (on.queue ?? []).map((x, i) => ({ ...x, seq: i + 1 }) as Pending), view, state: { ...STATE, ...on.state }, whole: on.whole ?? true,
    homes: new Map([...(on.at ? [['x', on.at] as const] : []), ...(on.homes ?? [])]), had: new Set(on.had), me: ME, drafted: () => !!on.draft, newId: () => `new${++n}`,
  });
}
const line = (spaceId: string, id = 'a'): Push => ({ kind: 'patch', table: 'blocks', id, spaceId, row: { body: 'unsent' } });
const went = (space: string, at = 't2', over: Row = {}) => {
  const c = copy(space, 'Gone', { row: { deleted_at: at } });
  return { ...c, folders: [{ ...c.folders[0], ...over }] };
};

/** What another phone of theirs made of what's in `space`, once Yard had a copy too: as the server has it. */
function madeThere(space = 'srvM', since = 't1', over: Row = {}, taken: ReturnType<typeof copy>[] = []) {
  const [{ make }] = split(pulled([copy(space, 'Here'), copy('srvY', 'Hers', { folder: { live_since: since } }), ...taken]));
  const at = (t: string) => rowsOf(make, t).map((r) => ({ ...meta, live_since: 't2', ...r, ...over }) as Row);
  return { folders: at('folders'), blocks: at('blocks'), schedules: at('schedules'), occurrences: at('occurrences') };
}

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
    const same = aside(p, { at: home, in: [home], shows: copy('', 'Other', { tag: '9' }), draft: true });
    assert.equal(same.became.size, stays === 'srvM' ? 0 : 1, `${why}: a note, to the same words`);
    // Each of its lines, times and check-ins is known by its new id.
    assert.deepEqual([...r.lines.keys()].sort(), ['a', 'b', 'w', 'w@2026-12-14'], why);
    assert.deepEqual([...r.lines.values()].map((id) => r.view.childrenOf(n).some((c) => c.row.id === id)), [true, true, true, true], why);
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
/** What was made of another idea, that says the same. */
const ofAnother = (c: ReturnType<typeof madeThere>) => {
  const n = String(c.folders[0].id);
  const other = `${n[0] === 'z' ? 'y' : 'z'}${n.slice(1)}`;
  const rows = (of: Row[]) => of.map((r) => ({ ...r, folder_id: other }) as Row);
  return { folders: c.folders.map((f) => ({ ...f, id: other })), blocks: rows(c.blocks), schedules: rows(c.schedules), occurrences: rows(c.occurrences) };
};
/** Where the old id can have gone once another phone has made the two, before this one hears of any of it. */
const SINCE: Record<string, { x: Partial<Pulled>[]; over?: Partial<Pulled> }> = {
  'still shared': { x: [went('srvM', 't3'), copy('srvY', 'Hers')] },
  'to another Space of theirs': { x: [went('srvM', 't3'), went('srvY', 't4'), copy('srvA', 'Hers', { folder: { live_since: 't4' } })] },
  '…with no word of where from': { x: [went('srvM', 't3'), copy('srvA', 'Hers', { folder: { live_since: 't4' } })] },
  'back where this version was': { x: [copy('srvM', 'Hers', { folder: { live_since: 't4' } }), went('srvY', 't4')] },
  '…with no word of where from, either': { x: [copy('srvM', 'Hers', { folder: { live_since: 't4' } })] },
  'its Space is gone': { x: [copy('srvA', 'Hers', { folder: { live_since: 't4' } })], over: { spaces: pulled([]).spaces.filter((s) => s.id !== 'srvM') } },
  'nowhere': { x: [went('srvM', 't3'), went('srvY', 't4')] },
};

test('while the old copy waits to be deleted, a phone that hears of the new idea takes that one for gone: no two alike', () => {
  const [n] = madeThere().folders.map((f) => String(f.id));
  const placed = (space_id: string, folder_id: string) => ({ space_id, folder_id, owner_id: ME, updated_at: 't1', deleted_at: null });
  const both = (over: Partial<ReturnType<typeof copy>>[] = [copy('srvM', 'Here'), copy('srvY', 'Hers'), madeThere()]) => pulled(over, { placements: [placed('srvM', 'x'), placed('srvY', 'x'), placed('srvM', n)] });
  const look = (pull: Pulled, over: Partial<Parameters<typeof halfway>[0]> = {}) => halfway({
    pull, full: true, queue: [], state: STATE, whole: true, homes: new Map(), had: new Set<string>(), me: ME,
    view: { get: () => null, spacesOf: () => [], childrenOf: () => [] }, ...over,
  });
  const old0 = copy('srvM', 'Here');
  old0.blocks.push({ ...old0.blocks[0], id: 'c', deleted_at: 't0' });
  const p = both([old0, copy('srvY', 'Hers'), madeThere()]);
  const r = look(p);
  const at = (rows: Row[] | undefined, idea = 'folder_id') => rows!.map((x) => [x[idea], x.space_id, x.deleted_at]);
  const old = ['x', 'srvM', 't2']; // (when the new one went live)
  assert.deepEqual(at(r.folders, 'id'), [old, ['x', 'srvY', null], [n, 'srvM', null]]);
  assert.deepEqual(at(r.blocks), [old, old, ['x', 'srvM', 't0'], ['x', 'srvY', null], ['x', 'srvY', null], [n, 'srvM', null], [n, 'srvM', null]]);
  assert.deepEqual([at(r.schedules)[0], at(r.occurrences)[0], at(r.placements)], [old, old, [old, ['x', 'srvY', null], [n, 'srvM', null]]]);
  // Also if hers isn't there any more: it would be back beside the new one, and be what's in the Spaces hers was put in.
  for (const gone of [[], [went('srvY')]]) assert.deepEqual(at(look(both([old0, ...gone, madeThere()])).folders, 'id')[0], old);
  // Not one that says something else, or beside a new one that's gone, or shared by now.
  const asIs: Record<string, Pulled> = {
    'another line': both([copy('srvM', 'Changed'), copy('srvY', 'Hers'), madeThere()]),
    'the new one is gone': both([copy('srvM', 'Here'), copy('srvY', 'Hers'), madeThere('srvM', 't1', { deleted_at: 't3' })]),
    'the new one is shared': both([copy('srvM', 'Here'), copy('srvY', 'Hers'), madeThere('srvM', 't1', { space_id: 'srvC' })]),
    'made of another': both([copy('srvM', 'Here'), copy('srvY', 'Hers'), ofAnother(madeThere())]),
    'it’s hers that says the same': both([copy('srvM', 'Changed'), copy('srvY', 'Here'), madeThere()]),
  };
  for (const [why, q] of Object.entries(asIs)) assert.equal(look(q), q, why);
});

/** Sync was just turned on here: it knows no home for the idea, which is in Mine. */
const JUST_ON = { in: ['mine'], full: true };

test('…also one that sync, just turned on, knows no home for: it’s the new one if it says the same as the copy that went, or as that', () => {
  const there = madeThere();
  const n = String(there.folders[0].id);
  const old = copy('srvM', 'Here', { row: { deleted_at: 't2' } });
  const isIt = (p: Pulled, over: Parameters<typeof aside>[1] = {}) => {
    const r = aside(p, { ...JUST_ON, ...over });
    return r.became.get('x') === n && !r.made.length && !r.follow.length;
  };
  for (const hers of [[], [went('srvY')], [copy('srvY', 'Hers')]]) assert.ok(isIt(pulled([old, ...hers, there])));
  // As the copy that went, whatever the new one says by now; its lines may have gone a moment after it.
  const now = { ...there, folders: [{ ...there.folders[0], title: 'New' }], blocks: [{ ...there.blocks[0], body: 'new' }] };
  for (const hers of [[], [went('srvY')], [copy('srvY', 'Hers')]]) assert.ok(isIt(pulled([old, ...hers, now])));
  assert.ok(isIt(pulled([{ ...old, blocks: old.blocks.map((b) => ({ ...b, deleted_at: 't3' })) }, now])));
  // As the new one, whatever that copy said, also once that one is in a Space they share.
  const other = copy('srvM', 'Other', { row: { deleted_at: 't2' } });
  assert.ok(isIt(pulled([other, there])));
  assert.ok(isIt(pulled([other, { ...there, blocks: [...there.blocks, { ...there.blocks[0], id: 'gone', body: 'gone', deleted_at: 't3' }] }])));
  assert.ok(isIt(pulled([other, { ...there, folders: [{ ...there.folders[0], deleted_at: 't3' }, { ...there.folders[0], space_id: 'srvC', live_since: 't3' }], ...Object.fromEntries((['blocks', 'schedules', 'occurrences'] as const).map((t) => [t, there[t].map((r) => ({ ...r, space_id: 'srvC' }))])) }])));
  // Not with a line that was deleted there before, nor as hers, as another idea, or as the new one was where it isn’t any more.
  const more = copy('', 'Here');
  more.blocks.push({ ...more.blocks[0], id: 'c', body: 'mine', position: 5 });
  assert.ok(!isIt(pulled([{ ...old, blocks: [...old.blocks, { ...more.blocks[2], space_id: 'srvM', deleted_at: 't1' }] }, there]), { shows: more }));
  assert.ok(!isIt(pulled([other, copy('srvY', 'Here'), now])));
  const of = (c: typeof there, to: (r: Row) => Row) => ({ folders: c.folders.map(to), blocks: c.blocks.map(to), schedules: c.schedules.map(to), occurrences: c.occurrences.map(to) });
  assert.ok(!isIt(pulled([other, now, of(copy('srvM', 'Here'), (r) => ({ ...r, ...(r.id === 'x' ? { id: 'y' } : { id: `y${r.id}`, folder_id: 'y' }), ...(r.block_id ? { block_id: `y${r.block_id}` } : {}), ...(r.schedule_id ? { schedule_id: `y${r.schedule_id}` } : {}) }))])));
  assert.ok(!isIt(pulled([other, of(there, (r) => ({ ...r, deleted_at: 't3' })), of(now, (r) => ({ ...r, space_id: 'srvA', live_since: 't3' }))])));
  // (Just turned on, sync knows none of their own Spaces yet, either.)
  const { mine: _, ...spaces } = STATE.spaces;
  assert.ok(isIt(pulled([old, there]), { state: { spaces } }));
  // An idea that's live in another Space of their own, or that this phone shows the shared copy of, isn't that one.
  for (const both of [[old, copy('srvA', 'Here')], [copy('srvA', 'Here'), old]]) assert.equal(aside(pulled([...both, there]), JUST_ON).became.size, 0);
  assert.equal(aside(pulled([old, copy('srvY', 'Hers'), there]), { at: 'yard' }).became.size, 0);
  // Nor is one that's gone from a shared Space, or that isn't here at all; and one that just went to a shared Space, and that
  // nobody has made another of, stays theirs, whole, as it says something else.
  assert.equal(aside(pulled([went('srvY'), there]), JUST_ON).became.size, 0);
  assert.equal(aside(pulled([old, there]), { deleted: true, full: true }).shown.has('x'), false);
  const title = { ...copy('', 'Here'), folders: [{ ...copy('', 'Here').folders[0], title: 'Mine' }] };
  assert.equal(aside(pulled([old, copy('srvC', 'Here', { folder: { live_since: 't2' } })]), { shows: title, ...JUST_ON }).made.length, 1);
});

test('…but if it says anything else, it’s an idea of its own, whole, where it is here, and the new one stays exactly as it is', () => {
  const there = madeThere();
  const n = String(there.folders[0].id);
  const old = copy('srvM', 'Here', { row: { deleted_at: 't2' } });
  type Change = (c: ReturnType<typeof copy>) => unknown;
  const news: Record<string, Change> = {
    'a line more': (c) => c.blocks.push({ ...c.blocks[0], id: 'c', body: 'mine', position: 5 }),
    'a time more': (c) => c.schedules.push({ ...c.schedules[0], id: 'v' }),
    'a check-in more': (c) => c.occurrences.push({ ...c.occurrences[0], id: 'w@2026-12-21', date: '2026-12-21' }),
  };
  const others: Record<string, Change> = {
    'the title': (c) => (c.folders[0].title = 'Mine'), 'a line’s words': (c) => (c.blocks[0].body = 'mine'), 'a line less': (c) => c.blocks.shift(),
    'a time': (c) => (c.schedules[0].start_minute = 700), 'a check-in less': (c) => c.occurrences.pop(),
  };
  const with_ = (change: Change) => { const c = copy('', 'Here'); change(c); return c; };
  const own = (r: ReturnType<typeof aside>, shows: ReturnType<typeof copy>, places: string[], why: string) => {
    const id = r.made[0];
    assert.deepEqual([r.made.length, r.became.get('x'), id === n, r.follow, [...r.view.spacesOf(id)].sort()], [1, id, false, [], places], why);
    const said = (rows: readonly { table: string; row: Row }[]) => rows.map(({ table, row }) => [table, row.body ?? row.start_minute, row.date ?? null]);
    assert.deepEqual([r.view.get('folders', id)!.title, said(r.view.childrenOf(id))], [shows.folders[0].title, said((['blocks', 'schedules', 'occurrences'] as const).flatMap((table) => shows[table].map((row) => ({ table, row }))))], why);
    assert.deepEqual([!!r.view.get('folders', 'x'), r.view.childrenOf('x'), r.changes.filter((c) => c.key.startsWith(n) || c.row?.folder_id === n)], [r.shown.get('x')?.at === 'srvY', [], []], why); // (the old id is hers, if she still has it there)
  };
  for (const [what, change] of Object.entries({ ...news, ...others })) {
    const shows = with_(change);
    for (const hers of [[], [went('srvY')], [copy('srvY', 'Hers')]]) own(aside(pulled([old, ...hers, there]), { shows, ...JUST_ON }), shows, ['mine'], what);
    for (const places of [['attic'], ['attic', 'mine'], []]) own(aside(pulled([old, there]), { shows, ...JUST_ON, in: places }), shows, places, `${what}, in ${places}`);
  }
  // What was in the copy that went, or in hers, doesn't matter then; nor that the new one is in a Space they share by now.
  const shows = with_(news['a line more']);
  own(aside(pulled([old, { ...copy('srvY', 'Hers'), blocks: [{ ...copy('srvY', 'Hers').blocks[0], id: 'c' }] }, there]), { shows, ...JUST_ON }), shows, ['mine'], 'hers has that line');
  const shared = { ...there, folders: [{ ...there.folders[0], deleted_at: 't3' }, { ...there.folders[0], space_id: 'srvC', live_since: 't3' }] };
  for (const on of [JUST_ON, { at: 'mine' }]) own(aside(pulled([old, shared]), { shows, ...on }), shows, ['mine'], 'the new one is shared');
  // If sync had a home for it again before that copy went, it may only be behind: a line more that no copy of theirs had does it.
  for (const full of [false, true]) {
    for (const [what, change] of Object.entries(news)) own(aside(pulled([old, there]), { shows: with_(change), at: 'mine', full }), with_(change), ['mine'], what);
    for (const [what, change] of Object.entries(others)) {
      const r = aside(pulled([old, there]), { shows: with_(change), at: 'mine', full });
      assert.deepEqual([r.became.get('x'), r.made, r.follow], [n, [], []], what);
    }
  }
  const is = (p: Pulled, over: Parameters<typeof aside>[1] = {}) => aside(p, { shows, at: 'mine', full: true, ...over }).became.get('x') === n;
  const c = { ...shows.blocks[2], space_id: 'srvM' };
  assert.ok(is(pulled([{ ...old, blocks: [...old.blocks, { ...c, deleted_at: 't1' }] }, there]))); // deleted there
  assert.ok(is(pulled([old, { ...copy('srvA', 'Here', { row: { deleted_at: 't1' } }), folders: [], blocks: [{ ...c, space_id: 'srvA', deleted_at: 't1' }] }, there]))); // it was in Attic then
  assert.ok(!is(pulled([old, { ...copy('srvY', 'Hers'), blocks: [{ ...c, space_id: 'srvY' }] }, there]))); // hers has it
  assert.ok(is(pulled([old, { ...there, blocks: [...there.blocks, { ...there.blocks[0], id: `${madeOf('c')}${n.slice(14)}`, body: 'mine', position: 5 }] }]))); // the new one says the same
  // One that waits to be sent goes into the new one, as ever.
  const r = aside(pulled([old, there]), { shows, at: 'mine', queue: [{ kind: 'whole', table: 'blocks', id: 'c', spaceId: 'mine', row: shows.blocks[2] }] });
  assert.deepEqual([r.became.get('x'), r.made, r.follow.map(({ push, to }) => [push.kind, push.table, push.row?.folder_id, to])], [n, [], [['whole', 'blocks', n, 'srvM']]]);
  // With the old copy's row not there to say what it had, nothing says what's new here.
  for (const hers of [[], [copy('srvY', 'Hers')]]) assert.equal(aside(pulled([...hers, there]), { shows, at: 'mine', full: true }).made.length, 0);
});

test('…and if the old copy isn’t in that pull, as it hasn’t changed, the new one waits for the next, that has all', () => {
  const there = madeThere();
  const n = String(there.folders[0].id);
  const shown = copy('', 'Here');
  const on = (get: (t: Table, id: string) => Row | null = (t, id) => (t === 'folders' && id === 'x' ? shown.folders[0] : null)) => ({ get, spacesOf: () => [], childrenOf: () => [] });
  const p = pulled([copy('srvY', 'Hers'), there], { placements: [{ space_id: 'srvM', folder_id: n, owner_id: ME, updated_at: 't1', deleted_at: null }] });
  const at = { pull: p, full: false, queue: [] as Push[], state: STATE, whole: true, homes: new Map([['x', 'mine']]), had: new Set<string>(), me: ME, view: on() };
  const r = halfway(at);
  assert.deepEqual([r.folders.map((f) => f.id), r.blocks.map((b) => b.folder_id), r.schedules.length, r.occurrences.length, r.placements], [['x'], ['x', 'x'], 1, 1, []]);
  // It's moving to a Space they share, with that still to go: the server has it where it was.
  const moving: Push[] = [{ kind: 'tombstone', table: 'folders', id: 'x', spaceId: 'mine', row: null }, { kind: 'whole', table: 'folders', id: 'x', spaceId: 'yard', row: {} }];
  assert.notEqual(halfway({ ...at, homes: new Map([['x', 'yard']]), queue: moving }), p);
  // …or it's put in one of those as well.
  assert.notEqual(halfway({ ...at, queue: [{ kind: 'whole', table: 'placements', id: 'x', spaceId: 'yard', row: { folder_id: 'x' } }] }), p);
  const same: Record<string, Partial<typeof at>> = {
    'a pull of everything': { full: true },
    'it has had the new one': { had: new Set([n]) },
    'it shows the new one': { view: on((t, id) => (t === 'folders' ? ({ id }) as Row : null)) },
    'it shows the shared one': { homes: new Map([['x', 'yard']]) },
    'it hasn’t the idea': { view: on(() => null) },
    'it was made of another': { pull: pulled([copy('srvY', 'Hers'), ofAnother(there)]) },
    'the old copy is there, and gone': { pull: pulled([went('srvM'), copy('srvY', 'Hers'), there]) },
  };
  for (const [why, over] of Object.entries(same)) assert.equal(halfway({ ...at, ...over }), over.pull ?? p, why);
});

test('…wherever the old id has gone since: what’s here is the idea that was made of it, and the old id is taken as it is', () => {
  for (const [where, { x, over }] of Object.entries(SINCE)) {
    const home = where === 'its Space is gone' ? 'srvU' : 'srvM';
    const there = madeThere();
    const at = (t: 'folders' | 'blocks') => there[t].map((r) => ({ ...r, space_id: home }));
    const n = String(there.folders[0].id);
    const p = pulled([...x, { folders: at('folders'), blocks: at('blocks') }], over);
    const r = aside(p, { at: 'mine', queue: [line('mine')] });
    assert.deepEqual([[...r.became], r.made, r.drop, r.follow.map(({ push, to }) => [push.id, to])], [[['x', n]], [], [1], [[there.blocks[0].id, home]]], where);
    assert.deepEqual([r.view.childrenOf('x'), r.view.get('blocks', String(there.blocks[0].id))!.folder_id], [[], n], where);
    if (where === 'nowhere') assert.equal(r.view.get('folders', 'x'), null);
    // What's open here goes there too, with nothing unsent; and no write is made for that.
    const open = aside(p, { at: 'mine' });
    assert.deepEqual([[...open.became], open.made, open.follow, open.queue], [[['x', n]], [], [], []], where);
    // It's been deleted since: what's unsent here is a private idea again, not that one, nor what's under the old id.
    const gone = aside(pulled([...x, { folders: at('folders').map((f) => ({ ...f, deleted_at: 't5' })) }], over), { at: 'mine', queue: [line('mine')] });
    if (where !== 'nowhere') assert.deepEqual([gone.made.length, gone.made[0] === n, gone.follow], [1, false, []], where);
    else assert.deepEqual([gone.made, [...gone.became], [...gone.swapped], gone.drop], [[], [], [], []], 'with neither left, it’s an ordinary delete');
  }
});

test('what hasn’t synced of an idea in a Space of theirs stays out of the shared one that has its id now, however that came there', () => {
  const elsewhere = { blocks: [{ ...copy('srvA', 'Here').blocks[0], id: 'c' }] };
  const here = (gone: ReturnType<typeof went> | null, on: Parameters<typeof aside>[1], line_: Row = {}, also: Partial<Pulled> = {}) => {
    const c = copy('srvC', 'There', { folder: { live_since: gone ? 't2' : 't5' } });
    c.blocks[0] = { ...c.blocks[0], ...line_ };
    const p = pulled([...(gone ? [gone] : []), c, elsewhere, also], { placements: [{ space_id: 'srvC', folder_id: 'x', owner_id: ME, updated_at: 't6', deleted_at: null }], ...(gone ? {} : { spaces: pulled([]).spaces.filter((s) => s.id !== 'srvM') }) });
    const r = aside(p, { at: 'mine', state: { heard: 't1' }, ...on });
    return r.shown.get('x')!.how === 'moved' ? `goes: ${r.follow.length}` : `stays: ${r.made.length}, ${r.follow.length}`;
  };
  const push = (kind: 'patch' | 'whole' | 'tombstone', table: Push['table'], id: string, row: Row | null = null) => ({ kind, table, id, spaceId: 'mine', row }) as Push;
  const with_ = (over: { folder?: Row; block?: Row }) => {
    const c = copy('', 'Here');
    return { ...c, folders: [{ ...c.folders[0], ...over.folder }], blocks: [{ ...c.blocks[0], ...over.block }, c.blocks[1]] };
  };
  const less = copy('', 'Here');
  less.blocks.push({ ...less.blocks[0], id: 'c' });
  const cut = { ...copy('', 'Here'), blocks: [copy('', 'Here').blocks[1]] };
  // Its last copy, as this phone had it: the one it had heard of; one that was gone and back in between; or its Space is gone, with all that was in it.
  const was = (at: string, over: Row = {}) => {
    const c = copy('srvM', 'Here', { row: { deleted_at: at } });
    return { ...c, folders: [{ ...c.folders[0], ...over }] };
  };
  for (const [why, gone] of [['heard of', was('t2')], ['gone and back', was('t2', { live_since: 't1b' })], ['its Space is gone', null]] as const) {
    const title = with_({ folder: { title: 'unsent' } });
    for (const [what, on] of Object.entries<Parameters<typeof aside>[1]>({
      'a title': { shows: title, queue: [push('patch', 'folders', 'x', { touched_at: 9, title: 'unsent' })] },
      'all of it, with a title': { shows: title, queue: [push('whole', 'folders', 'x', title.folders[0])] },
      'a changed line': { shows: with_({ block: { body: 'unsent' } }), queue: [line('mine')] },
      'a ticked line': { shows: with_({ block: { checked: 1 } }), queue: [push('patch', 'blocks', 'a', { checked: 1 })] },
      'a deleted line': { shows: cut, queue: [push('tombstone', 'blocks', 'a')] },
      'a new line': { shows: { ...less, blocks: [...less.blocks, { ...less.blocks[0], id: 'new', body: 'unsent' }] }, queue: [push('whole', 'blocks', 'new', { id: 'new' })] },
      'a note half written': { draft: true },
      // It was sent, and got there just as the idea moved: it never was in the new one, nor deleted.
      'a line that’s nowhere there': { shows: less },
    })) assert.equal(here(gone, on), 'stays: 1, 0', `${why}: ${what}`);
    // Nothing waits; or only that he opened it, or put it in another Space.
    if (gone) assert.equal(here(gone, {}), 'goes: 0', why);
    if (gone) assert.match(here(gone, { queue: [push('patch', 'folders', 'x', { touched_at: 9 })] }), /^goes/, why);
    if (gone) assert.match(here(gone, { queue: [push('whole', 'placements', 'x', { folder_id: 'x' })] }), /^goes/, why);
    // Nor is it news that a line is deleted here that isn't in the shared one either.
    if (gone) assert.match(here(gone, { queue: [push('tombstone', 'blocks', 'c')] }), /^goes/, why);
    // Or if the shared one says so already.
    if (gone) assert.match(here(gone, { shows: with_({ block: { body: 'unsent' } }), queue: [line('mine')] }, { body: 'unsent' }), /^goes/, why);
    if (gone) assert.equal(here(gone, { shows: with_({ block: { body: 'unsent' } }), queue: [line('mine')] }, { body: 'unsent', deleted_at: 't2' }), 'stays: 1, 0', `${why}: said there, and deleted`);
    if (gone) assert.match(here(gone, { shows: cut, queue: [push('tombstone', 'blocks', 'a')] }, { deleted_at: 't2' }), /^goes/, why);
    // Changed and changed back, or got there though this phone never heard so, it's here as it was where it left. Put over what
    // the shared one says by now, or back in it, that would share what it said when it was theirs alone.
    for (const [there, over] of [['says something else', { body: 'theirs' }], ['deleted', { deleted_at: 't2' }]] as const) if (gone) {
      assert.equal(here(gone, { queue: [push('patch', 'folders', 'x', { touched_at: 9 }), line('mine')] }, over), 'stays: 1, 0', `${why}: ${there}`);
      assert.match(here(gone, { queue: [push('patch', 'folders', 'x', { touched_at: 9 })] }, over), /^goes/, `${why}: ${there}, and only opened here`);
    }
    // A line that's gone from where it was, or that got there and is in the shared one too, isn't one that was missed.
    const c = (space_id: string, deleted_at: string | null) => ({ ...elsewhere.blocks[0], space_id, deleted_at });
    if (gone) assert.equal(here(gone, { shows: less }, {}, { blocks: [c('srvM', 't2')] }), 'goes: 0', why);
    if (gone) assert.equal(here(gone, { shows: less }, {}, { blocks: [c('srvM', null), c('srvC', null)] }), 'goes: 0', why);
  }
  // Deleted here, there's nothing of it to keep: that goes for the shared one, too, if the copy this phone had heard of went
  // there (one from before `heard` was kept: if that never went and came back). If not, it can be another.
  const deleted = { deleted: true, queue: [push('tombstone', 'folders', 'x')] };
  assert.deepEqual([was('t2'), was('t2', { live_since: 't1b' }), null].map((gone) => here(gone, deleted)), ['goes: 1', 'stays: 0, 0', 'stays: 0, 0']);
  assert.deepEqual([null, 't1'].map((live_since) => here(was('t2', { live_since }), { ...deleted, state: { heard: undefined } })), ['goes: 1', 'stays: 0, 0']);
});

test('…and their own old copy, that has the id now that hers has gone, isn’t in the Spaces hers was put in', () => {
  const took = (p: Pulled, on: Parameters<typeof aside>[1] = {}) => {
    const r = aside(p, { at: 'yard', in: ['yard', 'mine', 'attic', 'club'], shows: copy('', 'Hers'), ...on });
    const off = r.follow.map(({ push, to }) => [push.kind, push.table, push.id, to]);
    assert.deepEqual(r.changes.filter((c) => c.table === 'folder_spaces' && !c.row).map((c) => [c.key.split('\u0000')[1]]), r.follow.map(({ push }) => [push.spaceId]));
    assert.ok(off.every(([kind, table, id]) => kind === 'tombstone' && table === 'placements' && id === 'x'));
    return off.map(([, , , to]) => to);
  };
  const left = (...c: Parameters<typeof pulled>[0]) => pulled(c, { spaces: pulled([]).spaces.filter((s) => s.id !== 'srvY') });
  const his = copy('srvM', 'Here');
  const other = madeThere();
  other.blocks[0].body = 'changed since';
  const n = String(other.folders[0].id);
  // It's in another they share: not any more. One of their own can be where they had this one, too.
  assert.deepEqual([took(pulled([went('srvY'), his])), took(left(his))], [['srvC'], ['srvC']]);
  // It's an idea of its own already, in that pull or before, which says where that is: then this isn't there either.
  assert.deepEqual(took(left(his, other)), ['srvA', 'srvC']);
  const both = copy('', 'Hers');
  both.folders.push({ ...both.folders[0], id: n });
  assert.deepEqual(took(left(his), { shows: both, homes: [[n, 'mine']] }), ['srvA', 'srvC']);
  // Not if that's gone, or shared by now, or made of another.
  for (const it of [madeThere('srvM', 't1', { deleted_at: 't3' }), madeThere('srvM', 't1', { space_id: 'srvY' }), ofAnother(other)]) assert.deepEqual(took(left(his, it)), ['srvC']);
  // Nor if the two say the same, or it was their own that this phone showed, or hers is still there.
  assert.deepEqual(took(left(copy('srvM', 'Hers'))), []);
  assert.deepEqual(took(left(his), { at: 'attic' }), []);
  assert.deepEqual(took(pulled([copy('srvY', 'Hers'), his])), []);
  // One that's in a Space they share now is no copy of theirs alone: it stays in what it's in.
  assert.deepEqual(took(left(copy('srvC', 'Moved', { folder: { live_since: 't0' } }), other)), []);
});

test('a line that got to the server just as another phone moved the idea goes along, but not to a Space they share', () => {
  const late = { ...copy('srvM', 'Here').blocks[0], id: 'late' };
  const shows = { ...copy('', 'Here'), blocks: [...copy('', 'Here').blocks, late] };
  const to = (space: string, rows: Row[], has: typeof shows | ReturnType<typeof copy> = shows, queue: Push[] = []) => aside(pulled([went('srvM'), copy(space, 'Moved', { folder: { live_since: 't2' } }), { blocks: rows }]), { at: 'mine', shows: has, queue })
    .follow.map((x) => [x.push.kind, x.push.table, x.push.id, x.to]);
  assert.deepEqual(to('srvA', [late]), [['whole', 'blocks', 'late', 'srvA']]);
  assert.deepEqual(to('srvC', [late]), []);
  // (A check-in too.)
  const done = { ...copy('srvM', 'Here').occurrences[0], id: 'w@2026-12-15' };
  assert.deepEqual(aside(pulled([went('srvM'), copy('srvA', 'Moved', { folder: { live_since: 't2' } }), { occurrences: [done] }]), { at: 'mine', shows: { ...copy('', 'Here'), occurrences: [done] } }).follow.map((x) => [x.push.table, x.push.id, x.to]), [['occurrences', 'w@2026-12-15', 'srvA']]);
  assert.deepEqual(to('srvA', [{ ...late, deleted_at: 't2' }]), []); // deleted there
  assert.deepEqual(to('srvA', []), []); // no word of it
  assert.deepEqual(to('srvA', [late, { ...late, space_id: 'srvA', deleted_at: 't3' }]), []); // it had come along, and was deleted since
  assert.deepEqual(to('srvA', [late], copy('', 'Here')), []); // deleted here
  assert.deepEqual(to('srvA', [late], shows, [line('mine', 'late')]), [['patch', 'blocks', 'late', 'srvA']]); // what's unsent of it goes by itself
});

test('an idea on its way from a Space that isn’t here any more to a shared one takes nothing along from another copy, of their own', () => {
  const moving: Push[] = [{ kind: 'tombstone', table: 'folders', id: 'x', spaceId: 'gone', row: null }, { kind: 'whole', table: 'folders', id: 'x', spaceId: 'club', row: copy('srvC', 'Here').folders[0] }];
  const at = (first: string) => aside(pulled([copy('srvM', 'Private')]), { at: 'club', in: ['club'], queue: [{ ...moving[0], spaceId: first }, moving[1]] }).shown.get('x');
  assert.deepEqual(at('gone'), { at: 'srvC', how: 'same' });
  assert.deepEqual(at('mine'), { at: 'srvM', how: 'same' }); // that's the very copy that's being moved
});

test('an idea on its way out of every Space that syncs, takes along what was added where it was, that this phone hadn’t heard of: and nothing else', () => {
  const out = (spaceId: string, ...more: Push[]): Push[] => [...more, { kind: 'tombstone', table: 'folders', id: 'x', spaceId, row: null }];
  const added = (space: string, over: Row = {}) => ({ blocks: [{ ...copy(space, 'Hers').blocks[0], id: 'new', ...over }] });
  const came = (p: Pulled, queue: Push[]) => {
    const r = aside(p, { in: [], queue });
    assert.deepEqual(r.shown.get('x'), { at: '', how: 'same' });
    return r.changes.map((c) => [c.table, c.key, c.row?.body]);
  };
  // (What it has says something else there, by an edit or a delete: his stays.)
  assert.deepEqual(came(pulled([copy('srvY', 'Hers'), added('srvY')]), out('yard')), [['blocks', 'new', 'Hers: a']]);
  assert.deepEqual(came(pulled([copy('srvY', 'Hers'), added('srvY', { deleted_at: 't3' })]), out('yard')), []);
  assert.deepEqual(came(pulled([copy('srvY', 'Hers'), added('srvY')]), out('yard', { kind: 'tombstone', table: 'blocks', id: 'new', spaceId: 'yard', row: null })), []); // deleted here before that
  assert.deepEqual(came(pulled([copy('srvY', 'Hers'), added('srvC')]), out('yard')), []); // another copy's
  // One that's gone from there, or was never the one it left.
  assert.deepEqual(came(pulled([copy('srvM', 'His'), added('srvM')]), out('left')), []);
  assert.deepEqual(came(pulled([copy('srvM', 'His'), copy('srvA', 'Also his', { row: { updated_at: 't2' } }), added('srvA')]), out('mine')), []);
});

test('an idea moved there and back here, with both still to go, stays where it was put last: that it’s there is this phone’s own doing', () => {
  const to = (spaceId: string): Push[] => [{ kind: 'whole', table: 'folders', id: 'x', spaceId, row: copy('srvC', 'Here').folders[0] }];
  const off = (spaceId: string): Push[] => [{ kind: 'tombstone', table: 'folders', id: 'x', spaceId, row: null }];
  const placements = [{ space_id: 'srvC', folder_id: 'x', deleted_at: null, updated_at: 't2' }]; // (it was his hand)
  const there = pulled([copy('srvM', 'Here', { row: { deleted_at: 't2' } }), copy('srvC', 'Here', { folder: { live_since: 't2' } })], { placements });
  const took = (at: string, queue: Push[]) => {
    const r = aside(there, { at, queue, state: { heard: 't1', sent: ['x\u0001srvC'] } });
    return [r.shown.get('x'), r.drop.length, r.follow.length];
  };
  // (It's the copy in Club that this phone is taking away from there. The move to it is done.)
  assert.deepEqual(took('mine', [...off('mine'), ...to('club'), ...off('club'), ...to('mine')]), [{ at: 'srvC', how: 'same' }, 1, 0]);
  // It never was in Club here: somebody else moved it, and what waits goes there. Nor does a move that's still to come back count.
  assert.deepEqual(took('mine', [...off('mine'), ...to('attic'), ...off('attic'), ...to('mine')])[0], { at: 'srvC', how: 'moved' });
  assert.deepEqual(took('club', [...off('mine'), ...to('club')])[0], { at: 'srvC', how: 'same' });
});

test('…and a move that got there though this phone never heard so is done: a copy that’s live again where it left came after, and isn’t taken from there', () => {
  const push = (kind: 'whole' | 'tombstone', spaceId: string) => ({ kind, table: 'folders', id: 'x', spaceId, row: kind === 'whole' ? copy('', 'Here').folders[0] : null }) as Push;
  const queue = [push('tombstone', 'yard'), push('whole', 'club'), push('tombstone', 'club'), push('whole', 'attic')];
  const drops = (state: Partial<SyncState>, over: { by?: string; dead?: boolean; queue?: Push[] } = {}) => {
    const placements = [{ space_id: 'srvC', folder_id: 'x', deleted_at: null, updated_at: over.by ?? 't2' }];
    const there = pulled([copy('srvY', 'Hers', { folder: { live_since: 't3' } }), copy('srvC', 'Here', { folder: { live_since: 't2' }, row: over.dead ? { deleted_at: 't3' } : {} })], { placements });
    return aside(there, { at: 'attic', queue: over.queue ?? queue, state }).drop;
  };
  const sent = { heard: 't1', sent: ['x\u0001srvC'] };
  // Olive has put hers back in Yard since. What's still to go is only his next move, from Club to Attic, or nothing.
  assert.deepEqual(drops(sent), [1]);
  assert.deepEqual(drops(sent, { queue: queue.slice(0, 2) }), [1]);
  const line = { kind: 'tombstone', table: 'blocks', id: 'a', spaceId: 'yard', row: null } as Push;
  assert.deepEqual(drops(sent, { queue: [queue[0], line, queue[1]] }), [1, 2]); // (with what was in it: those are her lines now)
  // One he deleted goes from where the idea is now, and from nowhere else, whatever his other phone still has of it.
  const both = pulled([copy('srvC', 'Here', { folder: { live_since: 't2' } }), copy('srvM', 'Here', { folder: { live_since: 't3' } })], { placements: [{ space_id: 'srvC', folder_id: 'x', deleted_at: null, updated_at: 't2' }] });
  const x = copy('', 'Here');
  const without = { ...x, blocks: x.blocks.slice(1) };
  const cut = { ...line, spaceId: 'attic' };
  const cuts = (over: Parameters<typeof aside>[1]) => {
    const r = aside(both, { at: 'club', queue: [cut, push('tombstone', 'attic'), push('whole', 'club')], state: sent, ...over });
    return [r.drop, r.follow.map((f) => [f.push.kind, f.push.id, f.push.spaceId, f.to])];
  };
  assert.deepEqual(cuts({ shows: without }), [[1, 2], [['tombstone', 'a', 'club', 'srvC']]]);
  assert.deepEqual(cuts({}), [[1, 2], []]); // (it only moved with the idea)
  const typed = { ...cut, kind: 'whole', row: x.blocks[0] } as Push;
  assert.deepEqual(cuts({ shows: without, queue: [typed, cut, push('tombstone', 'attic'), push('whole', 'club')] })[1], [['tombstone', 'a', 'club', 'srvC']]); // (its words go nowhere)
  assert.deepEqual(cuts({ deleted: true })[1], []); // (the idea's gone from here)
  // (Which can be from another of his Spaces, if it's one there that this phone was showing.)
  assert.deepEqual(drops(sent, { queue: [...queue.slice(0, 2), push('tombstone', 'attic'), push('whole', 'mine')] }), [1]);
  // It isn't known to have got there: this phone never sent that, or has heard of the copy since.
  assert.deepEqual(drops({ heard: 't1' }), []);
  assert.deepEqual(drops({ ...sent, heard: 't2' }), []);
  // Nor if the copy that's there is somebody else's (that one isn't taken away, either), or it has gone from there since.
  assert.deepEqual(drops(sent, { by: 't0' }), [2, 3]);
  assert.deepEqual(drops(sent, { dead: true }), []);
});

test('an idea put somewhere and taken out again here, with none of that sent, isn’t taken from there if it’s there by somebody else', () => {
  const push = (kind: 'whole' | 'tombstone', spaceId: string) => ({ kind, table: 'folders', id: 'x', spaceId, row: kind === 'whole' ? copy('', 'Here').folders[0] : null }) as Push;
  const queue = [push('tombstone', 'mine'), push('whole', 'club'), push('tombstone', 'club'), push('whole', 'attic')];
  const drops = (updated_at: string, q = queue, whole = true) => {
    const placements = [{ space_id: 'srvC', folder_id: 'x', deleted_at: null, updated_at }];
    return aside(pulled([copy('srvM', 'Here'), copy('srvC', 'Hers', { folder: { live_since: 't2' } })], { placements }), { at: 'attic', queue: q, whole }).drop;
  };
  assert.deepEqual(drops('t1'), [2, 3]);
  assert.deepEqual(drops('t2'), []); // his other phone put it there: it's the same idea
  assert.deepEqual(drops('t1', queue.slice(0, 2)), []); // it stays there
  assert.deepEqual(drops('t1', queue.slice(1)), []); // it was there before, and this phone took it out
  // With sync off, nothing says whose it is: then it's taken as this phone's own.
  const off = pulled([went('srvY'), copy('srvC', 'Here', { folder: { live_since: 't2' } })]);
  const [first, , ...rest] = queue;
  assert.deepEqual(aside({ ...off, spaces: off.spaces.filter((s) => !s.personal && !s.unsorted) }, { at: 'here only', whole: false, queue: [{ ...first, spaceId: 'yard' }, queue[1], rest[0]] }).drop, []);
});

test('an idea put in a Space of theirs here and then deleted is deleted there, when another phone has put it there too; and no other copy is', () => {
  const push = (kind: 'whole' | 'tombstone', spaceId: string) => ({ kind, table: 'folders', id: 'x', spaceId, row: kind === 'whole' ? copy('', 'Here').folders[0] : null }) as Push;
  const drops = (p: Pulled, on: Parameters<typeof aside>[1]) => aside(p, on).drop.sort();
  const queue = [push('tombstone', 'yard'), push('whole', 'mine'), push('tombstone', 'mine')];
  assert.deepEqual(drops(pulled([went('srvY'), copy('srvM', 'Here')]), { deleted: true, queue }), [1]);
  assert.deepEqual(drops(pulled([went('srvY'), copy('srvA', 'Here')]), { deleted: true, queue }), [1, 2, 3]); // it was never put there
  assert.deepEqual(drops(pulled([went('srvY'), copy('srvC', 'Here')]), { deleted: true, queue: [push('tombstone', 'yard'), push('tombstone', 'club')] }), [1, 2]); // others are in that Space
  // It's here again, and says the same: then it's that one.
  assert.deepEqual(drops(pulled([went('srvY'), copy('srvM', 'Here')]), { at: 'yard', queue: [...queue, push('whole', 'yard')] }), [1, 2, 3, 4]);
  // Another phone has made two of it, and it's hers that's in Mine now.
  assert.deepEqual(drops(pulled([copy('srvM', 'Hers', { folder: { live_since: 't3' } }), madeThere()]), { deleted: true, queue: [push('tombstone', 'mine')] }), [1]);
});

test('…but hers, on its way through there from one shared Space to another, or deleted on the way, leaves alone the version of their own that another phone has put there since', () => {
  const push = (kind: 'whole' | 'tombstone', spaceId: string) => ({ kind, table: 'folders', id: 'x', spaceId, row: kind === 'whole' ? copy('', 'Hers').folders[0] : null }) as Push;
  const by = (...spaces: string[]) => spaces.flatMap((s, i) => [...(i ? [push('whole', s)] : []), ...(i < spaces.length - 1 ? [push('tombstone', s)] : [])]);
  const drops = (at: string, on: { from?: string; to: string; heard?: string; over?: Partial<Pulled>; queue?: Push[] }) =>
    aside(pulled([on.from ? went(on.from) : copy('srvY', 'Hers'), copy(at, 'His', { folder: { live_since: 't5' } })], on.over), { at: on.to, in: [on.to], state: { heard: on.heard ?? 't4' }, queue: on.queue ?? by('yard', 'mine', on.to) }).drop.sort();
  assert.deepEqual(drops('srvM', { to: 'club' }), [2, 3]);
  assert.deepEqual(aside(pulled([copy('srvY', 'Hers'), copy('srvM', 'His', { folder: { live_since: 't5' } })]), { deleted: true, state: { heard: 't4' }, queue: by('yard', 'mine', 'club').slice(0, 3) }).drop.sort(), [2, 3]);
  // Not one this phone had heard of; nor if it's going to a Space of their own, or comes from one, or from one that isn't on the server yet (Den): then it's one idea.
  assert.deepEqual(drops('srvM', { to: 'club', heard: 't5' }), []);
  assert.deepEqual(drops('srvM', { to: 'attic' }), []);
  assert.deepEqual(drops('srvM', { from: 'srvA', to: 'club', queue: by('attic', 'mine', 'club') }), []);
  assert.deepEqual(drops('srvM', { from: 'srvZ', to: 'club', queue: by('den', 'mine', 'club') }), []);
  // Nor in a shared one, where they put it on another phone: it's hers there, and it's being taken on.
  const placed = { placements: [{ space_id: 'srvC', folder_id: 'x', owner_id: ME, updated_at: 't5', deleted_at: null }] };
  assert.deepEqual(drops('srvC', { to: 'yard', over: placed, queue: by('yard', 'club', 'yard') }), []);
});

test('what another phone added to an idea in another place of theirs goes along to where it is, or is going, and is taken from no copy that stays theirs alone to a shared one', () => {
  const added = (space: string, over: Row = {}) => ({ blocks: [{ ...copy(space, 'Here').blocks[0], id: 'late', body: 'late', ...over }] });
  const push = (kind: 'whole' | 'tombstone', spaceId: string) => ({ kind, table: 'folders', id: 'x', spaceId, row: kind === 'whole' ? copy('', 'Here').folders[0] : null }) as Push;
  const news = copy('srvA', 'Here', { folder: { live_since: 't5' } });
  const took = (p: Pulled, on: Parameters<typeof aside>[1]) => {
    const r = aside(p, { state: { heard: 't4' }, ...on });
    const [c] = r.changes.filter((x) => x.table === 'blocks' && x.key === 'late');
    const [f] = r.follow.filter((x) => x.push.id === 'late');
    assert.equal(!!c, !!f);
    return f ? [f.push.kind, f.to] : null;
  };
  // Two phones moved it, each to a place of his own; the one with the line in it isn't the one that's shown.
  const shown = copy('srvM', 'Here', { row: { updated_at: 't6' } });
  assert.deepEqual(took(pulled([shown, news, added('srvA')]), { at: 'mine' }), ['whole', 'srvM']);
  assert.equal(took(pulled([shown, news, added('srvA', { deleted_at: 't6' })]), { at: 'mine' }), null); // deleted there
  assert.equal(took(pulled([shown, news, added('srvA'), added('srvM')]), { at: 'mine' }), null); // it's there already
  assert.deepEqual(took(pulled([shown, news, added('srvA', { updated_at: 't5' }), added('srvM', { deleted_at: 't5' })]), { at: 'mine' }), ['whole', 'srvM']); // it was there, and went with the idea
  assert.equal(took(pulled([shown, news, added('srvA', { updated_at: 't5' }), added('srvM', { deleted_at: 't6' })]), { at: 'mine' }), null); // deleted there since
  assert.equal(took(pulled([shown, news, added('srvA')]), { at: 'mine', state: { heard: 't5' } }), null); // no news: this phone has had it, and it's gone from here
  assert.equal(took(pulled([shown, news, added('srvA')]), { at: 'mine', queue: [{ kind: 'tombstone', table: 'blocks', id: 'late', spaceId: 'mine', row: null }] }), null); // deleted here
  assert.equal(took(pulled([shown, { folders: news.folders.map((r) => ({ ...r, deleted_at: 't6' })) }, added('srvA')]), { at: 'mine' }), null); // the idea's gone from there
  assert.equal(took(pulled([shown, news, added('srvA')]), { at: 'mine', deleted: true }), null); // or from here
  // In a Space this phone has deleted, or one it took the idea on from: it would go with that.
  const without = (p: Pulled): Pulled => ({ ...p, spaces: p.spaces.filter((s) => s.id !== 'srvA'), folders: p.folders.filter((r) => r.space_id !== 'srvA'), blocks: p.blocks.filter((r) => r.space_id !== 'srvA') });
  const all = pulled([copy('srvA', 'Here'), added('srvA')]);
  assert.deepEqual(took(without(all), { sent: all, at: UNSORTED, in: [], queue: [push('tombstone', 'attic'), push('whole', UNSORTED)] }), ['whole', 'srvU']);
  // (Unless he deleted that line here, before the Space or the move: nothing in this pull says which idea that was in.)
  const here = { kind: 'tombstone', table: 'blocks', id: 'late', spaceId: 'attic', row: null } as Push;
  assert.equal(took(without(all), { sent: all, at: UNSORTED, in: [], queue: [here, push('tombstone', 'attic'), push('whole', UNSORTED)] }), null);
  // It never had it there, and shows hers: what his other phone wrote in that Space isn't for Yard.
  const his = pulled([copy('srvY', 'Hers'), copy('srvA', 'Here'), added('srvA')]);
  assert.equal(took(without(his), { sent: his, at: 'yard', in: ['yard'] }), null);
  const club = pulled([copy('srvC', 'Here'), added('srvC')]);
  const left = { ...club, spaces: club.spaces.filter((s) => s.id !== 'srvC'), folders: [], blocks: [] };
  assert.equal(took(left, { sent: club, at: UNSORTED, in: [], queue: [push('tombstone', 'club'), push('whole', UNSORTED)] }), null); // that one is Olive's too
  const through = [push('tombstone', 'mine'), push('whole', 'attic'), push('tombstone', 'attic'), push('whole', 'club')];
  const own = copy('srvM', 'Here');
  // Not on to a Space they share: this phone never showed that line. (The one that wrote it keeps it, in one of its own.) To
  // another of their own it goes along, also if hers passed through there, or it would go with that copy.
  assert.equal(took(pulled([own, news, added('srvA')]), { at: 'club', queue: through }), null);
  const hers = [push('tombstone', 'yard'), ...through.slice(1)];
  assert.equal(took(pulled([copy('srvY', 'Hers'), news, added('srvA')]), { at: 'club', queue: hers }), null);
  assert.deepEqual(took(pulled([copy('srvY', 'Hers'), news, added('srvA')]), { at: 'mine', state: { heard: 't5' }, queue: [...hers.slice(0, 3), push('whole', 'mine')] }), ['whole', 'srvM']);
  // (What this phone has of a line stays as it is.)
  assert.deepEqual(aside(pulled([own, news, { blocks: [{ ...copy('srvA', 'Older').blocks[0] }] }]), { at: 'club', queue: through, state: { heard: 't4' } }).changes.filter((c) => c.table === 'blocks'), []);
  // If another phone has made two of it by then, it's not for hers, either: what's on its way to Yard is the new one.
  const split = pulled([went('srvM'), copy('srvY', 'Hers'), madeThere(), news, added('srvA')]);
  const toYard = [...through.slice(0, 3), push('whole', 'yard')];
  assert.equal(aside(split, { at: 'yard', queue: toYard, state: { heard: 't4' } }).became.size, 1);
  assert.equal(took(split, { at: 'yard', queue: toYard }), null);
  // Nor is it for hers in a Space of their own.
  const inHis = pulled([went('srvM'), copy('srvU', 'Hers', { row: { updated_at: 't6' } }), madeThere(), news, added('srvA')]);
  assert.equal(aside(inHis, { at: 'mine', state: { heard: 't4' } }).became.size, 1);
  assert.equal(took(inHis, { at: 'mine' }), null);
  // On its way from Mine to Club, with another copy in Attic that stays: that one stays private.
  assert.equal(took(pulled([own, news, added('srvA')]), { at: 'club', queue: [through[0], through[3]] }), null);
});

test('…and what was only moved away and back here is no edit to it: a line that still says what the old copy said is left as it is there', () => {
  const there = madeThere();
  const [n, first, second] = [there.folders[0], ...there.blocks].map((r) => String(r.id));
  const old = copy('srvM', 'Here', { row: { deleted_at: 't3' } });
  const x = copy('', 'Here');
  // (Touched again by the move; and one line does say something else now.)
  const shows: typeof x = { ...x, folders: [{ ...x.folders[0], touched_at: 9 }], blocks: [{ ...x.blocks[0], edited_at: 9 }, { ...x.blocks[1], body: 'changed' }] };
  const whole = (['folders', 'blocks', 'schedules'] as const).flatMap((table) => shows[table].flatMap((row): Push[] => [
    { kind: 'tombstone', table, id: String(row.id), spaceId: 'mine', row: null }, { kind: 'whole', table, id: String(row.id), spaceId: 'mine', row }]));
  const r = aside(pulled([old, copy('srvY', 'Hers'), there]), { shows, at: 'mine', queue: whole });
  assert.equal(r.became.get('x'), n);
  // (With that one goes that the idea was touched, and not what it's called: this phone finds out by that if it's deleted.)
  assert.deepEqual(r.follow.map(({ push }) => [push.kind, push.id, push.table === 'folders' ? push.row : '']), [['patch', n, { touched_at: 9 }], ['tombstone', second, ''], ['whole', second, '']]);
  // With no edit at all, nothing goes.
  const same = { ...shows, blocks: x.blocks };
  const untouched = whole.map((p) => (p.row && p.table === 'blocks' ? { ...p, row: same.blocks.find((b) => b.id === p.id)! } : p) as Push);
  assert.deepEqual(aside(pulled([old, copy('srvY', 'Hers'), there]), { shows: same, at: 'mine', queue: untouched }).follow, []);
  assert.deepEqual([r.view.get('folders', n), r.view.get('blocks', first), r.view.get('blocks', second)?.body], [null, null, 'changed']);
  // A line that had been deleted there before that copy went, and has been put back here since, is one; not if it went with it,
  // or just after.
  const put = (deleted_at: string) => aside(pulled([{ ...old, blocks: [{ ...old.blocks[0], deleted_at }, old.blocks[1]] }, copy('srvY', 'Hers'), there]), { at: 'mine', queue: [{ kind: 'whole', table: 'blocks', id: 'a', spaceId: 'mine', row: x.blocks[0] }] });
  assert.deepEqual([put('t2'), put('t3'), put('t4')].map((p) => p.follow.map(({ push }) => push.id)), [[first], [], []]);
});

test('…but a line that’s live under the old copy, deleted by now, got there after that went: it goes to the new idea, once', () => {
  const there = madeThere();
  const n = String(there.folders[0].id);
  // This phone made the two and deleted the old copy, and heard neither that nor that what it sent next, a line and its time,
  // had got there. So both still wait.
  const x = copy('', 'Here');
  const shows: typeof x = {
    ...x, blocks: [...x.blocks, { ...x.blocks[1], id: 'c', body: 'new', position: 2 }],
    schedules: [...x.schedules, { ...x.schedules[0], id: 'wc', recur: 'once', days: '', date: '2026-12-14', block_id: 'c' }],
  };
  const queue = (['blocks', 'schedules'] as const).map((table): Push => ({ kind: 'whole', table, id: table === 'blocks' ? 'c' : 'wc', spaceId: 'mine', row: shows[table].at(-1)! }));
  const old = copy('srvM', 'Here', { row: { deleted_at: 't3' } });
  for (const table of ['blocks', 'schedules'] as const) old[table].push({ ...shows[table].at(-1)!, space_id: 'srvM', ...meta });
  const r = aside(pulled([old, copy('srvY', 'Hers'), there]), { shows, at: 'mine', queue });
  assert.deepEqual([r.became.get('x'), r.made], [n, []]);
  const c = String(r.lines.get('c'));
  assert.deepEqual(r.follow.map(({ push, to }) => [push.kind, push.table, push.table === 'blocks' ? push.id : push.row?.block_id, to]), [['whole', 'blocks', c, 'srvM'], ['whole', 'schedules', c, 'srvM']]);
  assert.deepEqual([r.view.get('blocks', c)?.body, r.view.get('blocks', c)?.folder_id], ['new', n]);
});

test('…and never one this phone has had, whatever has become of it since: that’s no news', () => {
  const there = madeThere();
  const n = String(there.folders[0].id);
  // The other one was put in Mine since, and that's what this phone shows. This pull has only the line that's new in it.
  const hers = copy('srvM', 'Hers', { folder: { live_since: 't4' } });
  const some = { ...hers, blocks: [{ ...hers.blocks[0], id: 'new' }], schedules: [], occurrences: [] };
  const AGAIN = {
    'moved': { folders: [{ ...there.folders[0], deleted_at: 't5' }, { ...there.folders[0], space_id: 'srvA', live_since: 't5' }] },
    'deleted, once more': { folders: [{ ...there.folders[0], deleted_at: 't5' }] },
    'had back': { folders: [{ ...there.folders[0], live_since: 't3' }] },
  };
  for (const [what, x] of Object.entries(AGAIN)) for (const full of [false, true]) {
    const p = pulled([some, went('srvY', 't4'), x]);
    const r = aside(p, { at: 'mine', full, had: [n], queue: [line('mine')] });
    assert.deepEqual([r.became.size, r.swapped.size, r.drop, r.shown.get('x')], [0, 0, [], { at: 'srvM', how: 'same' }], what);
    // To one that never had it, it's news.
    if (!full) assert.equal(aside(p, { at: 'mine', queue: [line('mine')] }).became.has('x'), true, what);
  }
});

test('…which it remembers: each one it hears of, live or deleted, or makes itself, and no other idea', () => {
  const there = madeThere();
  const n = String(there.folders[0].id);
  const hers = copy('srvY', 'Hers', { folder: { live_since: 't1' } });
  assert.deepEqual([...aside(pulled([hers, there]), { at: 'yard' }).had], [n]);
  assert.deepEqual([...aside(pulled([hers, { folders: there.folders.map((f) => ({ ...f, deleted_at: 't5' })) }]), { at: 'yard', full: true }).had], [n]);
  assert.deepEqual([...aside(pulled([hers]), { at: 'yard', had: [n] }).had], [n], 'it stays so');
  assert.deepEqual([...aside(pulled([hers]), { at: 'yard' }).had], []);
  // With sync off nothing is heard of a Space of their own: that comes with turning it on.
  assert.deepEqual([...aside(pulled([hers, there]), { at: 'yard', whole: false }).had], []);
  const own = aside(pulled([went('srvM'), hers]), { at: 'mine', draft: true });
  assert.deepEqual([own.made.length, [...own.had]], [1, own.made]);
});

test('…but only if it’s in a Space of theirs alone: anyone who shares the idea could make one with such an id', () => {
  for (const [where, { x, over }] of Object.entries(SINCE)) {
    const there = madeThere('srvM', 't1', { space_id: 'srvY' });
    for (const deleted_at of [null, 't5']) {
      const r = aside(pulled([...x, { ...there, folders: there.folders.map((f) => ({ ...f, deleted_at })) }], over), { at: 'mine', queue: [line('mine')] });
      assert.ok(r.follow.every(({ to }) => to !== 'srvY'), where);
      assert.ok(![...r.became.values()].includes(String(there.folders[0].id)), where);
    }
  }
  // The real one is deleted, and somebody has one with its id in Yard; or he moved it there himself: then it's that one, but
  // for what's unsent here, which stays private.
  const old = copy('srvM', 'Here', { row: { deleted_at: 't3' } });
  for (const [live_since, queue, became, says] of [['t9', [], false], ['t5', [], true], ['t5', [line('mine')], false], ['t5', [line('mine')], true, 'unsent']] as const) {
    const there = madeThere();
    if (says) there.blocks[0].body = says; // (unless that one says so already)
    const x = { ...there, blocks: there.blocks.map((b) => ({ ...b, space_id: 'srvY' })), folders: [{ ...there.folders[0], deleted_at: 't5' }, { ...there.folders[0], space_id: 'srvY', live_since }] };
    const shows = copy('', 'Here');
    if (queue.length) shows.blocks[0].body = 'unsent';
    const r = aside(pulled([old, copy('srvY', 'Hers'), x]), { at: 'mine', shows, queue: [...queue] });
    assert.deepEqual([r.follow.map((f) => f.to), r.became.get('x') === there.folders[0].id, r.made.length], [says ? ['srvY'] : [], became, became ? 0 : queue.length], `${live_since}, ${queue.length}, ${says}`);
  }
  // Nor is one that's known here to be in a shared Space, though it has the very id; also once she moves it to another
  // that's shared, or he does, with that still to send.
  const there = madeThere('srvM', 't1', { space_id: 'srvY' });
  const n = String(there.folders[0].id);
  const shows = copy('', 'Here');
  shows.folders.push(there.folders[0]);
  const club = { folders: [{ ...there.folders[0], deleted_at: 't3' }, { ...there.folders[0], space_id: 'srvC', live_since: 't3' }] };
  const moving: Push[] = [{ kind: 'tombstone', table: 'folders', id: n, spaceId: 'yard', row: null }, { kind: 'whole', table: 'folders', id: n, spaceId: 'club', row: there.folders[0] }];
  const [was] = madeThere().folders;
  const shares = { folders: [{ ...was, deleted_at: 't5' }, { ...was, space_id: 'srvY', live_since: 't5' }] };
  for (const [where, x, home, queue] of [['known', {}, 'yard', []], ['shared since', shares, 'mine', []], ['moved', club, 'yard', []], ['being moved', {}, 'club', moving]] as const) {
    for (const gone of [went('srvM'), old]) for (const edit of [[line('mine')], []]) { // (nor with nothing in it that hasn't synced)
      const r = aside(pulled([gone, copy('srvY', 'Hers'), x]), { shows, at: 'mine', homes: [[n, home]], queue: [...queue, ...edit] });
      assert.deepEqual([r.became.get('x') === n, r.made.length, r.follow.filter((f) => f.push.table === 'blocks')], [false, edit.length, []], where);
    }
  }
  // A line someone else has with the id of his isn't mixed with it.
  const hers = copy('', 'Here');
  hers.blocks.push({ ...hers.blocks[0], id: madeThere().blocks[0].id, folder_id: 'z', body: 'Olive’s', checked: 1 });
  const r = aside(pulled([...SINCE['still shared'].x, madeThere()]), { shows: hers, at: 'mine', queue: [line('mine')] });
  assert.deepEqual((({ folder_id, body, checked }) => [folder_id, body, checked])(r.view.get('blocks', String(there.blocks[0].id))!), [there.folders[0].id, 'Here: a', 0]);
});

test('…and only if this phone never had it, and its own version has gone since: else what’s here is what’s there', () => {
  const there = madeThere();
  const n = String(there.folders[0].id);
  const same = (r: ReturnType<typeof aside>, why: string) => assert.deepEqual([[...r.became], r.made, r.drop, r.follow], [[], [], [], []], why);
  // The shared one was put in Mine long ago, and that's what this phone shows; a pull brings both once more.
  const mine = (since: string) => copy('srvM', 'Hers', { folder: { live_since: since } });
  const shows = copy('', 'Hers');
  const known = copy('', 'Hers');
  known.folders.push(there.folders[0]);
  same(aside(pulled([mine('t4'), there]), { at: 'mine', shows: known, homes: [[n, 'mine']], queue: [line('mine')] }), 'it has it');
  const deletes: Push = { kind: 'tombstone', table: 'folders', id: n, spaceId: 'mine', row: null };
  same(aside(pulled([mine('t4'), there]), { at: 'mine', shows, homes: [[n, 'mine']], queue: [line('mine'), deletes] }), 'it’s deleted here, and that’s still to go');
  // It heard that was deleted; then another phone had it back.
  const back = { ...there, folders: there.folders.map((f) => ({ ...f, live_since: 't5' })) };
  same(aside(pulled([mine('t4'), back]), { at: 'mine', shows, queue: [line('mine')] }), 'back by an Undo');
  // …and moved this one, before or after that: it's followed.
  for (const at of ['t5', 't6', 't7']) {
    const r = aside(pulled([went('srvM', 't6', { live_since: 't4' }), copy('srvA', 'Hers', { folder: { live_since: 't6' } }), { folders: back.folders.map((f) => ({ ...f, live_since: at })) }]), { at: 'mine', shows, queue: [line('mine')] });
    assert.deepEqual([r.follow.map(({ push, to }) => [push.id, to]), r.made], [[['a', 'srvA']], []], at);
  }
  // …or deleted it, with a copy still shared: after which it can't have been made of this.
  const late = aside(pulled([went('srvM', 't6', { live_since: 't4' }), copy('srvY', 'Changed', { folder: { live_since: 't5' } }), { folders: back.folders.map((f) => ({ ...f, live_since: 't7' })) }]), { at: 'mine', shows, queue: [line('mine')] });
  assert.deepEqual([late.made.length, late.follow], [1, []]);
  // In a pull of everything, one that's deleted says nothing: that can be long ago.
  same(aside(pulled([mine('t4'), { folders: there.folders.map((f) => ({ ...f, deleted_at: 't3' })) }]), { at: 'mine', shows, full: true, queue: [line('mine')] }), 'long deleted');
  // A pull with nothing of the old one: it hasn't changed.
  same(aside(pulled([there]), { at: 'mine', shows, queue: [line('mine')] }), 'no news of it');
  // One that's somewhere else here, or shared, isn't what it was made of.
  same(aside(pulled([copy('srvY', 'Hers', { folder: { live_since: 't4' } }), there]), { at: 'yard', shows, queue: [line('yard')] }), 'a shared one');
});

test('…where that one is, or is going: this phone has it, and is moving it, with that still to send', () => {
  const there = madeThere();
  const n = String(there.folders[0].id);
  const shows = copy('', 'Here');
  shows.folders.push(there.folders[0]);
  const moving = (to: string): Push[] => [
    { kind: 'tombstone', table: 'folders', id: n, spaceId: 'mine', row: null }, { kind: 'whole', table: 'folders', id: n, spaceId: to, row: there.folders[0] },
  ];
  const p = pulled([went('srvM'), copy('srvY', 'Hers', { folder: { live_since: 't1' } })]);
  for (const [home, queue, to] of [['mine', [], 'srvM'], ['attic', moving('attic'), 'srvA']] as const) {
    const r = aside(p, { shows, at: 'mine', homes: [[n, home]], queue: [...queue, line('mine')] });
    assert.deepEqual([r.became.get('x'), r.made, r.follow.filter((f) => f.push.table === 'blocks').map((f) => [f.push.id, f.to])], [n, [], [[there.blocks[0].id, to]]], home);
  }
  // One they've put in a Space they share, here or on another phone, isn't where what they wrote in this one goes: it was
  // two ideas to them by then, and this is the one they kept. So also if that one's gone from this phone since.
  const shared = { folders: [{ ...there.folders[0], deleted_at: 't3' }, { ...there.folders[0], space_id: 'srvC', live_since: 't3' }] };
  for (const [where, home, queue, x, had] of [
    ['going there', 'club', moving('club'), {}, undefined], ['there', 'club', [], {}, undefined], ['put there elsewhere', 'mine', [], shared, undefined], ['had before', undefined, [], shared, [n]],
  ] as const) {
    const r = aside(pulled([p, x]), { shows: home ? shows : undefined, at: 'mine', homes: home ? [[n, home]] : [], queue: [...queue, line('mine')], had: had && [...had] });
    assert.deepEqual([r.made.length, r.became.get('x') === r.made[0], r.made[0] === n], [1, true, false], where);
    assert.deepEqual(r.follow.filter((f) => f.push.table === 'blocks'), [], where);
  }
});

test('…and a Space they share that they’ve just put this version in goes with it, but not one the other was in already', () => {
  const put: Push = { kind: 'whole', table: 'placements', id: 'x', spaceId: 'club', row: { folder_id: 'x' } };
  const p = pulled([went('srvM'), copy('srvY', 'Hers', { folder: { live_since: 't1' } }), madeThere()]);
  const lists = (queue: Push[], ...more: string[]) => aside(p, { at: 'mine', in: ['mine', ...more], queue: [line('mine'), ...queue] }).view.spacesOf('x');
  assert.deepEqual(lists([put], 'club'), []);
  assert.deepEqual(lists([], 'club'), ['club']);
  // Said again after a move of its own, that's only to show it's still there.
  assert.deepEqual(lists([{ ...put, row: { folder_id: 'x', restamp: 1 } } as Push], 'club'), ['club']);
  // The one the other is in now stays, too.
  assert.deepEqual(lists([{ ...put, spaceId: 'yard' }], 'yard'), ['yard']);
});

test('a Space of theirs that another phone deleted says nothing of what was in it: with someone else’s copy live, this one stays, as an idea of its own', () => {
  const without = (id: string) => { const p = pulled([]); return p.spaces.filter((s) => s.id !== id); };
  const makes = (at: string, copies: ReturnType<typeof copy>[], gone: string) => aside(pulled(copies, { spaces: without(gone) }), { at }).made.length;
  assert.equal(makes('mine', [copy('srvY', 'Hers')], 'srvM'), 1);
  // It's still there, and says nothing: what's shown is what this pull has.
  assert.equal(makes('mine', [copy('srvY', 'Hers')], 'none'), 0);
  // The other one is theirs too: those stay one. And what was in a Space they've left isn't theirs to keep like this.
  assert.equal(makes('mine', [copy('srvA', 'Another')], 'srvM'), 0);
  assert.equal(makes('yard', [copy('srvC', 'Another')], 'srvY'), 0);
});

test('…also when that version is being moved here, with that still to send: the new idea goes there, and nothing is said of the old id', () => {
  const push = (kind: 'whole' | 'tombstone', table: Push['table'], id: string, spaceId: string) => ({ kind, table, id, spaceId, row: kind === 'whole' ? (table === 'placements' ? { folder_id: id } : { ...(table === 'folders' ? copy('', 'Here').folders[0] : copy('', 'Here').blocks[0]), id }) : null }) as Push;
  const move = (to: string): Push[] => [
    push('tombstone', 'folders', 'x', 'mine'), push('tombstone', 'placements', 'x', 'mine'), push('tombstone', 'blocks', 'a', 'mine'), push('tombstone', 'blocks', 'b', 'mine'),
    push('whole', 'folders', 'x', to), push('whole', 'blocks', 'a', to), ...(to === UNSORTED ? [] : [push('whole', 'placements', 'x', to)]),
  ];
  for (const [where, { x, over }] of Object.entries(SINCE)) for (const [to, server] of [['attic', 'srvA'], ['yard', 'srvY'], [UNSORTED, 'srvU']] as const) for (const is of ['srvM', server]) {
    if (over || (is !== 'srvM' && to === 'yard')) continue; // (its own Space gone; or not theirs alone)
    const why = `${where}; to ${to}, it’s in ${is}`;
    const there = madeThere();
    const at = Object.fromEntries((['folders', 'blocks', 'schedules', 'occurrences'] as const).map((t) => [t, there[t].map((r) => ({ ...r, space_id: is }))]));
    const [n, a, b] = [there.folders[0].id, ...there.blocks.map((l) => l.id)].map(String);
    const shows = copy('', 'Here');
    shows.blocks.pop(); // (b is deleted here; the pull says whose it was)
    const links = to === UNSORTED ? [] : [to];
    const r = aside(pulled([...x, at, { blocks: [{ ...copy('srvM', 'Here').blocks[1], deleted_at: 't3' }] }], over), { shows, at: to, in: links, queue: move(to) });
    const left = is === 'srvM' ? ['tombstone folders n srvM', 'tombstone placements n srvM', 'tombstone blocks a srvM'] : [];
    const names = new Map([[n, 'n'], [a, 'a'], [b, 'b']]);
    assert.deepEqual(r.follow.map((f) => `${f.push.kind} ${f.push.table} ${names.get(f.push.id)} ${f.to}`),
      [...left, `tombstone blocks b ${is}`, `whole folders n ${server}`, `whole blocks a ${server}`, ...(links.length ? [`whole placements n ${server}`] : [])], why);
    assert.deepEqual([r.became.get('x'), r.made, r.drop.length, r.homes.get(n), r.homes.has('x'), r.view.spacesOf(n), r.view.spacesOf('x')], [n, [], move(to).length, to, false, links, []], why);
    assert.deepEqual(r.shown.get(n), { at: is, how: 'same' }, why); // (it's going there, and hasn't moved to where it is)
  }
  // Not to a Space that another phone has deleted: it would go with that. It stays where it is.
  const there = madeThere();
  const p = pulled([went('srvM'), copy('srvY', 'Hers', { folder: { live_since: 't1' } }), there]);
  const n = String(there.folders[0].id);
  const r = aside({ ...p, spaces: p.spaces.filter((s) => s.id !== 'srvA') }, { at: 'attic', queue: move('attic') });
  assert.deepEqual([r.became.get('x'), r.follow.filter((x) => x.push.table === 'folders').map((x) => [x.push.kind, x.to]).at(-1)], [n, ['whole', 'srvM']]);
  // (Nor does the other one, if that's in one of their own.)
  const both = aside(pulled([went('srvM'), copy('srvU', 'Hers', { folder: { live_since: 't1' } }), there], { spaces: p.spaces.filter((s) => s.id !== 'srvA') }), { at: 'attic', in: ['attic'], queue: move('attic') });
  assert.deepEqual([both.became.get('x'), both.drop.length, both.view.spacesOf('x')], [n, move('attic').length, []]);
  // To one the server doesn't have yet, it goes.
  const fresh = aside(p, { at: 'new here', queue: [move('attic')[0]] });
  assert.deepEqual([fresh.became.get('x'), fresh.homes.get(n), fresh.view.spacesOf(n)], [n, 'new here', ['new here']]);
});

test('…and not if it was there twice, in two Spaces of theirs, and the one here has gone', () => {
  const there = madeThere();
  const n = String(there.folders[0].id);
  const shows = copy('', 'Here');
  shows.folders.push(there.folders[0]);
  const twice = { folders: [{ ...there.folders[0], deleted_at: 't3' }, { ...there.folders[0], space_id: 'srvA', title: 'Another', live_since: 't2' }] };
  const r = aside(pulled([went('srvM'), copy('srvY', 'Hers', { folder: { live_since: 't1' } }), twice]), { shows, at: 'mine', homes: [[n, 'mine']], queue: [line('mine')] });
  assert.deepEqual([r.became.get('x') === n, r.follow], [false, []]);
  // Two of their own that say the same stay one, though a note is half written on it.
  const same = aside(pulled([went('srvM', 't3'), copy('srvA', 'Here')]), { at: 'mine', queue: [line('mine')], draft: true });
  assert.deepEqual([same.made, [...same.became]], [[], []]);
});

test('…and of what’s unsent about one Space, only the last: queued together, “in” would always win over “out”', () => {
  const there = madeThere();
  const n = String(there.folders[0].id);
  const put: Push = { kind: 'whole', table: 'placements', id: 'x', spaceId: 'club', row: { folder_id: 'x' } };
  const [out, again]: Push[] = [{ ...put, kind: 'tombstone', row: null }, { ...put, row: { folder_id: 'x', restamp: 1 } }];
  const parted = pulled([went('srvM'), copy('srvY', 'Hers', { folder: { live_since: 't1' } }), there]);
  const moved = pulled([went('srvC'), copy('srvA', 'Here', { folder: { live_since: 't2' } })]);
  for (const [queue, last] of [[[put, out], 'tombstone'], [[out, put], 'whole'], [[put, out, again], 'tombstone'], [[put, out, put], 'whole']] as const) {
    const said = (r: ReturnType<typeof aside>) => r.follow.filter((x) => x.push.table === 'placements').map(({ push, to }) => [push.id, push.kind, push.row?.restamp, to]);
    assert.deepEqual(said(aside(parted, { at: 'mine', queue: [...queue] })), [[n, last, undefined, 'srvC']]);
    // (One that moved: what's said of the Space it left goes with it only when it's deleted here.)
    const gone: Push = { kind: 'tombstone', table: 'folders', id: 'x', spaceId: 'club', row: null };
    assert.deepEqual(said(aside(moved, { at: 'club', deleted: true, queue: [...queue, gone] })), [['x', last, undefined, 'srvA']]);
  }
});

test('…of two made since, the one that was made of what’s here', () => {
  const [first, second] = [madeThere('srvM', 't1'), madeThere('srvM', 't5', { live_since: 't6' })];
  const goes = (...x: Partial<Pulled>[]) => aside(pulled([...x, first, second]), { at: 'mine', queue: [line('mine')] }).follow.map(({ push }) => push.id).join();
  const [one, two] = [first, second].map((x) => String(x.blocks[0].id));
  // Mine has had another copy since the first: this phone's version went before that.
  assert.equal(goes(went('srvM', 't7', { live_since: 't4' }), copy('srvY', 'Hers', { folder: { live_since: 't5' } })), one);
  // It's had the same one all along: the first was made before that, and only had back since.
  first.folders[0].live_since = 't5';
  assert.equal(goes(went('srvM', 't7', { live_since: 't4' }), copy('srvY', 'Hers', { folder: { live_since: 't5' } })), two);
});

test('…in a shared Space that stops being shared, with sync off: the one they made there themselves, not one a member made with its ids', () => {
  const off = { whole: false, going: new Set(['srvC']) };
  const both = [copy('srvC', 'Here'), copy('srvY', 'Hers')];
  const [{ make }] = split(pulled(both), off);
  const by = (who: string) => {
    const at = (t: string) => rowsOf(make, t).map((r) => ({ ...meta, live_since: 't2', ...r, created_by: who }) as Row);
    return { folders: at('folders'), blocks: at('blocks'), schedules: at('schedules'), occurrences: at('occurrences') };
  };
  const [mine, sams] = [by(ME), by('u-sam')];
  const n = String(mine.folders[0].id);
  // A second try sends nothing again of what this person made; what Sam made isn't it, so theirs is made besides.
  assert.deepEqual(split(pulled([...both, mine]), off)[0].make, []);
  const other = split(pulled([...both, sams]), off)[0].make;
  assert.deepEqual([rowsOf(other, 'folders').map((r) => [r.title, r.id === n]), rowsOf(other, 'blocks').length], [[['Here', false]], 2]);
  assert.deepEqual(rowsOf(split(pulled([...both, { ...mine, blocks: sams.blocks }]), off)[0].make, 'blocks').map((r) => r.id), mine.blocks.map((r) => r.id));
  // And on the phone that shows that copy.
  const on = (x: Partial<Pulled>) => aside(pulled([went('srvC'), copy('srvY', 'Hers'), x]), { at: 'club', in: ['club'], whole: false, queue: [line('club')] });
  assert.deepEqual([[...on(mine).became], on(mine).follow.map(({ to }) => to)], [[['x', n]], ['srvC']]);
  assert.deepEqual([[...on(sams).became.values()].includes(n), on(sams).follow, on(sams).made.length], [false, [], 1]);
});

test('…when somebody else’s idea has the id it would get, it gets another, the same on every phone, and is known by it', () => {
  const plain = madeThere();
  const taken = { ...plain, folders: plain.folders.map((f) => ({ ...f, space_id: 'srvY', title: 'Olive’s' })), blocks: plain.blocks.map((b) => ({ ...b, space_id: 'srvY' })) };
  const there = madeThere('srvM', 't1', {}, [taken]);
  const n = String(there.folders[0].id);
  assert.ok(n !== plain.folders[0].id && there.blocks.length === 2);
  assert.equal(String(madeThere('srvM', 't1', {}, [taken]).folders[0].id), n);
  for (const [where, { x, over }] of Object.entries(SINCE)) {
    if (over) continue;
    const r = aside(pulled([...x, taken, there]), { at: 'mine', queue: [line('mine')] });
    assert.deepEqual([[...r.became], r.follow.map(({ push, to }) => [push.id, to])], [[['x', n]], [[there.blocks[0].id, 'srvM']]], where);
  }
  // Hers has the very id of his, and is older: his is still known.
  const older = { folders: plain.folders.map((f) => ({ ...f, space_id: 'srvY', live_since: 't0' })) };
  assert.deepEqual(split(pulled([copy('srvM', 'Here'), copy('srvY', 'Hers'), plain, older]))[0].make, []);
  // A line of somebody else's with one of the new ids: his is made all the same.
  const theirs = { blocks: [{ ...plain.blocks[0], space_id: 'srvY', folder_id: 'z' }] };
  assert.equal(rowsOf(split(pulled([copy('srvM', 'Here'), copy('srvY', 'Hers'), theirs]))[0].make, 'blocks').length, 2);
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
  // Another that was made of it (another way, or elsewhere) and says the same is it, too, where that is.
  const HALF = 14;
  const tag = 'another0parted';
  const other = (of: string, space_id = 'srvA') => {
    const id = (x: unknown) => (typeof x === 'string' && x.length >= 2 * HALF ? `${x.slice(0, HALF)}${tag}${x.slice(2 * HALF)}` : x);
    const rows = (t: 'folders' | 'blocks' | 'schedules' | 'occurrences') => sent(of).there[t].map((r) => Object.fromEntries(Object.entries({ ...r, space_id }).map(([k, v]) => [k, k.endsWith('id') && k !== 'space_id' ? id(v) : v])) as Row);
    return { folders: rows('folders'), blocks: rows('blocks'), schedules: rows('schedules'), occurrences: rows('occurrences') };
  };
  const its = other('Here');
  const m = String(its.folders[0].id);
  assert.notEqual(m, n);
  const found = with_(its);
  assert.deepEqual([found.made, [...found.became], found.homes.has(m)], [[], [['x', m]], false]);
  assert.deepEqual(with_(other('There')).made, [n]); // it says something else
  assert.deepEqual(with_(other('Here', 'srvC')).made, [n]); // it's one he shares by now
  const strange = `${'z'.repeat(HALF)}${tag}`;
  const inIt = (rows: Row[]) => rows.map((r) => ({ ...r, folder_id: strange }));
  assert.deepEqual(with_({ folders: its.folders.map((r) => ({ ...r, id: strange })), blocks: inIt(its.blocks), schedules: inIt(its.schedules), occurrences: inIt(its.occurrences) }).made, [n]); // it's no version of this one
  const both = copy('', 'Here');
  both.folders.push({ ...its.folders[0] });
  assert.deepEqual(with_(its, both).made, [n]); // this phone has both: what he does with that one isn't meant for this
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
    // (Its id shows another copy from now on, so what Undo and the screen hold of this one goes, though the words are the same.)
    assert.deepEqual([same.made, same.view.spacesOf('x'), same.changes, [...same.swapped]], [[], ['home'], [], ['x']], String(whole));
  }
  // With sync off, what was still to go to a Space of their own isn't sent now, nor does it follow the idea anywhere.
  const off = aside(pulled([copy('srvY', 'Here')]), { at: 'mine', whole: false, queue: [line('mine'), { kind: 'patch', table: 'blocks', id: 'z', spaceId: 'yard', row: { folder_id: 'z' } }] });
  assert.deepEqual([off.drop, off.follow, off.made, off.queue.map((q) => q.spaceId)], [[1], [], [], ['yard']]);
  // One in none of theirs that's already in a Space that syncs is that one.
  assert.deepEqual(aside(pulled([copy('srvY', 'Hers')]), { in: ['yard'] }).made, []);
  // …but not if it lives in one that doesn't, and this phone only lists it there too: that Space never had it from here.
  const listed = aside(pulled([copy('srvY', 'Hers')]), { at: 'here only', in: ['yard'], queue: [line('here only')] });
  assert.deepEqual([listed.made.length, listed.follow, listed.view.childrenOf(listed.made[0]).length], [1, [], 4]);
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
  // Till it's sent it's the copy that's still there, news of that or not; unless all this pull has is one where it's going.
  const toClub: Push[] = [queue[0], { kind: 'whole', table: 'folders', id: 'x', spaceId: 'club', row: { id: 'x' } }];
  const shown = (...has: ReturnType<typeof copy>[]) => aside(pulled(has), { at: 'club', queue: toClub }).shown.get('x')?.at;
  assert.deepEqual([shown(copy('srvY', 'Here')), shown(copy('srvY', 'Here'), copy('srvC', 'Here')), shown(copy('srvC', 'Here'))], ['srvY', 'srvY', 'srvC']);
});

test('…but not one to a Space of their own that another phone has deleted, which has shared the idea: what’s here is one of its own then, and the other is as it is there', () => {
  const to = (space: string, title = 'Here'): Push[] => [
    { kind: 'tombstone', table: 'folders', id: 'x', spaceId: 'mine', row: null }, { kind: 'whole', table: 'folders', id: 'x', spaceId: space, row: { id: 'x' } },
    ...(title === 'Here' ? [] : [{ kind: 'patch', table: 'folders', id: 'x', spaceId: space, row: { title } } as Push])];
  const without = (server: string) => ({ spaces: pulled([]).spaces.filter((s) => s.id !== server) });
  const run = (title: string, space = 'attic', gone = 'srvA', there = copy('srvY', 'Here', { folder: { live_since: 't2' } })) => {
    const [shows, queue] = [copy('', 'Here', { folder: { title } }), to(space, title)];
    return { queue, r: aside(pulled([went('srvM'), there], without(gone)), { shows, at: space, queue }) };
  };
  const { queue, r } = run('Changed here');
  assert.deepEqual([r.made.length, r.view.get('folders', r.made[0])?.title, r.view.childrenOf(r.made[0]).length, r.view.spacesOf(r.made[0])], [1, 'Changed here', 4, ['attic']]); // (the pull takes Attic away after this)
  assert.deepEqual([r.shown.get('x')?.at, r.drop.length, r.follow], ['srvY', queue.length, []]);
  // Nothing changed here: there's nothing to keep, and it's no other idea.
  assert.deepEqual(run('Here').r.made, []);
  // It stands if that Space is still there, or was one they share, or the idea is only in another of their own by now.
  for (const [space, gone, there] of [['attic', 'none'], ['club', 'srvC'], ['attic', 'srvA', copy('srvU', 'Here', { folder: { live_since: 't2' } })]] as const) {
    const stands = run('Changed here', space, gone, there).r;
    assert.deepEqual([stands.made, stands.drop, stands.shown.get('x')?.how], [[], [], 'same'], `${space}, without ${gone}`);
  }
});

test('what can’t be sent any more, with sync off elsewhere, still counts as this phone’s: a pull puts nothing over it, unless the id shows another copy', () => {
  const off = { spaces: pulled([]).spaces.filter((s) => !s.unsorted) };
  const queue = [line('mine')];
  const mine = aside(pulled([copy('srvM', 'Here')], off), { at: 'mine', queue });
  assert.deepEqual([mine.drop, mine.follow, mine.queue.map((p) => p.id)], [[1], [], ['a']]);
  const hers = aside(pulled([went('srvM'), copy('srvY', 'Hers')], off), { at: 'mine', queue });
  assert.deepEqual([hers.drop, hers.follow, hers.queue, hers.became.size], [[1], [], [], 1]);
  // They've put their own version in Yard on the other phone. It's that one here too, unless there's more in this one:
  // then all of it stays, as another, and none of it goes to Yard.
  const there = madeThere('srvM', 't1', { space_id: 'srvY', created_by: ME });
  const n = String(there.folders[0].id);
  const p = pulled([copy('srvY', 'Hers'), there], { spaces: off.spaces.filter((s) => !s.personal) });
  const [as, more] = [[], queue].map((q) => aside(p, { at: 'mine', queue: q }));
  assert.deepEqual([as.became.get('x'), as.made, as.follow], [n, [], []]);
  assert.deepEqual([more.became.get('x') === n, more.made.length, more.follow, more.view.childrenOf(more.made[0]).length], [false, 1, [], 4]);
});
