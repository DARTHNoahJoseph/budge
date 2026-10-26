import test from 'node:test';
import assert from 'node:assert/strict';
import { openNodeSql } from './sqlNode';
import { createStore } from './store';
import { CHARACTER } from '../design/palette';
import type { Row } from './rows';

/** A store whose clock moves only when told. */
function setup() {
  let t = 1_000_000;
  const s = createStore(openNodeSql(':memory:'), { now: () => t });
  const f = s.createFolder({ title: 'Trip' })!;
  return { s, f, tick: (ms = 10_000) => (t += ms), at: () => t };
}
const ids = (s: ReturnType<typeof setup>['s'], folderId: string) =>
  Object.values(s.getState().blocks)
    .filter((b) => b.folderId === folderId)
    .sort((a, b) => a.position - b.position)
    .map((b) => b.body);

test('a new folder has no kind and newest-first notes', () => {
  const { s, f } = setup();
  assert.equal(s.getState().folders[f.id].kind, null);
  assert.equal(s.getState().folders[f.id].notesCustom, false);
});

test('addNote stamps createdAt and adds one Undo; Undo removes it', () => {
  const { s, f, at } = setup();
  const n = s.addNote(f.id, 'pack socks')!;
  const b = s.getState().blocks[n.id];
  assert.equal(b.body, 'pack socks');
  assert.equal(b.kind, 'text');
  assert.equal(b.createdAt, at());
  assert.equal(b.editedAt, null);
  assert.equal(b.pinned, false);
  assert.equal(s.undo(), 'Added a note');
  assert.equal(s.getState().blocks[n.id], undefined);
  assert.equal(s.getState().folders[f.id].title, 'Trip', 'only the note went');
});

test('addNote: subtask is a check; no folder → null', () => {
  const { s, f } = setup();
  assert.equal(s.addNote(f.id, 'book', { subtask: true })!.kind, 'check');
  assert.equal(s.addNote('nope', 'x'), null);
});

test('editing a note\'s text sets editedAt once while typing (coalesced)', () => {
  const { s, f, tick, at } = setup();
  const n = s.addNote(f.id, 'a')!;
  tick();
  s.updateBlock(n.id, { body: 'ab' });
  tick(500);
  s.updateBlock(n.id, { body: 'abc' });
  assert.equal(s.getState().blocks[n.id].editedAt, at());
  assert.equal(s.undo(), 'Edited a line');
  assert.equal(s.getState().blocks[n.id].body, 'a');
  assert.equal(s.getState().blocks[n.id].editedAt, null);
  assert.equal(s.undo(), 'Added a note');
});

test('ticking a subtask is not an edit', () => {
  const { s, f } = setup();
  const n = s.addNote(f.id, 'a', { subtask: true })!;
  s.updateBlock(n.id, { checked: true });
  assert.equal(s.getState().blocks[n.id].editedAt, null);
});

test('setNotePinned / setNoteKind (unchecks) / each one Undo', () => {
  const { s, f } = setup();
  const n = s.addNote(f.id, 'a', { subtask: true })!;
  s.updateBlock(n.id, { checked: true });
  assert.equal(s.setNotePinned(n.id, true), true);
  assert.equal(s.setNotePinned(n.id, true), false, 'already pinned');
  assert.equal(s.getState().blocks[n.id].pinned, true);
  assert.equal(s.setNoteKind(n.id, 'text'), true);
  assert.equal(s.setNoteKind(n.id, 'text'), false, 'already a note');
  assert.equal(s.getState().blocks[n.id].kind, 'text');
  assert.equal(s.getState().blocks[n.id].checked, false);
  s.undo();
  assert.equal(s.getState().blocks[n.id].kind, 'check');
  assert.equal(s.getState().blocks[n.id].checked, true);
  assert.equal(s.getState().blocks[n.id].pinned, true);
  s.undo();
  assert.equal(s.getState().blocks[n.id].pinned, false);
  assert.equal(s.setNotePinned('nope', true), false);
  assert.equal(s.setNoteKind('nope', 'check'), false);
});

