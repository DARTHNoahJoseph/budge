import test from 'node:test';
import assert from 'node:assert/strict';
import { changedFields, homeSpace, inOrder, outgoing, placementsFor, rehome, serverRow, UNSORTED, type Push, type View } from './outgoing';
import type { Row, Table } from '../../data/rows';

/** A tiny phone: rows by table, and folder → Spaces. */
function view(rows: Partial<Record<Table, Row[]>>, folderSpaces: Record<string, string[]>): View {
  return {
    get: (t, id) => rows[t]?.find((r) => r.id === id) ?? null,
    spacesOf: (f) => folderSpaces[f] ?? [],
    childrenOf: (f) =>
      (['blocks', 'schedules', 'occurrences'] as const).flatMap((t) => (rows[t] ?? []).filter((r) => r.folder_id === f).map((row) => ({ table: t, row }))),
  };
}
const folder = (id: string, over: Row = {}): Row => ({ id, title: id, pinned: 0, pin_order: null, created_at: 1, touched_at: 1, deleted_at: null, ...over });
const block = (id: string, folder_id: string, over: Row = {}): Row => ({ id, folder_id, kind: 'check', body: id, checked: 0, position: 1, ...over });
// Phone ids → server ids. Note the orders differ: 'home' < 'trip' on the phone, but trip's server id sorts first.
const shared = new Map([['home', 'srv-b'], ['trip', 'srv-a']]);
const kinds = (ps: { kind: string; table: string; id: string; spaceId: string }[]) => ps.map((p) => `${p.kind} ${p.table}:${p.id}@${p.spaceId}`);

test('a folder lives in its shared Space with the lowest server id (every phone agrees); private Spaces don’t count', () => {
  assert.equal(homeSpace(['work', 'home', 'trip'], shared), 'trip');
  assert.equal(homeSpace(['work'], shared), null);
});

test('personal columns never leave the phone; an occurrence whose schedule isn’t here loses the link', () => {
  assert.deepEqual(serverRow('folders', folder('f1', { pinned: 1, pin_order: 3 })), { id: 'f1', title: 'f1', created_at: 1, touched_at: 1 });
  assert.deepEqual(serverRow('spaces', { id: 'home', name: 'Home', color: 'teal', position: 2, symbol: null }), { name: 'Home', color: 'teal', symbol: null });
  const v = view({}, {});
  assert.equal(serverRow('occurrences', { id: 'o1', folder_id: 'f1', schedule_id: 'gone' }, v).schedule_id, null);
  assert.deepEqual(changedFields({ a: 1, b: 2 }, { a: 1, b: 3 }), { b: 3 });
});

test('editing a shared line sends only what changed; a private folder sends nothing', () => {
  const before = view({ folders: [folder('f1'), folder('p1')], blocks: [block('b1', 'f1'), block('b2', 'p1')] }, { f1: ['home'], p1: ['work'] });
  const after = view({ folders: [folder('f1'), folder('p1')], blocks: [block('b1', 'f1', { body: 'Oat milk' }), block('b2', 'p1', { body: 'secret' })] }, { f1: ['home'], p1: ['work'] });
  assert.deepEqual(outgoing([{ table: 'blocks', key: 'b1' }, { table: 'blocks', key: 'b2' }], before, after, shared), [
    { kind: 'patch', table: 'blocks', id: 'b1', spaceId: 'home', row: { body: 'Oat milk' } },
  ]);
});

test('a touched folder sends just its touched time — never its (maybe old) title', () => {
  const before = view({ folders: [folder('f1', { title: 'Old title here' })] }, { f1: ['home'] });
  const after = view({ folders: [folder('f1', { title: 'Old title here', touched_at: 9 })] }, { f1: ['home'] });
  assert.deepEqual(outgoing([{ table: 'folders', key: 'f1' }], before, after, shared).map((p) => p.row), [{ touched_at: 9 }]);
});

test('pinning, and moving a Space in the bar, send nothing', () => {
  const sp = (position: number): Row => ({ id: 'home', name: 'Home', color: 'teal', position, symbol: null });
  const before = view({ folders: [folder('f1')], spaces: [sp(1)] }, { f1: ['home'] });
  const after = view({ folders: [folder('f1', { pinned: 1, pin_order: 5 })], spaces: [sp(4)] }, { f1: ['home'] });
  assert.deepEqual(outgoing([{ table: 'folders', key: 'f1' }, { table: 'spaces', key: 'home' }], before, after, shared), []);
});

