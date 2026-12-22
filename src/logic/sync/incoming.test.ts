import test from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_SYNC, incoming, sharedWithOthers, waitingFrom, type Pulled, type SyncState } from './incoming';
import { serverRow, UNSORTED } from './outgoing';
import type { Row, Table } from '../../data/rows';

function phone(rows: Partial<Record<Table, Row[]>>, folderSpaces: Record<string, string[]> = {}) {
  return {
    get: (t: Table, id: string) => rows[t]?.find((r) => r.id === id) ?? null,
    spacesOf: (f: string) => folderSpaces[f] ?? [],
    foldersIn: (s: string) => Object.keys(folderSpaces).filter((f) => folderSpaces[f].includes(s)),
    childrenOf: (f: string) =>
      (['blocks', 'schedules', 'occurrences'] as const).flatMap((t) => (rows[t] ?? []).filter((r) => r.folder_id === f).map((row) => ({ table: t, row }))),
  };
}
const ME = 'u-me';
const pulled = (over: Partial<Pulled>): Pulled => ({ cursor: '10', spaces: [], members: [], folders: [], blocks: [], schedules: [], occurrences: [], ...over });
const sSpace = (id: string, owner = 'u-sam', name = 'Home'): Row => ({ id, name, color: 'teal', symbol: null, owner_id: owner });
const meta = { created_by: 'u-sam', updated_at: 'x', updated_by: 'u-sam', deleted_at: null };
const sFolder = (id: string, space: string, over: Row = {}): Row => ({ space_id: space, id, title: id, color: null, symbol: null, gravity: null, created_at: 1, touched_at: 2, completed_at: null, ...meta, ...over });
const sBlock = (id: string, folder: string, space: string, over: Row = {}): Row => ({ space_id: space, id, folder_id: folder, kind: 'check', body: id, checked: 0, position: 1, ...meta, ...over });
const keys = (cs: { table: string; key: string; row: Row | null }[]) => cs.map((c) => `${c.row ? '+' : '-'}${c.table}:${c.key.replace('\u0000', '/')}`);

test('joining: the Space arrives under the server’s id, with its folders and lines', () => {
  const r = incoming(
    pulled({ spaces: [sSpace('srvA')], members: [{ space_id: 'srvA', user_id: 'u-sam', role: 'owner', display_name: 'Sam' }], folders: [sFolder('f1', 'srvA')], blocks: [sBlock('b1', 'f1', 'srvA')] }),
    phone({}), EMPTY_SYNC, ME, new Map(), 5,
  );
  assert.deepEqual(keys(r.changes), ['+spaces:srvA', '+folders:f1', '+folder_spaces:f1/srvA', '+blocks:b1']);
  assert.deepEqual(r.state, { cursor: '10', spaces: { srvA: { server: 'srvA', owner: false } } });
  assert.deepEqual(r.changes[0].row, { id: 'srvA', name: 'Home', color: 'teal', symbol: null, position: 5 });
  assert.deepEqual(r.changes[3].row, { id: 'b1', folder_id: 'f1', kind: 'check', body: 'b1', checked: 0, position: 1, created_at: null, edited_at: null, pinned: 0 }, 'only the phone’s columns');
  assert.deepEqual(r.members, [{ spaceId: 'srvA', userId: 'u-sam', role: 'owner', name: 'Sam' }]);
});

test('a Space I shared keeps my phone’s id and place; my pins stay mine', () => {
  const state: SyncState = { cursor: '5', spaces: { home: { server: 'srvA', owner: true } } };
  const p = phone({ spaces: [{ id: 'home', name: 'Home', color: 'teal', symbol: null, position: 2 }], folders: [{ id: 'f1', pinned: 1, pin_order: 7 }] }, { f1: ['home'] });
  const r = incoming(pulled({ spaces: [sSpace('srvA', ME, 'Our home')], folders: [sFolder('f1', 'srvA', { title: 'Renamed by Sam' })] }), p, state, ME, new Map(), 9);
  assert.deepEqual(r.changes.find((c) => c.table === 'spaces')!.row, { id: 'home', name: 'Our home', color: 'teal', symbol: null, position: 2 });
  const f = r.changes.find((c) => c.table === 'folders')!.row!;
  assert.equal(f.title, 'Renamed by Sam');
  assert.deepEqual([f.pinned, f.pin_order], [1, 7]);
  assert.deepEqual(r.state.spaces, { home: { server: 'srvA', owner: true } });
});

test('my unsent edit wins: the server’s older version of that row is left alone', () => {
  const state: SyncState = { cursor: '5', spaces: { srvA: { server: 'srvA', owner: false } } };
  const p = phone({ folders: [{ id: 'f1' }], blocks: [{ id: 'b1', folder_id: 'f1', body: 'mine' }] }, { f1: ['srvA'] });
  const r = incoming(pulled({ spaces: [sSpace('srvA')], blocks: [sBlock('b1', 'f1', 'srvA', { body: 'theirs' })] }), p, state, ME, new Map([['blocks\u0001b1', 'all' as const]]), 0);
  assert.deepEqual(keys(r.changes), ['+spaces:srvA']);
});

test('tombstones remove; a deleted folder takes its lines with it', () => {
  const state: SyncState = { cursor: '5', spaces: { srvA: { server: 'srvA', owner: false } } };
  const p = phone({ folders: [{ id: 'f1' }, { id: 'f2' }], blocks: [{ id: 'b1', folder_id: 'f1' }, { id: 'b2', folder_id: 'f2' }] }, { f1: ['srvA'], f2: ['srvA'] });
  const r = incoming(
    pulled({ spaces: [sSpace('srvA')], folders: [sFolder('f1', 'srvA', { deleted_at: 'now' })], blocks: [sBlock('b2', 'f2', 'srvA', { deleted_at: 'now' })] }),
    p, state, ME, new Map(), 0, new Set(), true,
  );
  assert.deepEqual(keys(r.changes).sort(), ['+spaces:srvA', '-blocks:b1', '-blocks:b2', '-folder_spaces:f1/srvA', '-folders:f1']);
});

test('a deleted shared folder I also keep in a private Space only leaves the shared one', () => {
  const state: SyncState = { cursor: '5', spaces: { srvA: { server: 'srvA', owner: false } } };
  const p = phone({ folders: [{ id: 'f1' }], blocks: [{ id: 'b1', folder_id: 'f1' }] }, { f1: ['srvA', 'mine'] });
  const r = incoming(pulled({ spaces: [sSpace('srvA')], folders: [sFolder('f1', 'srvA', { deleted_at: 'now' })] }), p, state, ME, new Map(), 0);
  assert.deepEqual(keys(r.changes), ['+spaces:srvA', '-folder_spaces:f1/srvA']);
});

test('left or removed: the Space and what was only in it go from my phone', () => {
  const state: SyncState = { cursor: '5', spaces: { srvA: { server: 'srvA', owner: false } } };
  const p = phone({ spaces: [{ id: 'srvA' }], folders: [{ id: 'f1' }, { id: 'f2' }], blocks: [{ id: 'b1', folder_id: 'f1' }] }, { f1: ['srvA'], f2: ['srvA', 'mine'] });
  const r = incoming(pulled({}), p, state, ME, new Map(), 0);
  assert.deepEqual(keys(r.changes).sort(), ['-blocks:b1', '-folder_spaces:f1/srvA', '-folder_spaces:f2/srvA', '-folders:f1', '-spaces:srvA']);
  assert.deepEqual(r.state.spaces, {});
});

test('I stopped sharing my Space: everything stays on my phone, private again', () => {
  const state: SyncState = { cursor: '5', spaces: { home: { server: 'srvA', owner: true } } };
  const p = phone({ spaces: [{ id: 'home' }], folders: [{ id: 'f1' }] }, { f1: ['home'] });
  const r = incoming(pulled({}), p, state, ME, new Map(), 0);
  assert.deepEqual(r.changes, []);
  assert.deepEqual(r.state.spaces, {});
});

test('a line whose folder isn’t here (and isn’t coming) is skipped, not orphaned', () => {
  const state: SyncState = { cursor: '5', spaces: { srvA: { server: 'srvA', owner: false } } };
  const r = incoming(pulled({ spaces: [sSpace('srvA')], blocks: [sBlock('b9', 'nowhere', 'srvA')] }), phone({}), state, ME, new Map(), 0);
  assert.deepEqual(keys(r.changes), ['+spaces:srvA']);
});