test('moveNote switches to custom order, keeps the shown order for the others, Undo restores order and the flag', () => {
  const { s, f, tick } = setup();
  // An undated note from before Storage 7 (first by position), then three dated ones, one of them pinned.
  const old = s.addBlock(f.id, 'text')!;
  s.updateBlock(old.id, { body: 'old' });
  s.mutate('x', (tx, st) => {
    const b = st.blocks[old.id];
    tx.put('blocks', { id: b.id, folder_id: b.folderId, kind: b.kind, body: b.body, checked: 0, position: b.position, created_at: null, edited_at: null, pinned: 0 });
  });
  tick();
  const a = s.addNote(f.id, 'a')!;
  tick();
  const b = s.addNote(f.id, 'b')!;
  tick();
  const c = s.addNote(f.id, 'c')!;
  s.setNotePinned(a.id, true);
  const before = ids(s, f.id);
  // Shown: pinned [a]; rest newest first [c, b], undated last [old]. Move old before c.
  assert.equal(s.moveNote(old.id, c.id), true);
  assert.equal(s.getState().folders[f.id].notesCustom, true);
  assert.deepEqual(ids(s, f.id), ['a', 'old', 'c', 'b']);
  assert.equal(s.undo(), 'Moved a note');
  assert.equal(s.getState().folders[f.id].notesCustom, false);
  assert.deepEqual(ids(s, f.id), before);
});

test('moveNote stays within its group, and to the end of it', () => {
  const { s, f, tick } = setup();
  const a = s.addNote(f.id, 'a')!;
  tick();
  const b = s.addNote(f.id, 'b')!;
  tick();
  const c = s.addNote(f.id, 'c')!;
  s.setNotePinned(a.id, true);
  assert.equal(s.moveNote(c.id, a.id), false, 'a pinned note is in the other group');
  assert.equal(s.moveNote(c.id, 'nope'), false);
  assert.equal(s.moveNote(c.id, null), true); // rest was [c, b] → [b, c]
  assert.deepEqual(ids(s, f.id), ['a', 'b', 'c']);
  assert.equal(s.moveNote(c.id, null), false, 'already there');
});

test('in your order a new note goes first after the pinned ones', () => {
  const { s, f, tick } = setup();
  const a = s.addNote(f.id, 'a')!;
  tick();
  const b = s.addNote(f.id, 'b')!;
  s.setNotePinned(a.id, true);
  s.moveNote(b.id, null);
  s.addNote(f.id, 'new');
  assert.deepEqual(ids(s, f.id), ['a', 'new', 'b']);
});

test('setNotesNewestFirst clears the flag', () => {
  const { s, f, tick } = setup();
  const a = s.addNote(f.id, 'a')!;
  tick();
  s.addNote(f.id, 'b');
  assert.equal(s.setNotesNewestFirst(f.id), false, 'already newest first');
  s.moveNote(a.id, null);
  assert.equal(s.setNotesNewestFirst(f.id), true);
  assert.equal(s.getState().folders[f.id].notesCustom, false);
  s.undo();
  assert.equal(s.getState().folders[f.id].notesCustom, true);
});

test('setUrgency writes gravity and color together; null clears both; one Undo', () => {
  const { s, f } = setup();
  assert.equal(s.setUrgency(f.id, 5), true);
  assert.equal(s.getState().folders[f.id].gravity, 5);
  assert.equal(s.getState().folders[f.id].color, CHARACTER.judge);
  assert.equal(s.setUrgency(f.id, 5), false, 'nothing changed');
  assert.equal(s.setUrgency(f.id, 9), false, 'not an urgency');
  assert.equal(s.setUrgency(f.id, null), true);
  assert.equal(s.getState().folders[f.id].gravity, null);
  assert.equal(s.getState().folders[f.id].color, null);
  s.undo();
  assert.equal(s.getState().folders[f.id].gravity, 5);
  assert.equal(s.getState().folders[f.id].color, CHARACTER.judge);
  s.undo();
  assert.equal(s.getState().folders[f.id].gravity, null);
  assert.equal(s.getState().folders[f.id].color, null);
});

test('setKind sets, clears; one Undo', () => {
  const { s, f } = setup();
  assert.equal(s.setKind(f.id, 'habit'), true);
  assert.equal(s.getState().folders[f.id].kind, 'habit');
  assert.equal(s.setKind(f.id, 'habit'), false);
  assert.equal(s.setKind(f.id, null), true);
  assert.equal(s.getState().folders[f.id].kind, null);
  s.undo();
  assert.equal(s.getState().folders[f.id].kind, 'habit');
  s.undo();
  assert.equal(s.getState().folders[f.id].kind, null);
  assert.equal(s.setKind('nope', 'task'), false);
});