test('a new line is sent whole; a deleted one as a tombstone', () => {
  const none = view({ folders: [folder('f1')] }, { f1: ['home'] });
  const one = view({ folders: [folder('f1')], blocks: [block('b1', 'f1')] }, { f1: ['home'] });
  assert.deepEqual(kinds(outgoing([{ table: 'blocks', key: 'b1' }], none, one, shared)), ['whole blocks:b1@home']);
  assert.deepEqual(kinds(outgoing([{ table: 'blocks', key: 'b1' }], one, none, shared)), ['tombstone blocks:b1@home']);
});

test('deleting a shared folder with its lines tombstones each where it was', () => {
  const before = view({ folders: [folder('f1')], blocks: [block('b1', 'f1')] }, { f1: ['home'] });
  const out = outgoing([{ table: 'folders', key: 'f1' }, { table: 'blocks', key: 'b1' }, { table: 'folder_spaces', key: 'f1\u0000home' }], before, view({}, {}), shared);
  assert.deepEqual(kinds(out), ['tombstone folders:f1@home', 'tombstone blocks:b1@home']);
});

test('putting a folder into a shared Space sends it whole with everything in it', () => {
  const rows = { folders: [folder('f1')], blocks: [block('b1', 'f1')], schedules: [{ id: 's1', folder_id: 'f1', recur: 'weekly' }] };
  const out = outgoing([{ table: 'folder_spaces', key: 'f1\u0000home' }], view(rows, { f1: ['work'] }), view(rows, { f1: ['work', 'home'] }), shared);
  assert.deepEqual(kinds(out), ['whole folders:f1@home', 'whole blocks:b1@home', 'whole schedules:s1@home']);
});

test('moving a folder from one shared Space to another: gone from the first, whole in the second', () => {
  const rows = { folders: [folder('f1')] };
  const out = outgoing([{ table: 'folder_spaces', key: 'f1\u0000home' }, { table: 'folder_spaces', key: 'f1\u0000trip' }], view(rows, { f1: ['home'] }), view(rows, { f1: ['trip'] }), shared);
  assert.deepEqual(kinds(out), ['tombstone folders:f1@home', 'whole folders:f1@trip']);
});

test('taking a folder out of its only shared Space removes it for everyone else', () => {
  const rows = { folders: [folder('f1')] };
  assert.deepEqual(kinds(outgoing([{ table: 'folder_spaces', key: 'f1\u0000home' }], view(rows, { f1: ['home', 'work'] }), view(rows, { f1: ['work'] }), shared)), ['tombstone folders:f1@home']);
});

test('adding a folder to another shared Space that sorts after its home doesn’t move it', () => {
  const rows = { folders: [folder('f1')] };
  assert.deepEqual(outgoing([{ table: 'folder_spaces', key: 'f1\u0000home' }], view(rows, { f1: ['trip'] }), view(rows, { f1: ['trip', 'home'] }), shared), []);
});

test('a shared Space’s rename is sent as just the name; a private one’s stays here', () => {
  const sp = (id: string, name: string): Row => ({ id, name, color: 'teal', position: 1, symbol: null });
  const out = outgoing([{ table: 'spaces', key: 'home' }, { table: 'spaces', key: 'work' }], view({ spaces: [sp('home', 'Home'), sp('work', 'Work')] }, {}), view({ spaces: [sp('home', 'Our home'), sp('work', 'Job')] }, {}), shared);
  assert.deepEqual(out, [{ kind: 'patch', table: 'spaces', id: 'home', spaceId: 'home', row: { name: 'Our home' } }]);
});

// --- whole-Budge sync: personal Spaces, the unsorted home, placements ---
const on = new Map([['p', 'a1'], ['s', 'b9'], ['t', 'a0'], [UNSORTED, 'u1']]);
const personal = new Set(['p']);
const fs = (f: string, s: string) => ({ table: 'folder_spaces' as const, key: `${f}\u0000${s}` });