test('assignments come through on schedules', () => {
  const state: SyncState = { cursor: '5', spaces: { srvA: { server: 'srvA', owner: false } } };
  const sched: Row = { space_id: 'srvA', id: 's1', folder_id: 'f1', recur: 'daily', days: null, date: null, start_minute: 900, duration_minutes: 30, travel_minutes: null, travel_source: null, assigned_to: ME, ...meta };
  const r = incoming(pulled({ spaces: [sSpace('srvA')], schedules: [sched] }), phone({ folders: [{ id: 'f1' }] }, { f1: ['srvA'] }), state, ME, new Map(), 0);
  assert.equal(r.changes.find((c) => c.table === 'schedules')!.row!.assigned_to, ME);
});

test('a field still waiting here keeps my value; the rest of the row takes theirs', () => {
  const state: SyncState = { cursor: '5', spaces: { srvA: { server: 'srvA', owner: false } } };
  const p = phone({ folders: [{ id: 'f1' }], blocks: [{ id: 'b1', folder_id: 'f1', body: 'mine', checked: 0 }] }, { f1: ['srvA'] });
  const waiting = waitingFrom([{ kind: 'patch', table: 'blocks', id: 'b1', row: { body: 'mine' } }]);
  const r = incoming(pulled({ spaces: [sSpace('srvA')], blocks: [sBlock('b1', 'f1', 'srvA', { body: 'theirs', checked: 1 })] }), p, state, ME, waiting, 0);
  const row = r.changes.find((c) => c.table === 'blocks')!.row!;
  assert.deepEqual([row.body, row.checked], ['mine', 1]);
});

test('what’s waiting: patches add up their fields; a whole row or tombstone holds it all', () => {
  const w = waitingFrom([
    { kind: 'patch', table: 'blocks', id: 'b1', row: { body: 'x' } },
    { kind: 'patch', table: 'blocks', id: 'b1', row: { checked: 1 } },
    { kind: 'whole', table: 'blocks', id: 'b2', row: { id: 'b2' } },
    { kind: 'patch', table: 'blocks', id: 'b2', row: { body: 'y' } },
    { kind: 'tombstone', table: 'folders', id: 'f1', row: null },
  ]);
  assert.deepEqual([...(w.get('blocks\u0001b1') as Set<string>)], ['body', 'checked']);
  assert.equal(w.get('blocks\u0001b2'), 'all');
  assert.equal(w.get('folders\u0001f1'), 'all');
});

test('new columns round-trip phone → server row → phone', () => {
  const folder: Row = { id: 'f1', title: 'Run', color: null, symbol: null, gravity: null, created_at: 1, touched_at: 2, completed_at: null, kind: 'habit', notes_custom: 1, pinned: 1, pin_order: 4, deleted_at: null };
  const block: Row = { id: 'b1', folder_id: 'f1', kind: 'note', body: 'x', checked: 0, position: 1, created_at: 100, edited_at: 200, pinned: 1 };
  const r = incoming(
    pulled({ spaces: [sSpace('srvA')], folders: [{ space_id: 'srvA', ...serverRow('folders', folder) }], blocks: [{ space_id: 'srvA', ...serverRow('blocks', block) }] }),
    phone({}), EMPTY_SYNC, ME, new Map(), 5,
  );
  const f = r.changes.find((c) => c.table === 'folders')!.row!;
  assert.deepEqual([f.kind, f.notes_custom], ['habit', 1]);
  assert.deepEqual(r.changes.find((c) => c.table === 'blocks')!.row, block);
});

test('a row without the new columns applies with defaults', () => {
  const r = incoming(pulled({ spaces: [sSpace('srvA')], folders: [sFolder('f1', 'srvA')], blocks: [sBlock('b1', 'f1', 'srvA')] }), phone({}), EMPTY_SYNC, ME, new Map(), 5);
  const f = r.changes.find((c) => c.table === 'folders')!.row!;
  const b = r.changes.find((c) => c.table === 'blocks')!.row!;
  assert.deepEqual([f.kind, f.notes_custom], [null, 0]);
  assert.deepEqual([b.created_at, b.edited_at, b.pinned], [null, null, 0]);
});

test('a subtask’s schedule round-trips its block_id; a schedule without one gets null', () => {
  const sched: Row = { id: 's1', folder_id: 'f1', recur: 'once', days: '', date: '2026-10-24', start_minute: 540, duration_minutes: 60, travel_minutes: null, travel_source: null, assigned_to: null, block_id: 'b1' };
  const old: Row = { space_id: 'srvA', id: 's2', folder_id: 'f1', recur: 'weekly', days: '1', date: null, start_minute: 600, duration_minutes: 30, travel_minutes: null, travel_source: null, assigned_to: null, ...meta };
  const r = incoming(
    pulled({ spaces: [sSpace('srvA')], folders: [sFolder('f1', 'srvA')], schedules: [{ space_id: 'srvA', ...meta, ...serverRow('schedules', sched) }, old] }),
    phone({}), EMPTY_SYNC, ME, new Map(), 5,
  );
  const rows = r.changes.filter((c) => c.table === 'schedules').map((c) => c.row!);
  assert.deepEqual(rows[0], sched);
  assert.equal(rows[1].block_id, null);
});

test('a pulled folder keeps one urgency: gravity wins, color always follows it (Storage 7 on the server too)', () => {
  const state: SyncState = { cursor: '5', spaces: { srvA: { server: 'srvA', owner: false } } };
  const r = incoming(
    pulled({
      spaces: [sSpace('srvA')],
      folders: [
        sFolder('fromColor', 'srvA', { gravity: null, color: '#3fae58' }), // an older phone: color only → Mudge
        sFolder('violet', 'srvA', { gravity: 4, color: '#8B5FD1' }), // an older phone pushed violet → Hudge's cyan
        sFolder('none', 'srvA', { gravity: null, color: '#8B5FD1' }), // violet alone isn't an urgency
        sFolder('junk', 'srvA', { gravity: 9, color: '#C9453A' }), // out-of-range gravity → read the color (Judge)
      ],
    }),
    phone({}, {}), state, ME, new Map(), 0,
  );
  const row = (id: string) => r.changes.find((c) => c.table === 'folders' && c.key === id)!.row!;
  assert.deepEqual([row('fromColor').gravity, row('fromColor').color], [2, '#3FAE58']);
  assert.deepEqual([row('violet').gravity, row('violet').color], [4, '#1FA6C9']);
  assert.deepEqual([row('none').gravity, row('none').color], [null, null]);
  assert.deepEqual([row('junk').gravity, row('junk').color], [5, '#C9453A']);
});

// --- whole-Budge sync ---
const uSpace = (id = 'u1'): Row => ({ id, name: '', color: 'teal', symbol: null, owner_id: ME, personal: 1, unsorted: 1 });
const pSpace = (id: string, personal = true): Row => ({ ...sSpace(id, ME, id), personal: personal ? 1 : 0 });
const place = (space: string, folder: string, over: Row = {}): Row => ({ space_id: space, folder_id: folder, deleted_at: null, ...over });
const wholeState = (extra: SyncState['spaces'] = {}): SyncState => ({ cursor: '5', spaces: { '~unsorted': { server: 'u1', owner: true, personal: true }, ...extra } });

test('a pulled unsorted Space is the virtual one: personal, owner, no Space row', () => {
  const r = incoming(pulled({ spaces: [uSpace()] }), phone({}), EMPTY_SYNC, ME, new Map(), 0, new Set(), true);
  assert.deepEqual(r.state.spaces, { '~unsorted': { server: 'u1', owner: true, personal: true } });
  assert.deepEqual(r.changes, []);
  assert.equal(r.wholeOff, false);
});

test('a folder pulled into unsorted is set, with no folder_spaces link', () => {
  const r = incoming(pulled({ spaces: [uSpace()], folders: [sFolder('f1', 'u1')] }), phone({}), wholeState(), ME, new Map(), 0, new Set(), true);
  assert.deepEqual(keys(r.changes), ['+folders:f1']);
});

test('placements link an idea into each Space it is in', () => {
  const state = wholeState({ p1: { server: 'p1', owner: true, personal: true }, p2: { server: 'p2', owner: true, personal: true } });
  const r = incoming(
    pulled({ spaces: [uSpace(), pSpace('p1'), pSpace('p2')], folders: [sFolder('f', 'p1')], placements: [place('p1', 'f'), place('p2', 'f')] }),
    phone({}), state, ME, new Map(), 0, new Set(), true,
  );
  assert.deepEqual(keys(r.changes).filter((k) => k.includes('folder_spaces')).sort(), ['+folder_spaces:f/p1', '+folder_spaces:f/p2']);
});

