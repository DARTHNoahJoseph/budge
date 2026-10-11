import test from 'node:test';
import assert from 'node:assert/strict';
import { foldedUnder, parseFolds, sectionOf, toggleFold, visibleLines } from './fold';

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