test('homes: a shared Space beats a personal one; sticky personal gives way; sticky between shared holds', () => {
  const m = new Map([['p', 'a1'], ['s', 'b9']]);
  assert.equal(homeSpace(['p', 's'], m, null, new Set(['p'])), 's');
  assert.equal(homeSpace(['p', 's'], m, 'p', new Set(['p'])), 's');
  assert.equal(homeSpace(['p'], m, 'p', new Set(['p'])), 'p');
  assert.equal(homeSpace(['s', 't'], new Map([['s', 'b9'], ['t', 'a1']]), 's', new Set()), 's');
  assert.equal(homeSpace(['s', 'p'], m, 's', new Set(['p'])), 's');
});

test('homes: unsorted when in no Space and the feature is on; null otherwise', () => {
  assert.equal(homeSpace([], new Map([[UNSORTED, 'u1']]), null, new Set([UNSORTED])), UNSORTED);
  assert.equal(homeSpace([], new Map()), null);
  assert.equal(homeSpace(['work'], new Map([[UNSORTED, 'u1']])), UNSORTED);
});

test('adding an idea in no Space to a personal Space: gone from unsorted, whole in it, one placement', () => {
  const rows = { folders: [folder('f1')] };
  const out = outgoing([fs('f1', 'p')], view(rows, {}), view(rows, { f1: ['p'] }), on, new Map(), personal);
  assert.deepEqual(out, [
    { kind: 'tombstone', table: 'folders', id: 'f1', spaceId: UNSORTED, row: null },
    { kind: 'whole', table: 'folders', id: 'f1', spaceId: 'p', row: serverRow('folders', folder('f1')) },
    { kind: 'whole', table: 'placements', id: 'f1', spaceId: 'p', row: { folder_id: 'f1' } },
  ]);
});

test('removing it from the Space: a placement tombstone, and the folder moves back to unsorted', () => {
  const rows = { folders: [folder('f1')] };
  const out = outgoing([fs('f1', 'p')], view(rows, { f1: ['p'] }), view(rows, {}), on, new Map(), personal);
  assert.deepEqual(out, [
    { kind: 'tombstone', table: 'folders', id: 'f1', spaceId: 'p', row: null },
    { kind: 'whole', table: 'folders', id: 'f1', spaceId: UNSORTED, row: serverRow('folders', folder('f1')) },
    { kind: 'tombstone', table: 'placements', id: 'f1', spaceId: 'p', row: null },
  ]);
});

test('adding to a shared Space: the personal home gives way, and a placement is written', () => {
  const rows = { folders: [folder('f1')] };
  const out = outgoing([fs('f1', 't')], view(rows, { f1: ['p'] }), view(rows, { f1: ['p', 't'] }), on, new Map([['f1', 'p']]), personal);
  // a personal home gives way to the shared Space: moves there (still in p: your placement there goes again)
  assert.deepEqual(kinds(out), ['tombstone folders:f1@p', 'whole placements:f1@p', 'whole folders:f1@t', 'whole placements:f1@t']);
});

test('with this off (no unsorted), the same change is exactly today’s output and has no placements', () => {
  const rows = { folders: [folder('f1')] };
  const off = new Map([['p', 'a1']]);
  const out = outgoing([fs('f1', 'p')], view(rows, {}), view(rows, { f1: ['p'] }), off);
  assert.deepEqual(out, [{ kind: 'whole', table: 'folders', id: 'f1', spaceId: 'p', row: serverRow('folders', folder('f1')) }]);
});

test('placementsFor: one whole placement per link, for an idea in both Spaces', () => {
  const v = { ...view({ folders: [folder('f1')] }, { f1: ['p', 'q'] }), foldersIn: (s: string) => (['p', 'q'].includes(s) ? ['f1'] : []) };
  assert.deepEqual(placementsFor(v, ['p', 'q']), [
    { kind: 'whole', table: 'placements', id: 'f1', spaceId: 'p', row: { folder_id: 'f1' } },
    { kind: 'whole', table: 'placements', id: 'f1', spaceId: 'q', row: { folder_id: 'f1' } },
  ]);
});

test('rehome passes personal through', () => {
  const rows = { folders: [folder('f1')] };
  const v = view(rows, { f1: ['p', 's'] });
  const was = new Map([['p', 'a1']]);
  const now = new Map([['p', 'a1'], ['s', 'b9']]);
  assert.deepEqual(kinds(rehome(v, ['f1'], was, now, new Map([['f1', 'p']]), personal)), ['tombstone folders:f1@p', 'whole folders:f1@s']);
});