test('a placement tombstone unlinks; one for the home in the same pull does not', () => {
  const state = wholeState({ p1: { server: 'p1', owner: true, personal: true }, p2: { server: 'p2', owner: true, personal: true } });
  const p = phone({ spaces: [{ id: 'p1' }, { id: 'p2' }], folders: [{ id: 'f' }] }, { f: ['p1', 'p2'] });
  const r = incoming(
    pulled({ spaces: [uSpace(), pSpace('p1'), pSpace('p2')], folders: [sFolder('f', 'p1')], placements: [place('p2', 'f', { deleted_at: 'now' }), place('p1', 'f', { deleted_at: 'now' })] }),
    p, state, ME, new Map(), 0, new Set(), true,
  );
  const fs = keys(r.changes).filter((k) => k.includes('folder_spaces'));
  assert.deepEqual(fs.sort(), ['+folder_spaces:f/p1', '-folder_spaces:f/p2']);
});

test('a personal Space missing while unsorted is there: it goes with its links, its ideas stay', () => {
  const state = wholeState({ p1: { server: 'p1', owner: true, personal: true } });
  const p = phone({ spaces: [{ id: 'p1' }], folders: [{ id: 'f' }] }, { f: ['p1'] });
  const r = incoming(pulled({ spaces: [uSpace()] }), p, state, ME, new Map(), 0, new Set(), true);
  assert.deepEqual(keys(r.changes).sort(), ['-folder_spaces:f/p1', '-spaces:p1']);
  assert.deepEqual(r.state.spaces, { '~unsorted': { server: 'u1', owner: true, personal: true } });
  assert.equal(r.wholeOff, false);
});

test('unsorted missing: turned off elsewhere; everything stays and the personal entries go', () => {
  const state = wholeState({ p1: { server: 'p1', owner: true, personal: true }, s1: { server: 's1', owner: true } });
  const p = phone({ spaces: [{ id: 'p1' }, { id: 's1' }], folders: [{ id: 'f' }] }, { f: ['p1'] });
  const r = incoming(pulled({ spaces: [pSpace('s1', false)] }), p, state, ME, new Map(), 0, new Set(), true);
  assert.deepEqual(keys(r.changes), ['+spaces:s1']); // nothing deleted
  assert.deepEqual(r.state.spaces, { s1: { server: 's1', owner: true } });
  assert.equal(r.wholeOff, true);
  const again = incoming(pulled({ spaces: [uSpace(), pSpace('p1')] }), p, state, ME, new Map(), 0, new Set(), true);
  assert.equal(again.wholeOff, false);
});

test('an owner flipping a Space personal and shared again reaches this phone', () => {
  const home: Row = { id: 'p1', name: 'p1', color: 'teal', symbol: null, position: 0 };
  const toShared = incoming(pulled({ spaces: [uSpace(), pSpace('p1', false)] }), phone({ spaces: [home] }), wholeState({ p1: { server: 'p1', owner: true, personal: true } }), ME, new Map(), 0, new Set(), true);
  assert.deepEqual(toShared.state.spaces.p1, { server: 'p1', owner: true });
  const toPersonal = incoming(pulled({ spaces: [uSpace(), pSpace('p1', true)] }), phone({ spaces: [home] }), wholeState({ p1: { server: 'p1', owner: true } }), ME, new Map(), 0, new Set(), true);
  assert.deepEqual(toPersonal.state.spaces.p1, { server: 'p1', owner: true, personal: true });
});

test('a pull without placements behaves as before', () => {
  const r = incoming(pulled({ spaces: [sSpace('srvA')], folders: [sFolder('f1', 'srvA')], blocks: [sBlock('b1', 'f1', 'srvA')] }), phone({}), EMPTY_SYNC, ME, new Map(), 5, new Set(), true);
  assert.deepEqual(keys(r.changes), ['+spaces:srvA', '+folders:f1', '+folder_spaces:f1/srvA', '+blocks:b1']);
  assert.deepEqual(r.state, { cursor: '10', spaces: { srvA: { server: 'srvA', owner: false } } });
  assert.equal(r.wholeOff, false);
});

test('whole off: a pulled unsorted Space, personal Space, their folders and placements are all ignored', () => {
  const pull = pulled({
    spaces: [uSpace(), pSpace('p1')], folders: [sFolder('f1', 'u1'), sFolder('f2', 'p1')],
    placements: [place('p1', 'f2'), place('u1', 'f1')],
  });
  const off = incoming(pull, phone({}), EMPTY_SYNC, ME, new Map(), 0);
  assert.deepEqual(off.changes, []);
  assert.deepEqual(off.state.spaces, {});
  assert.equal(off.wholeOff, false);
  const on = incoming(pull, phone({}), EMPTY_SYNC, ME, new Map(), 0, new Set(), true);
  assert.deepEqual(Object.keys(on.state.spaces).sort(), ['p1', '~unsorted']);
  assert.ok(on.changes.length > 0);
});

test('whole off: leftover personal entries are left untouched', () => {
  const st = wholeState({ p1: { server: 'p1', owner: true, personal: true } });
  const off = incoming(pulled({}), phone({}), st, ME, new Map(), 0);
  assert.deepEqual(off.state.spaces, st.spaces);
  assert.deepEqual(off.changes, []);
  assert.equal(off.wholeOff, false);
});

// ── Turned off elsewhere, stale copies, and ideas that leave a Space ────────────────────────────────────────────

test('unsorted replaced (turned off and on again elsewhere): off here — nothing deleted, nothing new adopted', () => {
  const state = wholeState({ g: { server: 'g1', owner: true, personal: true }, s1: { server: 's1', owner: true } });
  const p = phone({ spaces: [{ id: 'g' }, { id: 's1' }], folders: [{ id: 'seeds' }] }, { seeds: ['g'] });
  const r = incoming(
    pulled({ spaces: [uSpace('u2'), pSpace('w2'), pSpace('s1', false)], folders: [sFolder('wf', 'w2'), sFolder('uf', 'u2')], placements: [place('w2', 'wf')] }),
    p, state, ME, new Map(), 0, new Set(), true,
  );
  assert.equal(r.wholeOff, true);
  assert.deepEqual(keys(r.changes), ['+spaces:s1']);
  assert.deepEqual(r.state.spaces, { s1: { server: 's1', owner: true } });
});

test('a line is taken only from its idea’s home: the live folder row in this pull, else the known home', () => {
  const state: SyncState = { cursor: '5', spaces: { a: { server: 'A', owner: true }, b: { server: 'B', owner: true } } };
  const spaces = [sSpace('A', ME, 'a'), sSpace('B', ME, 'b')];
  for (const reverse of [false, true]) {
    const blocks = [sBlock('b1', 'f', 'A', { body: 'current' }), sBlock('b1', 'f', 'B', { body: 'old copy' })];
    if (reverse) blocks.reverse();
    const r = incoming(pulled({ spaces, folders: [sFolder('f', 'A')], blocks }), phone({}), state, ME, new Map(), 0);
    assert.deepEqual(r.changes.filter((c) => c.table === 'blocks').map((c) => c.row?.body), ['current'], reverse ? 'reversed' : 'in order');
  }
  // The folder isn't in this pull: its known home decides — an old copy's tombstone elsewhere is ignored.
  const ph = phone({ spaces: [{ id: 'a' }, { id: 'b' }], folders: [{ id: 'f' }], blocks: [{ id: 'b1', folder_id: 'f', body: 'x' }] }, { f: ['a'] });
  const tomb = pulled({ spaces, blocks: [sBlock('b1', 'f', 'B', { deleted_at: 'now' }), sBlock('b2', 'f', 'B', { body: 'stale' })] });
  const lines = (r: { changes: { table: string; key: string; row: Row | null }[] }) => keys(r.changes.filter((c) => c.table === 'blocks')).sort();
  assert.deepEqual(lines(incoming(tomb, ph, state, ME, new Map(), 0, new Set(), false, new Map([['f', 'A']]))), []);
  // Home unknown: as before (the idea is in that Space on this phone).
  const inB = phone({ spaces: [{ id: 'a' }, { id: 'b' }], folders: [{ id: 'f' }], blocks: [{ id: 'b1', folder_id: 'f', body: 'x' }] }, { f: ['b'] });
  assert.deepEqual(lines(incoming(tomb, inB, state, ME, new Map(), 0)), ['+blocks:b2', '-blocks:b1']);
});