test('a color passed when making a folder becomes its urgency, or is dropped', () => {
  const { s } = setup();
  const judge = s.createFolder({ title: 'j', color: CHARACTER.judge.toLowerCase() })!;
  assert.equal(s.getState().folders[judge.id].gravity, 5);
  assert.equal(s.getState().folders[judge.id].color, CHARACTER.judge);
  const violet = s.createFolderWith({ title: 'v', color: CHARACTER.workspace, lines: [] }, 'Made')!;
  assert.equal(s.getState().folders[violet.id].gravity, null);
  assert.equal(s.getState().folders[violet.id].color, null);
});

test('an old export (version 6) still imports; its colors become one urgency', () => {
  const { s, f } = setup();
  s.addNote(f.id, 'a');
  const file = JSON.parse(JSON.stringify(s.exportAll())) as { version: number; tables: Record<string, Row[]> };
  file.version = 6;
  const drop = (rows: Row[], cols: string[]) => rows.forEach((r) => cols.forEach((c) => delete r[c]));
  drop(file.tables.blocks, ['created_at', 'edited_at', 'pinned']);
  drop(file.tables.folders, ['kind', 'notes_custom']);
  const base = file.tables.folders[0];
  file.tables.folders.push({ ...base, id: 'violet', color: CHARACTER.workspace, gravity: null });
  file.tables.folders.push({ ...base, id: 'hudge', color: CHARACTER.hudge.toLowerCase(), gravity: null });
  const b = createStore(openNodeSql(':memory:'));
  assert.deepEqual(b.importAll(file), { ok: true });
  const st = b.getState();
  const note = Object.values(st.blocks)[0];
  assert.equal(note.body, 'a');
  assert.equal(note.createdAt, null);
  assert.equal(note.pinned, false);
  assert.equal(st.folders[f.id].kind, null);
  assert.equal(st.folders[f.id].notesCustom, false);
  assert.equal(st.folders.violet.color, null);
  assert.equal(st.folders.hudge.gravity, 4);
  assert.equal(st.folders.hudge.color, CHARACTER.hudge);
});

test('pinning puts a note first among the pinned; moveNote orders the pinned by position (as shown), one Undo', () => {
  const { s, f, tick } = setup();
  const a = s.addNote(f.id, 'a')!;
  tick();
  const b = s.addNote(f.id, 'b')!;
  tick();
  const c = s.addNote(f.id, 'c')!;
  s.setNotePinned(a.id, true);
  s.setNotePinned(c.id, true);
  s.setNotePinned(b.id, true);
  const pinnedOrder = () =>
    Object.values(s.getState().blocks).filter((x) => x.folderId === f.id && x.pinned).sort((x, y) => x.position - y.position).map((x) => x.body);
  assert.deepEqual(pinnedOrder(), ['b', 'c', 'a'], 'the last pinned first');
  // Newest first would be [c, b, a]; the person sees [b, c, a]. Move a before c → [b, a, c].
  assert.equal(s.moveNote(a.id, c.id), true);
  assert.deepEqual(pinnedOrder(), ['b', 'a', 'c']);
  assert.equal(s.undo(), 'Moved a note');
  assert.deepEqual(pinnedOrder(), ['b', 'c', 'a']);
  s.undo();
  assert.deepEqual(pinnedOrder(), ['c', 'a'], 'unpinning b was one Undo');
});

test('setTucked tucks an idea away (this phone only), one Undo brings it back; nothing changed means false', () => {
  const { s, f } = setup();
  assert.equal(s.setTucked([f.id], true), true);
  assert.equal(s.getState().kv['home.tucked'], JSON.stringify([f.id]));
  assert.equal(s.setTucked([f.id], true), false, 'already tucked');
  assert.equal(s.undo(), 'Tucked away');
  assert.equal(s.getState().kv['home.tucked'] ?? null, null);
  assert.equal(s.setTucked(['nope'], true), false, 'no such idea');
  s.setTucked([f.id], true);
  assert.equal(s.setTucked([f.id], false), true);
  assert.equal(s.getState().kv['home.tucked'], '[]');
});

test('setHomeOrder saves one urgency\'s order on this phone, one Undo; unchanged means false', () => {
  const { s } = setup();
  const a = s.createFolder({ title: 'A' })!;
  const b = s.createFolder({ title: 'B' })!;
  assert.equal(s.setHomeOrder([b.id, a.id]), true);
  assert.equal(s.getState().kv['home.order'], JSON.stringify([b.id, a.id]));
  assert.equal(s.setHomeOrder([b.id, a.id]), false);
  assert.equal(s.undo(), 'Moved');
  assert.equal(s.getState().kv['home.order'] ?? null, null);
});