test('rehome: a Space that stops being personal (same server id) takes its ideas home from a personal one', () => {
  const rows = { folders: [folder('f1')], blocks: [block('b1', 'f1')] };
  const v = view(rows, { f1: ['p', 'q'] });
  const m = new Map([['p', 'a1'], ['q', 'a2'], [UNSORTED, 'u1']]);
  const homes = new Map([['f1', 'p']]);
  // q is shared now (it was personal): the idea leaves p for q, with its lines (still in p: its placement goes again).
  assert.deepEqual(kinds(rehome(v, ['f1'], m, m, homes, new Set(['p', UNSORTED]), new Set(['p', 'q', UNSORTED]))), [
    'tombstone folders:f1@p',
    'tombstone blocks:b1@p',
    'whole placements:f1@p',
    'whole folders:f1@q',
    'whole blocks:b1@q',
  ]);
  // q goes back to personal: the idea stays where it lives (a sticky personal home holds).
  assert.deepEqual(rehome(v, ['f1'], m, m, new Map([['f1', 'q']]), new Set(['p', 'q', UNSORTED]), new Set(['p', UNSORTED])), []);
  // Without the earlier set, the flag change can't be seen: nothing (as before).
  assert.deepEqual(rehome(v, ['f1'], m, m, homes, new Set(['p', UNSORTED])), []);
});

test('a move tombstones the lines left in the old home too (outgoing and rehome)', () => {
  const rows = { folders: [folder('f1')], blocks: [block('b1', 'f1')] };
  const out = outgoing([fs('f1', 'home'), fs('f1', 'trip')], view(rows, { f1: ['home'] }), view(rows, { f1: ['trip'] }), shared);
  assert.deepEqual(kinds(out), ['tombstone folders:f1@home', 'tombstone blocks:b1@home', 'whole folders:f1@trip', 'whole blocks:b1@trip']);
  const re = rehome(view(rows, { f1: ['p', 's'] }), ['f1'], new Map([['p', 'a1']]), new Map([['p', 'a1'], ['s', 'b9']]), new Map([['f1', 'p']]), personal);
  assert.deepEqual(kinds(re), ['tombstone folders:f1@p', 'tombstone blocks:b1@p', 'whole folders:f1@s', 'whole blocks:b1@s']);
  // Into a Space from unsorted, too.
  const fromNone = outgoing([fs('f1', 'p')], view(rows, {}), view(rows, { f1: ['p'] }), on, new Map(), personal);
  assert.deepEqual(kinds(fromNone).slice(0, 2), [`tombstone folders:f1@${UNSORTED}`, `tombstone blocks:b1@${UNSORTED}`]);
});

test('homes: your own home (personal, or unsorted) holds against a shared Space — unless you just put the idea there, or shared it', () => {
  const m = new Map([['p', 'a1'], ['q', 'a2'], ['s', 'b9'], [UNSORTED, 'u1']]);
  const mine = new Set(['p', 'q']);
  // Without `joined`: as before (gives way).
  assert.equal(homeSpace(['p', 's'], m, 'p', mine), 's');
  assert.equal(homeSpace(['s'], m, UNSORTED, mine), 's');
  // Nothing just put in a shared Space: it holds.
  assert.equal(homeSpace(['p', 's'], m, 'p', mine, new Set()), 'p');
  assert.equal(homeSpace(['s'], m, UNSORTED, mine, new Set()), UNSORTED);
  // Just put in, or just shared: it goes there.
  assert.equal(homeSpace(['p', 's'], m, 'p', mine, new Set(['s'])), 's');
  assert.equal(homeSpace(['s'], m, UNSORTED, mine, new Set(['s'])), 's');
  // Out of its own Space: another of yours, else unsorted — never the shared one.
  assert.equal(homeSpace(['q', 's'], m, 'p', mine, new Set()), 'q');
  assert.equal(homeSpace(['s'], m, 'p', mine, new Set()), UNSORTED);
  // From unsorted into a Space of yours: there. A shared home is as before.
  assert.equal(homeSpace(['p', 's'], m, UNSORTED, mine, new Set(['p'])), 'p');
  assert.equal(homeSpace(['p', 's'], m, 's', mine, new Set()), 's');
});