test('a folder leaving a Space in this pull: its line tombstones there don’t decide — the folder does (kept, with its lines)', () => {
  const state: SyncState = { cursor: '5', spaces: { a: { server: 'A', owner: false } } };
  const ph = phone({ spaces: [{ id: 'a' }, { id: 'mine' }], folders: [{ id: 'f' }], blocks: [{ id: 'b1', folder_id: 'f', body: 'x' }] }, { f: ['a', 'mine'] });
  const pull = pulled({ spaces: [sSpace('A')], folders: [sFolder('f', 'A', { deleted_at: 'now' })], blocks: [sBlock('b1', 'f', 'A', { deleted_at: 'now' })] });
  const r = incoming(pull, ph, state, ME, new Map(), 0, new Set(), false, new Map([['f', 'A']]));
  const noSpaces = (cs: { table: string; key: string; row: Row | null }[]) => keys(cs.filter((c) => c.table !== 'spaces')).sort();
  assert.deepEqual(noSpaces(r.changes), ['-folder_spaces:f/a']);
  // Not kept anywhere else: the folder goes, and its lines with it.
  const only = phone({ spaces: [{ id: 'a' }], folders: [{ id: 'f' }], blocks: [{ id: 'b1', folder_id: 'f', body: 'x' }] }, { f: ['a'] });
  assert.deepEqual(noSpaces(incoming(pull, only, state, ME, new Map(), 0, new Set(), false, new Map([['f', 'A']])).changes), ['-blocks:b1', '-folder_spaces:f/a', '-folders:f']);
  // Its line tombstones arriving in a later pull (the idea's row left first, and the phone no longer knows its home):
  // the idea isn't in that Space here any more, so they're not taken either.
  const later = pulled({ spaces: [sSpace('A')], blocks: [sBlock('b1', 'f', 'A', { deleted_at: 'now' })] });
  const kept = phone({ spaces: [{ id: 'a' }, { id: 'mine' }], folders: [{ id: 'f' }], blocks: [{ id: 'b1', folder_id: 'f', body: 'x' }] }, { f: ['mine'] });
  assert.deepEqual(noSpaces(incoming(later, kept, state, ME, new Map(), 0).changes), []);
});

test('departures: only an idea whose row really left a Space here and stays on this phone — and its own placement there doesn’t put it back', () => {
  const state: SyncState = { cursor: '5', spaces: { a: { server: 'A', owner: false }, mine: { server: 'M', owner: true, personal: true }, [UNSORTED]: { server: 'U', owner: true, personal: true } } };
  const ph = phone(
    { spaces: [{ id: 'a' }, { id: 'mine' }], folders: [{ id: 'kept' }, { id: 'edited' }, { id: 'moved' }, { id: 'only' }], blocks: [{ id: 'e1', folder_id: 'edited', body: 'x' }] },
    { kept: ['a', 'mine'], edited: ['a', 'mine'], moved: ['a', 'mine'], only: ['a'] },
  );
  const pull = pulled({
    spaces: [sSpace('A'), { ...sSpace('M', ME), personal: 1 }, { ...sSpace('U', ME), unsorted: 1, personal: 1 }],
    folders: ['kept', 'edited', 'moved', 'only'].map((f) => sFolder(f, 'A', { deleted_at: 'now' })).concat([sFolder('moved', 'M')]),
    placements: [{ space_id: 'A', folder_id: 'kept', deleted_at: null }, { space_id: 'M', folder_id: 'kept', deleted_at: null }],
  });
  const r = incoming(pull, ph, state, ME, new Map([['blocks\u0001e1', new Set(['body'])]]), 0, new Set(), true);
  assert.deepEqual(r.departed, [{ folder: 'kept', space: 'a' }], 'not the revived one, the one that moved here, or the one that went');
  assert.deepEqual(r.revive, [{ table: 'folders', id: 'edited' }]);
  const links = keys(r.changes.filter((c) => c.table === 'folder_spaces')).sort();
  assert.ok(links.includes('-folder_spaces:kept/a') && !links.includes('+folder_spaces:kept/a'), links.join());
});

test('an idea moved between two Spaces this phone syncs: a line deleted in the old one goes; a line that came along stays', () => {
  const state: SyncState = { cursor: '5', spaces: { a: { server: 'A', owner: false }, b: { server: 'B', owner: false } } };
  const ph = phone({ spaces: [{ id: 'a' }, { id: 'b' }], folders: [{ id: 'g' }], blocks: [{ id: 'gone', folder_id: 'g', body: 'x' }, { id: 'came', folder_id: 'g', body: 'y' }] }, { g: ['a'] });
  const lines = (r: ReturnType<typeof incoming>) => keys(r.changes.filter((c) => c.table === 'blocks')).sort();
  const old = [sBlock('gone', 'g', 'A', { deleted_at: 'now' }), sBlock('came', 'g', 'A', { deleted_at: 'now' })];
  const moved = [sBlock('came', 'g', 'B')];
  for (const blocks of [[...old, ...moved], [...moved, ...old]]) {
    const pull = pulled({ spaces: [sSpace('A'), sSpace('B')], folders: [sFolder('g', 'A', { deleted_at: 'now' }), sFolder('g', 'B')], blocks });
    assert.deepEqual(lines(incoming(pull, ph, state, ME, new Map(), 0, new Set(), false, new Map([['g', 'A']]))), ['+blocks:came', '-blocks:gone']);
  }
  // A stale live copy in the old Space still never wins.
  const stale = pulled({ spaces: [sSpace('A'), sSpace('B')], folders: [sFolder('g', 'A', { deleted_at: 'now' }), sFolder('g', 'B')], blocks: [sBlock('gone', 'g', 'A', { body: 'old' })] });
  assert.deepEqual(lines(incoming(stale, ph, state, ME, new Map(), 0)), []);
});

test('an idea tombstoned in its home whose other links this pull also takes goes (not a departure); one kept in another Space stays', () => {
  const state: SyncState = { cursor: '5', spaces: { a: { server: 'A', owner: false }, w: { server: 'W', owner: true, personal: true }, h: { server: 'H', owner: true, personal: true }, [UNSORTED]: { server: 'U', owner: true, personal: true } } };
  const ph = phone(
    { spaces: [{ id: 'a' }, { id: 'w' }, { id: 'h' }], folders: [{ id: 'both' }, { id: 'held' }, { id: 'kept' }], blocks: [{ id: 'b1', folder_id: 'both', body: 'x' }] },
    { both: ['w', 'h'], held: ['a'], kept: ['a', 'h'] },
  );
  const spaces = [sSpace('A'), { ...sSpace('W', ME), personal: 1 }, { ...sSpace('H', ME), personal: 1 }, { ...sSpace('U', ME), unsorted: 1, personal: 1 }];
  const tomb = { deleted_at: 'now' };
  const pull = pulled({
    spaces,
    // My delete on my other phone: the idea's row in its home, and my placements in its other Spaces, in one push.
    folders: [sFolder('both', 'W', tomb), sFolder('held', 'U', tomb), sFolder('kept', 'A', tomb)],
    placements: [{ space_id: 'H', folder_id: 'both', deleted_at: 'now' }, { space_id: 'A', folder_id: 'held', deleted_at: 'now' }],
  });
  const r = incoming(pull, ph, state, ME, new Map(), 0, new Set(), true);
  const out = keys(r.changes).sort();
  for (const k of ['-folders:both', '-blocks:b1', '-folders:held']) assert.ok(out.includes(k), `${k} in ${out.join()}`);
  assert.ok(!out.includes('-folders:kept'), 'someone else’s delete leaves the Space I added it to');
  assert.deepEqual(r.departed, [{ folder: 'kept', space: 'a' }]);
  // Off: as before (placements aren't read, and an idea still linked elsewhere before the pull stays).
  const offState: SyncState = { cursor: '5', spaces: { a: { server: 'A', owner: false }, b: { server: 'B', owner: false } } };
  const offPhone = phone({ spaces: [{ id: 'a' }, { id: 'b' }], folders: [{ id: 'kept' }] }, { kept: ['a', 'b'] });
  const offPull = pulled({ spaces: [sSpace('A'), sSpace('B')], folders: [sFolder('kept', 'A', tomb), sFolder('kept', 'B', tomb)] });
  assert.ok(!keys(incoming(offPull, offPhone, offState, ME, new Map(), 0).changes).includes('-folders:kept'));
});

