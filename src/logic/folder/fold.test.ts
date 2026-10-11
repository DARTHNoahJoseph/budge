import test from 'node:test';
import assert from 'node:assert/strict';
import { foldedUnder, parseFolds, sectionOf, toUnfold, toggleFold, visibleLines } from './fold';

const L = (id: string, kind: 'text' | 'heading' | 'check' = 'text') => ({ id, kind });
// intro · H1 [a, b] · H2 [c]
const lines = [L('intro'), L('h1', 'heading'), L('a'), L('b', 'check'), L('h2', 'heading'), L('c')];

test('a folded heading hides its lines, up to the next heading; headings always show', () => {
  assert.deepEqual(visibleLines(lines, new Set(['h1'])).map((x) => x.id), ['intro', 'h1', 'h2', 'c']);
  assert.deepEqual(visibleLines(lines, new Set(['h1', 'h2'])).map((x) => x.id), ['intro', 'h1', 'h2']);
  assert.deepEqual(visibleLines(lines, new Set()).map((x) => x.id), lines.map((x) => x.id));
});

test('how many lines a heading folds away', () => {
  assert.equal(foldedUnder(lines, 'h1'), 2);
  assert.equal(foldedUnder(lines, 'h2'), 1);
  assert.equal(foldedUnder(lines, 'intro'), 0);
});

test('which heading a line sits under (none above the first heading; a heading is its own)', () => {
  assert.equal(sectionOf(lines, 'b'), 'h1');
  assert.equal(sectionOf(lines, 'c'), 'h2');
  assert.equal(sectionOf(lines, 'intro'), null);
  assert.equal(sectionOf(lines, 'h2'), null);
});

test('folds are kept per folder; ones for headings that are gone are dropped; garbage reads as none', () => {
  let m = toggleFold({}, 'f1', 'h1', ['h1', 'h2']);
  assert.deepEqual(m, { f1: ['h1'] });
  m = toggleFold(m, 'f1', 'h2', ['h1', 'h2']);
  assert.deepEqual(m, { f1: ['h1', 'h2'] });
  m = toggleFold(m, 'f1', 'h1', ['h2']); // unfolds h1 (and h1 is gone anyway)
  assert.deepEqual(m, { f1: ['h2'] });
  m = toggleFold(m, 'f1', 'h2', ['h2']);
  assert.deepEqual(m, {});
  assert.deepEqual(parseFolds('nope'), {});
  assert.deepEqual(parseFolds('{"f":["a",3]}'), { f: ['a'] });
  assert.deepEqual(parseFolds(undefined), {});
});

test('after an edit, any line that was showing and now is hidden unfolds its section', () => {
  // H0 (folded) [x] · H1 [a, b] — then H1 turns into text: H1, a, b fall under folded H0.
  const after = [L('h0', 'heading'), L('x'), L('h1'), L('a'), L('b')];
  assert.deepEqual(toUnfold(after, new Set(['h0']), new Set(['h0', 'h1', 'a', 'b'])), ['h0']);
  // An open heading dragged above a folded one: c falls under folded H1.
  const moved = [L('intro'), L('h2', 'heading'), L('h1', 'heading'), L('a'), L('b'), L('c')];
  assert.deepEqual(toUnfold(moved, new Set(['h1']), new Set(['intro', 'h1', 'h2', 'c'])), ['h1']);
  // Nothing that was showing is hidden: nothing to unfold.
  assert.deepEqual(toUnfold(lines, new Set(['h1']), new Set(['intro', 'h1', 'h2', 'c'])), []);
});