test('an idea whose own home holds against a shared Space: edits go there; put into another shared Space, it moves there', () => {
  const homes = new Map([['f1', 'p']]);
  const rows = { folders: [folder('f1')], blocks: [block('b1', 'f1')] };
  const edited = { folders: [folder('f1')], blocks: [block('b1', 'f1', { body: 'new' })] };
  assert.deepEqual(kinds(outgoing([{ table: 'blocks', key: 'b1' }], view(rows, { f1: ['p', 's'] }), view(edited, { f1: ['p', 's'] }), on, homes, personal)), ['patch blocks:b1@p']);
  // Taken out of the shared Space: just the placement.
  assert.deepEqual(kinds(outgoing([fs('f1', 's')], view(rows, { f1: ['p', 's'] }), view(rows, { f1: ['p'] }), on, homes, personal)), ['tombstone placements:f1@s']);
  // Put into another shared Space: it moves there (gone from p, with its line; still in p, so its placement goes again).
  assert.deepEqual(kinds(outgoing([fs('f1', 't')], view(rows, { f1: ['p', 's'] }), view(rows, { f1: ['p', 's', 't'] }), on, homes, personal)), [
    'tombstone folders:f1@p', 'tombstone blocks:b1@p', 'whole placements:f1@p', 'whole folders:f1@t', 'whole blocks:b1@t', 'whole placements:f1@t',
  ]);
  // A sync that changes nothing about its Spaces leaves it; a Space of it becoming shared takes it there.
  assert.deepEqual(rehome(view(rows, { f1: ['p', 's'] }), ['f1'], on, on, homes, personal), []);
  const q = new Map([...on, ['q', 'a5']]);
  assert.deepEqual(kinds(rehome(view(rows, { f1: ['p', 'q'] }), ['f1'], q, q, homes, personal, new Set(['p', 'q']))), [
    'tombstone folders:f1@p', 'tombstone blocks:b1@p', 'whole placements:f1@p', 'whole folders:f1@q', 'whole blocks:b1@q',
  ]);
});

test('an idea deleted and had back goes where it lived, in all its Spaces: a shared one it was in too doesn’t get what’s private', () => {
  const rows = { folders: [folder('f1')], blocks: [block('b1', 'f1')] };
  const [there, gone] = [view(rows, { f1: ['p', 's'] }), view({}, {})];
  const back = [{ table: 'folders' as const, key: 'f1' }, { table: 'blocks' as const, key: 'b1' }, fs('f1', 'p'), fs('f1', 's')];
  const had = (home: string, after = there) => kinds(outgoing(back, gone, after, on, new Map([['f1', home]]), personal)).filter((k) => k.startsWith('whole folders') || k.startsWith('whole blocks'));
  assert.deepEqual(had('p'), ['whole folders:f1@p', 'whole blocks:b1@p']);
  assert.deepEqual(had(UNSORTED, view(rows, { f1: ['s'] })), [`whole folders:f1@${UNSORTED}`, `whole blocks:b1@${UNSORTED}`]);
  assert.deepEqual(had('s'), ['whole folders:f1@s', 'whole blocks:b1@s']);
  // It isn't in that Space any more: another of theirs, or none; never the shared one.
  assert.deepEqual(had('p', view(rows, { f1: ['s'] })), [`whole folders:f1@${UNSORTED}`, `whole blocks:b1@${UNSORTED}`]);
  // One that's only put in a shared Space goes there, as ever; and so does a new one that's made in both.
  const made = kinds(outgoing(back, gone, there, on, new Map(), personal)).filter((k) => k.startsWith('whole folders'));
  assert.deepEqual(made, ['whole folders:f1@s']);
});

test('moving between unsorted and a Space carries the lines (and a time), both ways', () => {
  const rows = { folders: [folder('f1')], blocks: [block('b1', 'f1')], schedules: [{ id: 's1', folder_id: 'f1', recur: 'weekly' }] };
  const into = outgoing([fs('f1', 'p')], view(rows, {}), view(rows, { f1: ['p'] }), on, new Map([['f1', UNSORTED]]), personal);
  assert.deepEqual(kinds(into), [
    `tombstone folders:f1@${UNSORTED}`, `tombstone blocks:b1@${UNSORTED}`, `tombstone schedules:s1@${UNSORTED}`,
    'whole folders:f1@p', 'whole blocks:b1@p', 'whole schedules:s1@p', 'whole placements:f1@p',
  ]);
  const out = outgoing([fs('f1', 'p')], view(rows, { f1: ['p'] }), view(rows, {}), on, new Map([['f1', 'p']]), personal);
  assert.deepEqual(kinds(out), [
    'tombstone folders:f1@p', 'tombstone blocks:b1@p', 'tombstone schedules:s1@p',
    `whole folders:f1@${UNSORTED}`, `whole blocks:b1@${UNSORTED}`, `whole schedules:s1@${UNSORTED}`, 'tombstone placements:f1@p',
  ]);
});