test('a Space gone that was an idea’s home is a departure; one it was only shown in is not', () => {
  const state: SyncState = { cursor: '5', spaces: { a: { server: 'A', owner: false }, s3: { server: 'S3', owner: true }, [UNSORTED]: { server: 'U', owner: true, personal: true } } };
  const ph = phone({ spaces: [{ id: 'a' }, { id: 's3' }], folders: [{ id: 'theirs' }, { id: 'mine' }, { id: 'only' }] }, { theirs: ['a', 's3'], mine: ['a', 's3'], only: ['a'] });
  const pull = pulled({ spaces: [sSpace('S3', ME), { ...sSpace('U', ME), unsorted: 1, personal: 1 }] });
  const r = incoming(pull, ph, state, ME, new Map(), 0, new Set(), true, new Map([['theirs', 'A'], ['mine', 'S3'], ['only', 'A']]));
  assert.deepEqual(r.departed, [{ folder: 'theirs', space: 'a' }]);
  const out = keys(r.changes).sort();
  assert.ok(out.includes('-folders:only') && !out.includes('-folders:theirs') && !out.includes('-folders:mine'), out.join());
});

test('an idea kept for unsent work in a Space gone from the pull that was its home is a departure', () => {
  const state: SyncState = { cursor: '5', spaces: { a: { server: 'A', owner: false }, s3: { server: 'S3', owner: true }, [UNSORTED]: { server: 'U', owner: true, personal: true } } };
  const ph = phone({ spaces: [{ id: 'a' }, { id: 's3' }], folders: [{ id: 'x' }, { id: 'y' }], blocks: [{ id: 'bx', folder_id: 'x' }, { id: 'by', folder_id: 'y' }] }, { x: ['a', 's3'], y: ['a', 's3'] });
  const waiting = new Map([['blocks\u0001bx', new Set(['body'])], ['blocks\u0001by', new Set(['body'])]]);
  const pull = pulled({ spaces: [sSpace('S3', ME), { ...sSpace('U', ME), unsorted: 1, personal: 1 }] });
  const r = incoming(pull, ph, state, ME, waiting, 0, new Set(), true, new Map([['x', 'A'], ['y', 'S3']]));
  assert.deepEqual(r.departed, [{ folder: 'x', space: 'a' }], 'not y, which lives in S3');
  assert.deepEqual(keys(r.changes).filter((k) => !k.startsWith('+spaces')), [], 'kept, in the Space, as before');
});

test('with it on, an idea is removed only from its home — one held elsewhere stays when a Space it was shown in goes; off as before', () => {
  const state: SyncState = { cursor: '5', spaces: { s4: { server: 'S4', owner: false }, [UNSORTED]: { server: 'U', owner: true, personal: true } } };
  const ph = phone({ spaces: [{ id: 's4' }], folders: [{ id: 'held' }, { id: 'theirs' }] }, { held: ['s4'], theirs: ['s4'] });
  const homes = new Map([['held', 'U'], ['theirs', 'S4']]);
  const r = incoming(pulled({ spaces: [{ ...sSpace('U', ME), unsorted: 1, personal: 1 }] }), ph, state, ME, new Map(), 0, new Set(), true, homes);
  const out = keys(r.changes).sort();
  assert.ok(!out.includes('-folders:held') && out.includes('-folders:theirs'), out.join());
  assert.deepEqual(r.departed, []);
  // Home not on record: as if it lived there (as before) — what was only in that Space goes.
  const unknown = incoming(pulled({ spaces: [{ ...sSpace('U', ME), unsorted: 1, personal: 1 }] }), ph, state, ME, new Map(), 0, new Set(), true);
  assert.ok(keys(unknown.changes).includes('-folders:held') && keys(unknown.changes).includes('-folders:theirs'));
  // Off: what was only in that Space goes, wherever this phone thought it lived.
  const offState: SyncState = { cursor: '5', spaces: { s4: { server: 'S4', owner: false } } };
  const off = incoming(pulled({}), ph, offState, ME, new Map(), 0, new Set(), false, homes);
  const offOut = keys(off.changes);
  assert.ok(offOut.includes('-folders:held') && offOut.includes('-folders:theirs'), offOut.join());
});

test('sharedWithOthers: a synced Space counts as shared only if it isn’t one of your own kept on the server', () => {
  assert.equal(sharedWithOthers(undefined), false, 'not synced: private');
  assert.equal(sharedWithOthers({ server: 'x', owner: true, personal: true }), false, 'yours alone (whole-Budge sync)');
  assert.equal(sharedWithOthers({ server: 'x', owner: true }), true, 'shared by you');
  assert.equal(sharedWithOthers({ server: 'x', owner: false }), true, 'shared with you');
});

test('a Space of mine made by whole-Budge sync takes the phone id it was made from — or links to that Space here', () => {
  const mine = (id: string, ref: string): Row => ({ ...pSpace(id), name: 'Work', client_ref: ref });
  // A fresh phone: it takes the id every other phone of mine has.
  let r = incoming(pulled({ spaces: [mine('srvW', 'work1')] }), phone({}), EMPTY_SYNC, ME, new Map(), 1, new Set(), true);
  assert.deepEqual(r.state.spaces, { work1: { server: 'srvW', owner: true, personal: true } });
  assert.deepEqual(keys(r.changes), ['+spaces:work1']);
  // This phone has that Space, not linked (turned off and on again, or the answer was lost): linked, not made twice.
  const p = phone({ spaces: [{ id: 'work1', name: 'Work', color: 'teal', symbol: null, position: 3 }] });
  r = incoming(pulled({ spaces: [mine('srvW', 'work1')] }), p, EMPTY_SYNC, ME, new Map(), 9, new Set(), true);
  assert.deepEqual(r.state.spaces, { work1: { server: 'srvW', owner: true, personal: true } });
  assert.equal(r.changes.find((c) => c.table === 'spaces')!.row!.position, 3, 'the same Space, in its place');
  // Linked here to another server Space already: a Space of its own (never taking the other's place).
  const linked: SyncState = { cursor: '5', spaces: { work1: { server: 'srvOther', owner: true, personal: true } } };
  r = incoming(pulled({ spaces: [mine('srvOther', 'x'), mine('srvW', 'work1')] }), p, linked, ME, new Map(), 9, new Set(), true);
  assert.deepEqual(r.state.spaces, { work1: { server: 'srvOther', owner: true, personal: true }, srvW: { server: 'srvW', owner: true, personal: true } });
  // With it off, a personal Space isn't taken at all; someone else's tag is never followed.
  r = incoming(pulled({ spaces: [mine('srvW', 'work1')] }), p, EMPTY_SYNC, ME, new Map(), 9);
  assert.deepEqual(r.state.spaces, {});
  r = incoming(pulled({ spaces: [{ ...sSpace('srvS'), client_ref: 'work1' }] }), p, EMPTY_SYNC, ME, new Map(), 9, new Set(), true);
  assert.deepEqual(Object.keys(r.state.spaces), ['srvS']);
});

test('a Space arriving under a server id that’s already another Space’s phone id here gets a new phone id', () => {
  // My own Space, phone id "srvA" (I once joined srvA, then kept it), now linked to my own server copy srvMine.
  const state: SyncState = { cursor: '5', spaces: { srvA: { server: 'srvMine', owner: true, personal: true }, [UNSORTED]: { server: 'srvU', owner: true, personal: true } } };
  const p = phone({ spaces: [{ id: 'srvA', name: 'Home', color: 'teal', symbol: null, position: 1 }] });
  const r = incoming(
    pulled({ spaces: [sSpace('srvA'), pSpace('srvMine'), uSpace('srvU')] }),
    p, state, ME, new Map(), 4, new Set(), true,
  );
  assert.deepEqual(r.state.spaces, {
    'srvA.2': { server: 'srvA', owner: false }, srvA: { server: 'srvMine', owner: true, personal: true }, [UNSORTED]: { server: 'srvU', owner: true, personal: true },
  });
  assert.equal(r.changes.find((c) => c.table === 'spaces' && c.key === 'srvA.2')!.row!.position, 4);
});

