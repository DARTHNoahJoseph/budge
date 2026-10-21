import test from 'node:test';
import assert from 'node:assert/strict';
import { isBlankFolder, shortcut, slashQuery } from './blocksInput';

test('# makes a heading', () => {
  assert.deepEqual(shortcut('# Plan'), { kind: 'heading', body: 'Plan' });
});

test('[] and - [ ] make a checklist item', () => {
  assert.deepEqual(shortcut('[] milk'), { kind: 'check', body: 'milk' });
  assert.deepEqual(shortcut('[ ] eggs'), { kind: 'check', body: 'eggs' });
  assert.deepEqual(shortcut('- [ ] bread'), { kind: 'check', body: 'bread' });
});

test('plain text stays text', () => {
  assert.equal(shortcut('#hashtag'), null);
  assert.equal(shortcut('just words'), null);
});

test('slashQuery reads after the slash', () => {
  assert.equal(slashQuery('/hea'), 'hea');
  assert.equal(slashQuery('/'), '');
  assert.equal(slashQuery('a/b'), null);
});

const blank = { title: '', color: null, gravity: null, symbol: null, pinned: false, kind: null };

test('a folder with nothing in it is blank', () => {
  assert.equal(isBlankFolder(blank, [], false, []), true);
  assert.equal(isBlankFolder({ ...blank, title: '  ' }, [{ body: ' ' }], false, []), true);
});

test('anything the user gave it keeps it', () => {
  assert.equal(isBlankFolder({ ...blank, title: 'x' }, [], false, []), false);
  assert.equal(isBlankFolder(blank, [{ body: 'a line' }], false, []), false);
  assert.equal(isBlankFolder(blank, [], true, []), false);
  assert.equal(isBlankFolder(blank, [], false, ['s']), false);
  assert.equal(isBlankFolder({ ...blank, color: '#C9962E' }, [], false, []), false);
  assert.equal(isBlankFolder({ ...blank, gravity: 2 }, [], false, []), false);
  assert.equal(isBlankFolder({ ...blank, pinned: true }, [], false, []), false);
});

test('a kind, or text waiting in the add box, keeps an untitled folder', () => {
  assert.equal(isBlankFolder({ ...blank, kind: 'habit' }, [], false, []), false);
  assert.equal(isBlankFolder({ ...blank, kind: 'task' }, [], false, []), false);
  assert.equal(isBlankFolder(blank, [], false, [], 'buy milk'), false);
  assert.equal(isBlankFolder(blank, [], false, [], '   '), true);
  assert.equal(isBlankFolder(blank, [], false, [], undefined), true);
});
