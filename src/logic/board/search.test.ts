import test from 'node:test';
import assert from 'node:assert/strict';
import { search } from './search';

const s = {
  folders: {
    a: { id: 'a', title: 'Gym' },
    b: { id: 'b', title: 'Gym bag checklist' },
    c: { id: 'c', title: 'Café ideas' },
    d: { id: 'd', title: 'Taxes' },
  },
  blocks: {
    x: { id: 'x', folderId: 'd', body: 'find the 1099 from the bank, then call the accountant' },
  },
  spaces: { g: { id: 'g', name: 'Health' } },
};
const titles = (q: string) => search(q, s).map((h) => `${h.kind}:${h.title}`);

test('matches title words by prefix', () => {
  assert.ok(titles('che').includes('folder:Gym bag checklist'));
});

test('ignores case and accents', () => {
  assert.deepEqual(titles('cafe'), ['folder:Café ideas']);
});

test('every word must match', () => {
  assert.deepEqual(titles('gym check'), ['folder:Gym bag checklist']);
});

test('exact title ranks first', () => {
  assert.deepEqual(titles('gym').slice(0, 2), ['folder:Gym', 'folder:Gym bag checklist']);
});

test('finds text inside blocks with a snippet', () => {
  const hits = search('accountant', s);
  assert.equal(hits[0].kind, 'block');
  assert.equal(hits[0].folderId, 'd');
  assert.equal(hits[0].title, 'Taxes');
  assert.match(hits[0].snippet!, /accountant/);
});

test('commands match their words', () => {
  assert.equal(titles('new sp')[0], 'command:New space');
});

test('go to a space finds the space', () => {
  assert.equal(titles('go to health')[0], 'space:Health');
  assert.equal(titles('health')[0], 'space:Health');
});

test('empty query finds nothing', () => {
  assert.deepEqual(search('   ', s), []);
});