test('an idea an AI logged arrives in its Space with its lines', () => {
  // What the server's pull_whole sends after ai_log_task (copied from a run of supabase/tests), cut to the idea's
  // Space, Home, and the unsorted one. Each line names the AI that wrote it, which phones don't know yet.
  const olive = '00000000-0000-0000-0000-0000000000a1';
  const fromServer = JSON.parse(`{"cursor": "1322",
  "spaces": [
    {"id": "aiwunsort01", "name": "", "color": "t", "symbol": null, "owner_id": "00000000-0000-0000-0000-0000000000a1", "personal": true, "unsorted": true, "ai_allowed": false, "client_ref": null, "created_by": "00000000-0000-0000-0000-0000000000a1", "updated_at": "2026-12-21T17:14:43.641065-05:00", "updated_by": "00000000-0000-0000-0000-0000000000a1"},
    {"id": "aiwaddhome1", "name": "Home", "color": "t", "symbol": null, "owner_id": "00000000-0000-0000-0000-0000000000a1", "personal": true, "unsorted": false, "ai_allowed": false, "client_ref": null, "created_by": "00000000-0000-0000-0000-0000000000a1", "updated_at": "2026-12-21T17:14:43.641182-05:00", "updated_by": "00000000-0000-0000-0000-0000000000a1"}],
  "members": [
    {"role": "owner", "user_id": "00000000-0000-0000-0000-0000000000a1", "space_id": "aiwunsort01", "joined_at": "2026-12-21T17:14:43.641065-05:00", "display_name": ""},
    {"role": "owner", "user_id": "00000000-0000-0000-0000-0000000000a1", "space_id": "aiwaddhome1", "joined_at": "2026-12-21T17:14:43.641182-05:00", "display_name": "Olive"}],
  "folders": [
    {"id": "93c244d2614d0f884a142f65", "kind": null, "color": null, "title": "Fix the sink", "symbol": null, "gravity": null, "space_id": "aiwaddhome1", "created_at": 1797891283641, "created_by": "00000000-0000-0000-0000-0000000000a1", "deleted_at": null, "touched_at": 1797891283641, "updated_at": "2026-12-21T17:14:43.64146-05:00", "updated_by": "00000000-0000-0000-0000-0000000000a1", "completed_at": null, "notes_custom": 0}],
  "blocks": [
    {"id": "2a17357c2825efd08d97b40e", "body": "buy washer", "kind": "check", "pinned": 0, "checked": 0, "position": 1024, "space_id": "aiwaddhome1", "edited_at": null, "folder_id": "93c244d2614d0f884a142f65", "created_at": 1797891283641, "created_by": "00000000-0000-0000-0000-0000000000a1", "deleted_at": null, "updated_at": "2026-12-21T17:14:43.64146-05:00", "updated_by": "00000000-0000-0000-0000-0000000000a1", "author_conn": "c44be998-1175-461e-b3d6-2511655d0835"},
    {"id": "40bf2bfe53b96418a8abcc7b", "body": "call Ed", "kind": "check", "pinned": 0, "checked": 0, "position": 2048, "space_id": "aiwaddhome1", "edited_at": null, "folder_id": "93c244d2614d0f884a142f65", "created_at": 1797891283641, "created_by": "00000000-0000-0000-0000-0000000000a1", "deleted_at": null, "updated_at": "2026-12-21T17:14:43.64146-05:00", "updated_by": "00000000-0000-0000-0000-0000000000a1", "author_conn": "c44be998-1175-461e-b3d6-2511655d0835"},
    {"id": "b65260b4b2a3f8c4578a8704", "body": "from Claude", "kind": "text", "pinned": 0, "checked": 0, "position": 3072, "space_id": "aiwaddhome1", "edited_at": null, "folder_id": "93c244d2614d0f884a142f65", "created_at": 1797891283641, "created_by": "00000000-0000-0000-0000-0000000000a1", "deleted_at": null, "updated_at": "2026-12-21T17:14:43.64146-05:00", "updated_by": "00000000-0000-0000-0000-0000000000a1", "author_conn": "c44be998-1175-461e-b3d6-2511655d0835"}],
  "schedules": [], "occurrences": [],
  "placements": [
    {"owner_id": "00000000-0000-0000-0000-0000000000a1", "space_id": "aiwaddhome1", "folder_id": "93c244d2614d0f884a142f65", "deleted_at": null, "updated_at": "2026-12-21T17:14:43.64146-05:00"}]}`) as Pulled;
  assert.equal(fromServer.blocks.filter((b) => b.author_conn).length, 3, 'the lines come with their author');
  const state: SyncState = { cursor: '5', spaces: { [UNSORTED]: { server: 'aiwunsort01', owner: true, personal: true }, home: { server: 'aiwaddhome1', owner: true, personal: true } } };
  const p = phone({ spaces: [{ id: 'home', name: 'Home', color: 't', symbol: null, position: 0 }] });
  const r = incoming(fromServer, p, state, olive, new Map(), 1, new Set(), true);
  const f = '93c244d2614d0f884a142f65';
  assert.deepEqual(keys(r.changes).filter((k) => !k.includes('spaces:home')), [`+folders:${f}`, `+folder_spaces:${f}/home`, '+blocks:2a17357c2825efd08d97b40e', '+blocks:40bf2bfe53b96418a8abcc7b', '+blocks:b65260b4b2a3f8c4578a8704']);
  assert.equal(r.changes.find((c) => c.table === 'folders')!.row!.title, 'Fix the sink');
  assert.deepEqual(
    r.changes.filter((c) => c.table === 'blocks').map((c) => [c.row!.folder_id, c.row!.kind, c.row!.body, c.row!.position]),
    [[f, 'check', 'buy washer', 1024], [f, 'check', 'call Ed', 2048], [f, 'text', 'from Claude', 3072]],
  );
  assert.ok(!JSON.stringify(r.changes).includes('author_conn'), 'no phone table is given a column it doesn’t have');
  assert.deepEqual(r.state.spaces, state.spaces);
  assert.equal(r.wholeOff, false);
});

test('deleting one of two live copies of an idea leaves the other on the phone, whole, and nothing left behind', () => {
  // What the server's pull_whole sends after Olive approves an AI's suggestion to delete Double from Nook, while the same
  // idea, with other words, is also live in Attic, and placed in Yard (copied from a run of supabase/tests, cut to those
  // Spaces): Nook's rows and her placement there, each deleted, and in the same pull all of Attic's, live. Without
  // Attic's, the phone would take the idea for one left behind (`departed`), and send what it shows, Nook's words, over
  // Attic's. The first line and the time have the same ids in both; the second line has another in each.
  const olive = '00000000-0000-0000-0000-0000000000a1';
  const at = '2026-12-21T18:27:56.550557-05:00';
  const f = 'aiwprodoubl';
  const space = (id: string, name: string, personal: boolean, unsorted = false) => ({ id, name, color: 't', symbol: null, owner_id: olive, personal, unsorted, ai_allowed: !personal, client_ref: null, created_by: olive, updated_at: at, updated_by: olive });
  const copy = (space_id: string, words: string, second: string, deleted_at: string | null) => {
    const of = { space_id, created_by: olive, deleted_at, updated_at: at, updated_by: olive };
    const line = { ...of, folder_id: f, kind: 'check', pinned: 0, checked: 0, edited_at: null, created_at: 1, author_conn: null };
    return {
      folder: { ...of, id: f, kind: null, color: null, title: `Double${words}`, symbol: null, gravity: null, created_at: 1, touched_at: 1, completed_at: null, notes_custom: 0 },
      lines: [{ ...line, id: 'aiwprodoubla', body: `buy washer${words}`, position: 1024 }, { ...line, id: second, body: `call Ed${words}`, position: 2048 }],
      time: { ...of, id: 'aiwprodoubls', folder_id: f, date: null, days: '1,5', recur: 'weekly', block_id: null, assigned_to: null, start_minute: 540, travel_source: null, travel_minutes: null, duration_minutes: 30 },
    };
  };
  const nook = copy('aiwpronook1', '', 'aiwprodoublb', at);
  const attic = copy('aiwproattic', ', kept', 'aiwprodoublc', null);
  const fromServer = (copies: ReturnType<typeof copy>[]) => ({
    cursor: '1721',
    spaces: [space('aiwunsort01', '', true, true), space('aiwpronook1', 'Nook', true), space('aiwproattic', 'Attic', true), space('aiwproyard1', 'Yard', false)],
    members: [],
    folders: copies.map((c) => c.folder), blocks: copies.flatMap((c) => c.lines), schedules: copies.map((c) => c.time), occurrences: [],
    placements: [{ owner_id: olive, space_id: 'aiwpronook1', folder_id: f, deleted_at: at, updated_at: at }],
  }) as unknown as Pulled;
  const own = (server: string) => ({ server, owner: true, personal: true as const });
  const state: SyncState = { cursor: '5', spaces: { [UNSORTED]: own('aiwunsort01'), nook: own('aiwpronook1'), attic: own('aiwproattic'), yard: { server: 'aiwproyard1', owner: true } } };
  // Whichever of the two copies this phone takes for its home, and shows; and whichever the server lists first.
  for (const [home, second] of [['aiwpronook1', 'aiwprodoublb'], ['aiwproattic', 'aiwprodoublc']]) {
    const p = phone(
      { spaces: [{ id: 'nook' }, { id: 'attic' }, { id: 'yard' }], folders: [{ id: f }], blocks: [{ id: 'aiwprodoubla', folder_id: f }, { id: second, folder_id: f }], schedules: [{ id: 'aiwprodoubls', folder_id: f }] },
      { [f]: ['nook', 'attic', 'yard'] },
    );
    for (const copies of [[nook, attic], [attic, nook]]) {
      const r = incoming(fromServer(copies), p, state, olive, new Map(), 3, new Set(), true, new Map([[f, home]]));
      assert.deepEqual(r.departed, [], `${home}: nothing left behind to send`);
      assert.deepEqual(keys(r.changes.filter((c) => c.table !== 'spaces')).sort(), [
        '+blocks:aiwprodoubla', '+blocks:aiwprodoublc', `+folder_spaces:${f}/attic`, `+folders:${f}`, '+schedules:aiwprodoubls',
        ...(second === 'aiwprodoublb' ? ['-blocks:aiwprodoublb'] : []), `-folder_spaces:${f}/nook`,
      ], home);
      const words = (table: string, id: string) => r.changes.find((c) => c.table === table && c.key === id)!.row!;
      assert.equal(words('folders', f).title, 'Double, kept');
      assert.equal(words('blocks', 'aiwprodoubla').body, 'buy washer, kept');
    }
  }
});