test('leaving its shared home while staying in a personal Space: the idea and its lines move there, never to unsorted', () => {
  const rows = { folders: [folder('f1')], blocks: [block('b1', 'f1')] };
  const out = outgoing([fs('f1', 't')], view(rows, { f1: ['p', 't'] }), view(rows, { f1: ['p'] }), on, new Map([['f1', 't']]), personal);
  assert.deepEqual(kinds(out), [
    'tombstone folders:f1@t', 'tombstone blocks:b1@t', 'whole folders:f1@p', 'whole blocks:b1@p', 'tombstone placements:f1@t',
  ]);
});

// When an idea's home moves and its row there is tombstoned, your other phones read that tombstone as the idea leaving
// the Space — unless your placement there arrives with it. Where the idea stays, the same writes re-send it.
test('a home moving into a shared Space re-sends your placement where the idea stays', () => {
  const rows = { folders: [folder('f1')], blocks: [block('b1', 'f1')] };
  // Whole on, f1 in your personal p (its home); you add it to s, shared: its home moves to s, and it stays in p.
  const added = kinds(outgoing([fs('f1', 's')], view(rows, { f1: ['p'] }), view(rows, { f1: ['p', 's'] }), on, new Map([['f1', 'p']]), personal));
  assert.ok(added.includes('tombstone folders:f1@p'));
  assert.ok(added.includes('whole folders:f1@s'));
  assert.ok(added.includes('whole placements:f1@p'), 'your placement in p, sent again');
  assert.ok(added.includes('whole placements:f1@s'));
  assert.ok(!added.includes('tombstone placements:f1@p'));
  // Moved, not added (it leaves p at the same time): only the tombstone of its placement there.
  const moved = kinds(outgoing([fs('f1', 'p'), fs('f1', 's')], view(rows, { f1: ['p'] }), view(rows, { f1: ['s'] }), on, new Map([['f1', 'p']]), personal));
  assert.ok(moved.includes('tombstone folders:f1@p'));
  assert.ok(moved.includes('tombstone placements:f1@p'));
  assert.ok(!moved.includes('whole placements:f1@p'));
  // A home in a Space shared with others that gives way (no home on record, and the new Space's server id sorts
  // first): your placement there is sent again too — with whole off, there are no placements at all.
  const toTrip = (m: Map<string, string>) =>
    kinds(outgoing([fs('f1', 'trip')], view(rows, { f1: ['home'] }), view(rows, { f1: ['home', 'trip'] }), m));
  assert.deepEqual(toTrip(shared), ['tombstone folders:f1@home', 'tombstone blocks:b1@home', 'whole folders:f1@trip', 'whole blocks:b1@trip']);
  assert.ok(toTrip(new Map([...shared, [UNSORTED, 'u1']])).includes('whole placements:f1@home'));
  // Out of unsorted there's nothing to send again (it has no placements).
  const fromNone = kinds(outgoing([fs('f1', 's')], view(rows, {}), view(rows, { f1: ['s'] }), on, new Map([['f1', UNSORTED]]), personal));
  assert.ok(fromNone.includes(`tombstone folders:f1@${UNSORTED}`));
  assert.deepEqual(fromNone.filter((k) => k.includes('placements')), ['whole placements:f1@s']);
});

test('rehome: a home moving to a Space just shared re-sends your placement where the idea stays', () => {
  const rows = { folders: [folder('f1')], blocks: [block('b1', 'f1')] };
  const m = new Map([['p', 'a1'], ['q', 'a2'], [UNSORTED, 'u1']]);
  // q is shared now (it was personal): f1 leaves p for q, and it's still in p.
  const out = kinds(rehome(view(rows, { f1: ['p', 'q'] }), ['f1'], m, m, new Map([['f1', 'p']]), new Set(['p', UNSORTED]), new Set(['p', 'q', UNSORTED])));
  assert.ok(out.includes('tombstone folders:f1@p'));
  assert.ok(out.includes('whole folders:f1@q'));
  assert.ok(out.includes('whole placements:f1@p'));
  // With whole off, none.
  const off = kinds(rehome(view(rows, { f1: ['p', 's'] }), ['f1'], new Map([['p', 'a1']]), new Map([['p', 'a1'], ['s', 'b9']]), new Map([['f1', 'p']]), personal));
  assert.deepEqual(off.filter((k) => k.includes('placements')), []);
  // From unsorted (q just shared, not synced before), none.
  const fromNone = kinds(rehome(view(rows, { f1: ['q'] }), ['f1'], new Map([['p', 'a1'], [UNSORTED, 'u1']]), m, new Map([['f1', UNSORTED]]), new Set(['p', UNSORTED])));
  assert.ok(fromNone.includes(`tombstone folders:f1@${UNSORTED}`));
  assert.deepEqual(fromNone.filter((k) => k.includes('placements')), []);
});