test('deleting an idea from a Space, when it’s also live in no Space, leaves that one on the phone, whole', () => {
  // What the server's pull_whole sends after Olive approves an AI's suggestion to delete Lone from Nook, while a copy is
  // also live among her ideas in no Space (copied from a run of supabase/tests, cut to those Spaces): Nook's rows,
  // deleted, and in the same pull the whole of the other, live. A phone has no link to keep that one by, so without it
  // here the idea would go. Lines and times have the same ids in both; one line is Nook's alone, one the other's alone.
  const olive = '00000000-0000-0000-0000-0000000000a1';
  const at = '2026-12-21T18:38:30.557051-05:00';
  const f = 'aiwprolone1';
  const stamped = { folder_id: f, created_by: olive, updated_at: at, updated_by: olive };
  const nook = { ...stamped, space_id: 'aiwpronook1', deleted_at: at };
  const none = { ...stamped, space_id: 'aiwunsort01', deleted_at: null };
  const space = (id: string, name: string, unsorted: boolean) => ({ id, name, color: 't', symbol: null, owner_id: olive, personal: true, unsorted, ai_allowed: false, client_ref: null, created_by: olive, updated_at: at, updated_by: olive });
  const folder = (space_id: string, title: string, deleted_at: string | null) => ({ id: f, kind: null, color: null, title, symbol: null, gravity: null, space_id, created_at: 1, created_by: olive, deleted_at, touched_at: 1, updated_at: at, updated_by: olive, completed_at: null, notes_custom: 0 });
  const line = (id: string, body: string, position: number) => ({ id, body, kind: 'check', pinned: 0, checked: 0, position, edited_at: null, created_at: 1, author_conn: null });
  const weekly = { id: 'aiwprolone1s', date: null, days: '1,5', recur: 'weekly', block_id: null, assigned_to: null, start_minute: 540, travel_source: null, travel_minutes: null, duration_minutes: 30 };
  const once = { id: 'aiwprolone1t', date: '2026-12-30', days: '', recur: 'once', block_id: 'aiwprolone1a', assigned_to: null, start_minute: 600, travel_source: null, travel_minutes: null, duration_minutes: 60 };
  const a = line('aiwprolone1a', 'buy washer', 1024);
  const b = line('aiwprolone1b', 'call Ed', 2048);
  const fromServer = {
    cursor: '1721',
    spaces: [space('aiwunsort01', '', true), space('aiwpronook1', 'Nook', false)],
    members: [],
    folders: [folder('aiwpronook1', 'Lone', at), folder('aiwunsort01', 'Lone, kept', null)],
    blocks: [
      ...[a, b, line('aiwprolone1z', 'only in Nook', 3072)].map((x) => ({ ...x, ...nook })),
      ...[a, { ...line('2637d05c83ea3619c8f02a73', 'cl wrote this', 4096), kind: 'text', author_conn: 'a2322d88-7475-4fe7-8e32-0697bc5b1de8' }, b].map((x) => ({ ...x, ...none })),
    ],
    schedules: [{ ...weekly, ...nook }, { ...once, ...nook }, { ...weekly, ...none }, { ...once, ...none }],
    occurrences: [{ id: 'aiwprolone1o', date: '2026-12-25', origin: 'user', status: 'done', schedule_id: 'aiwprolone1s', completed_at: null, start_minute: 540, recovery_choice: null, duration_minutes: 30, assigned_to: null, ...none }],
    placements: [{ owner_id: olive, space_id: 'aiwpronook1', folder_id: f, deleted_at: at, updated_at: at }],
  } as unknown as Pulled;
  const own = (server: string) => ({ server, owner: true, personal: true as const });
  const state: SyncState = { cursor: '5', spaces: { [UNSORTED]: own('aiwunsort01'), nook: own('aiwpronook1') } };
  const p = phone(
    {
      spaces: [{ id: 'nook' }], folders: [{ id: f }], blocks: ['aiwprolone1a', 'aiwprolone1b', 'aiwprolone1z'].map((id) => ({ id, folder_id: f })),
      schedules: [{ id: 'aiwprolone1s', folder_id: f }, { id: 'aiwprolone1t', folder_id: f }], occurrences: [{ id: 'aiwprolone1o', folder_id: f }],
    },
    { [f]: ['nook'] },
  );
  // Whichever of the two copies this phone takes for its home, and whichever the server lists first.
  for (const home of ['aiwpronook1', 'aiwunsort01']) {
    for (const flip of [false, true]) {
      const order = <T,>(rows: T[]) => (flip ? [...rows].reverse() : rows);
      const pull = { ...fromServer, folders: order(fromServer.folders), blocks: order(fromServer.blocks), schedules: order(fromServer.schedules) };
      const r = incoming(pull, p, state, olive, new Map(), 1, new Set(), true, new Map([[f, home]]));
      assert.deepEqual(keys(r.changes.filter((c) => c.table !== 'spaces')).sort(), [
        '+blocks:2637d05c83ea3619c8f02a73', '+blocks:aiwprolone1a', '+blocks:aiwprolone1b', `+folders:${f}`,
        '+occurrences:aiwprolone1o', '+schedules:aiwprolone1s', '+schedules:aiwprolone1t', '-blocks:aiwprolone1z', `-folder_spaces:${f}/nook`,
      ], `home ${home}, ${flip ? 'reversed' : 'in order'}`);
      assert.equal(r.changes.find((c) => c.table === 'folders')!.row!.title, 'Lone, kept');
      assert.deepEqual(r.departed, []);
    }
  }
});

test('the copy here goes and another arrives, with work here not sent yet: only that work goes along, never the whole idea', () => {
  // X is live in Yard, whose words this phone shows (lines a and b, a weekly time w and another time s), and in Mine,
  // whose copy has other words, no b and no s. Yard's is deleted, or Yard is gone; the server sends Mine's whole.
  type Kind = { waiting?: Record<string, 'all' | string[]>; kept?: Row; more?: Partial<Record<Table, Row[]>>; without?: string; revive?: string[]; loose?: boolean };
  const kinds: Record<string, Kind> = {
    'nothing': {},
    'a title': { waiting: { 'folders\u0001x': ['title'] }, kept: { title: 'mine, unsent' } },
    'how urgent it is': { waiting: { 'folders\u0001x': ['gravity', 'color'] }, kept: { gravity: 3 } },
    'the words of a line both have': { waiting: { 'blocks\u0001a': ['body'] } },
    'the words of a line only this one has': { waiting: { 'blocks\u0001b': ['body'] }, revive: ['blocks:b'] },
    'a line both have, pinned': { waiting: { 'blocks\u0001a': ['pinned'] } },
    'a line only this one has, pinned': { waiting: { 'blocks\u0001b': ['pinned'] }, revive: ['blocks:b'] },
    'a new line': { waiting: { 'blocks\u0001n': 'all', 'folders\u0001x': ['touched_at'] }, more: { blocks: [{ id: 'n', folder_id: 'x', body: 'new' }] }, kept: { touched_at: 9 }, revive: ['blocks:n'] },
    'a line both have, deleted': { waiting: { 'blocks\u0001a': 'all' }, without: 'a' },
    'a line only this one has, deleted': { waiting: { 'blocks\u0001b': 'all' }, without: 'b' },
    'a new time': { waiting: { 'schedules\u0001t': 'all' }, more: { schedules: [{ id: 't', folder_id: 'x' }] }, revive: ['schedules:t'] },
    'time to get there': { waiting: { 'schedules\u0001w': ['travel_minutes'] } },
    'a check-in': { waiting: { 'occurrences\u0001o': 'all' }, more: { occurrences: [{ id: 'o', folder_id: 'x', schedule_id: 'w' }] }, revive: ['occurrences:o'] },
    'a check-in, for a time only this one has': { waiting: { 'occurrences\u0001o': 'all' }, more: { occurrences: [{ id: 'o', folder_id: 'x', schedule_id: 's' }] }, revive: ['occurrences:o'], loose: true },
    'a new time, and its check-in': {
      waiting: { 'schedules\u0001t': 'all', 'occurrences\u0001o': 'all' },
      more: { schedules: [{ id: 't', folder_id: 'x' }], occurrences: [{ id: 'o', folder_id: 'x', schedule_id: 't' }] },
      revive: ['occurrences:o', 'schedules:t'],
    },
  };
  const time = (id: string, space: string, over: Row = {}): Row => ({ space_id: space, id, folder_id: 'x', recur: 'weekly', days: '1', date: null, start_minute: 600, duration_minutes: 60, travel_minutes: null, travel_source: null, block_id: null, assigned_to: null, ...meta, ...over });
  const dead = { deleted_at: 'now' };
  for (const [what, k] of Object.entries(kinds)) for (const gone of [false, true]) for (const whole of [true, false]) for (const flip of [false, true]) {
    const why = `${what}, ${gone ? 'Yard is gone' : 'Yard’s is deleted'}, whole-Budge sync ${whole ? 'on' : 'off'}${flip ? ', reversed' : ''}`;
    const held = k.waiting ?? {};
    const p = phone(
      {
        spaces: [{ id: 'yard' }, { id: 'mine' }],
        folders: [{ id: 'x', title: 'mine, unsent', gravity: 3, color: null, touched_at: 9, pinned: 0, pin_order: null }],
        blocks: [{ id: 'a', folder_id: 'x', body: 'Yard’s a, edited', pinned: 1 }, { id: 'b', folder_id: 'x' }, ...(k.more?.blocks ?? [])].filter((b) => b.id !== k.without),
        schedules: [{ id: 'w', folder_id: 'x', travel_minutes: 20 }, { id: 's', folder_id: 'x' }, ...(k.more?.schedules ?? [])],
        occurrences: k.more?.occurrences ?? [],
      },
      { x: ['yard', 'mine'] },
    );
    const own = whole ? { personal: true as const } : {};
    const state: SyncState = { cursor: '5', spaces: { yard: { server: 'srvY', owner: false }, mine: { server: 'srvM', owner: true, ...own }, ...(whole ? { [UNSORTED]: { server: 'srvU', owner: true, personal: true as const } } : {}) } };
    const order = <T,>(rows: T[]) => (flip ? [...rows].reverse() : rows);
    const r = incoming(
      pulled({
        spaces: [...(gone ? [] : [sSpace('srvY')]), { ...sSpace('srvM', ME, 'Mine'), personal: whole ? 1 : 0 }, ...(whole ? [{ ...sSpace('srvU', ME, ''), personal: 1, unsorted: 1 }] : [])],
        folders: order([...(gone ? [] : [sFolder('x', 'srvY', dead)]), sFolder('x', 'srvM', { title: 'Mine' })]),
        blocks: order([...(gone ? [] : [sBlock('a', 'x', 'srvY', dead), sBlock('b', 'x', 'srvY', dead)]), sBlock('a', 'x', 'srvM', { body: 'Mine’s a', pinned: 0 })]),
        schedules: order([...(gone ? [] : [time('w', 'srvY', dead), time('s', 'srvY', dead)]), time('w', 'srvM')]),
      }),
      p, state, ME, new Map(Object.entries(held).map(([key, f]) => [key, f === 'all' ? ('all' as const) : new Set(f)])), 5, new Set(), whole, new Map([['x', 'srvY']]),
    );
    const row = (t: Table, id: string) => r.changes.find((c) => c.table === t && c.key === id)?.row;
    const keeps = (key: string, field: string) => Array.isArray(held[key]) && held[key].includes(field);
    // Never whole. (A row the other copy hasn't got, with a field changed here: with its Space gone nothing in the pull
    // is about it, and the queue sends it.)
    const all = (x: string) => held[x.replace(':', '\u0001')] === 'all';
    assert.deepEqual(r.revive.map((x) => `${x.table}:${x.id}`).sort(), (k.revive ?? []).filter((x) => !gone || all(x)), why);
    assert.deepEqual([r.departed, r.wholeOff], [[], false], why);
    assert.deepEqual([row('folder_spaces', 'x\u0000yard'), row('spaces', 'yard') === null], [null, gone], `${why}: it leaves Yard`);
    // Mine's copy is taken, but for what's unsent.
    const f = row('folders', 'x')!;
    assert.deepEqual([f.title, f.gravity, f.touched_at], [k.kept?.title ?? 'Mine', k.kept?.gravity ?? null, k.kept?.touched_at ?? 2], why);
    const a = row('blocks', 'a')!;
    assert.deepEqual([a.body, a.pinned], [keeps('blocks\u0001a', 'body') ? 'Yard’s a, edited' : 'Mine’s a', keeps('blocks\u0001a', 'pinned') ? 1 : 0], why);
    assert.equal(row('schedules', 'w')!.travel_minutes, keeps('schedules\u0001w', 'travel_minutes') ? 20 : null, why);
    // What only Yard's had goes with it, unless it's unsent. A Space that's gone says nothing of what was in it: that stays.
    assert.equal(row('blocks', 'b'), gone || held['blocks\u0001b'] ? undefined : null, why);
    assert.equal(row('schedules', 's'), gone ? undefined : null, why);
    // What was made here stays as it is, but for a check-in whose time doesn't come along.
    assert.deepEqual([row('blocks', 'n'), row('schedules', 't')], [undefined, undefined], why);
    assert.deepEqual(row('occurrences', 'o'), k.loose ? { id: 'o', folder_id: 'x', schedule_id: null } : undefined, why);
  }
});

test('a check-in made here for a time that’s still live only in the Space its idea leaves goes without the time', () => {
  // The idea's delete has arrived and its time's hasn't yet: they went in two batches, and the time was just changed.
  const at = (space: string, id: string): Row => ({ space_id: space, id, folder_id: 'x', recur: 'weekly', days: '1', start_minute: 600, duration_minutes: 60, ...meta });
  const p = phone({ folders: [{ id: 'x' }], schedules: [{ id: 's', folder_id: 'x' }], occurrences: [{ id: 'o', folder_id: 'x', schedule_id: 's' }] }, { x: ['yard'] });
  const state: SyncState = { cursor: '5', spaces: { yard: { server: 'srvY', owner: false }, mine: { server: 'srvM', owner: true } } };
  for (const there of [false, true]) {
    const r = incoming(
      pulled({ spaces: [sSpace('srvY'), sSpace('srvM', ME, 'Mine')], folders: [sFolder('x', 'srvY', { deleted_at: 'now' }), sFolder('x', 'srvM')], schedules: [at('srvY', 's'), at('srvM', there ? 's' : 'w')] }),
      p, state, ME, new Map([['occurrences\u0001o', 'all' as const]]), 5, new Set(), false, new Map([['x', 'srvY']]),
    );
    assert.deepEqual(r.revive, [{ table: 'occurrences', id: 'o' }]);
    assert.deepEqual(r.changes.filter((c) => c.table === 'occurrences').map((c) => c.row!.schedule_id), there ? [] : [null]);
  }
});

test('an idea deleted with no other copy, or whose Space is gone, with work here not sent yet: kept whole, as ever', () => {
  const p = phone({ spaces: [{ id: 'yard' }], folders: [{ id: 'x' }], blocks: [{ id: 'a', folder_id: 'x' }, { id: 'n', folder_id: 'x' }] }, { x: ['yard'] });
  const state: SyncState = { cursor: '5', spaces: { yard: { server: 'srvY', owner: false } } };
  const waiting = new Map([['blocks\u0001n', 'all' as const]]);
  const dead = { deleted_at: 'now' };
  const r = incoming(pulled({ spaces: [sSpace('srvY')], folders: [sFolder('x', 'srvY', dead)], blocks: [sBlock('a', 'x', 'srvY', dead)] }), p, state, ME, waiting, 1);
  assert.deepEqual([keys(r.changes), r.revive], [['+spaces:yard'], [{ table: 'folders', id: 'x' }]]);
  const gone = incoming(pulled({}), p, state, ME, waiting, 1);
  assert.deepEqual([keys(gone.changes), gone.revive, gone.departed], [[], [], [{ folder: 'x', space: 'yard' }]]);
});