// The placement sent again with a move only re-stamps your placement there: sent late (after you took the idea out of
// that Space on another phone), it must never bring the link back. A placement for a link you make is a real one.
test('the placement sent again with a move is a re-stamp; one for a new link isn’t', () => {
  const rows = { folders: [folder('f1')] };
  const out = outgoing([fs('f1', 's')], view(rows, { f1: ['p'] }), view(rows, { f1: ['p', 's'] }), on, new Map([['f1', 'p']]), personal);
  assert.deepEqual(out.filter((p) => p.table === 'placements'), [
    { kind: 'whole', table: 'placements', id: 'f1', spaceId: 'p', row: { folder_id: 'f1', restamp: 1 } },
    { kind: 'whole', table: 'placements', id: 'f1', spaceId: 's', row: { folder_id: 'f1' } },
  ]);
  const m = new Map([['p', 'a1'], ['q', 'a2'], [UNSORTED, 'u1']]);
  const re = rehome(view(rows, { f1: ['p', 'q'] }), ['f1'], m, m, new Map([['f1', 'p']]), new Set(['p', UNSORTED]), new Set(['p', 'q', UNSORTED]));
  assert.deepEqual(re.filter((p) => p.table === 'placements'), [
    { kind: 'whole', table: 'placements', id: 'f1', spaceId: 'p', row: { folder_id: 'f1', restamp: 1 } },
  ]);
});

// A queue longer than one batch can split one action's writes across two, so they're queued in the order the server
// takes them: a phone that pulls between two batches never sees an idea's row deleted while its placements still say
// it's in another Space.
test('an action’s writes are queued in the server’s order: placements taken away, then rows (parents first), then new placements; otherwise as they came', () => {
  const p = (kind: 'whole' | 'tombstone', table: Push['table'], id: string, spaceId = 'w'): Push =>
    kind === 'tombstone' ? { kind, table, id, spaceId, row: null } : { kind, table, id, spaceId, row: { id } };
  const rows = { folders: [folder('f1')], blocks: [block('b1', 'f1')] };
  // Deleting an idea in two Spaces: its row's tombstone comes out of outgoing() before its placements'.
  const out = outgoing([{ table: 'folders', key: 'f1' }, { table: 'blocks', key: 'b1' }, fs('f1', 'w'), fs('f1', 'h')],
    view(rows, { f1: ['w', 'h'] }), view({}, {}), new Map([['w', 'a1'], ['h', 'a2'], [UNSORTED, 'u1']]), new Map([['f1', 'w']]), new Set(['w', 'h', UNSORTED]));
  assert.deepEqual(kinds(inOrder(out)), [
    'tombstone placements:f1@w', 'tombstone placements:f1@h', 'tombstone folders:f1@w', 'tombstone blocks:b1@w',
  ]);
  assert.deepEqual(kinds(inOrder([
    p('whole', 'occurrences', 'o1'), p('whole', 'blocks', 'b2'), p('whole', 'placements', 'f2'), p('whole', 'blocks', 'b1'),
    p('tombstone', 'folders', 'f1'), p('whole', 'schedules', 's1'), p('whole', 'folders', 'f2'), p('tombstone', 'placements', 'f1'),
    p('whole', 'spaces', 'w'),
  ])), [
    'whole spaces:w@w', 'tombstone placements:f1@w', 'tombstone folders:f1@w', 'whole folders:f2@w', 'whole placements:f2@w',
    'whole schedules:s1@w', 'whole blocks:b2@w', 'whole blocks:b1@w', 'whole occurrences:o1@w',
  ]);
});
