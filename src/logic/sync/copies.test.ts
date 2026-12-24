import test from 'node:test';
import assert from 'node:assert/strict';
import { copies } from './copies';
import type { Row } from '../../data/rows';

const SPACES = new Map([['mine', true], ['attic', true], ['yard', false], ['club', false]]);
const live = (space_id: string, live_since: string | null = 't0'): Row => ({ id: 'x', space_id, live_since, deleted_at: null });
const gone = (space_id: string, deleted_at: string, live_since: string | null = 't0'): Row => ({ id: 'x', space_id, live_since, deleted_at });
/** What a phone that showed the copy in `home` shows, whatever order the rows come in; and whether X is to be two ideas. */
function look(home: string | null, rows: Row[], over: { full?: boolean; without?: string[] } = {}) {
  const spaces = new Map([...SPACES].filter(([s]) => !over.without?.includes(s)));
  const [one, other] = [rows, [...rows].reverse()].map((folders) => {
    const { shown, twice } = copies({ folders, spaces, homes: new Map(home ? [['x', home]] : []), wasOwn: (s) => SPACES.get(s) === true, full: !!over.full });
    return { ...(shown.get('x') ?? { at: null, how: null }), twice: twice.has('x') };
  });
  assert.deepEqual(one, other, 'in either order');
  return one;
}

test('the copy a phone shows is the one it goes on showing while that’s there, whatever others arrive', () => {
  for (const home of SPACES.keys()) for (const other of SPACES.keys()) {
    if (home === other || (SPACES.get(home) && SPACES.get(other))) continue;
    const twice = SPACES.get(home) !== SPACES.get(other);
    const why = `${home}, and ${other} arrives`;
    assert.deepEqual(look(home, [live(home), live(other)]), { at: home, how: 'same', twice }, why);
    // Not in the pull: it hasn't changed. (In a pull of everything, it isn't there.)
    assert.deepEqual(look(home, [live(other)]), { at: home, how: 'same', twice }, why);
    assert.equal(look(home, [live(other)], { full: true }).at, other, why);
  }
});

test('of two copies that are both their own, the one changed last, on every phone', () => {
  const at = (space: string, updated_at: string) => ({ ...live(space), updated_at });
  for (const home of ['mine', 'attic', null]) for (const [last, first] of [['mine', 'attic'], ['attic', 'mine']]) {
    assert.deepEqual(look(home, [at(last, 't2'), at(first, 't1')]), { at: last, how: 'same', twice: false }, `${home}: ${last}`);
  }
  // Only what has changed is in the pull.
  assert.equal(look('mine', [at('attic', 't2')]).at, 'attic');
});

test('an idea that’s new here: a shared copy first, then the same one on every phone', () => {
  assert.deepEqual(look(null, [live('attic'), live('yard'), live('club'), live('mine')]), { at: 'club', how: 'same', twice: true });
  assert.deepEqual(look(null, [live('mine'), live('attic')]), { at: 'attic', how: 'same', twice: false });
  assert.deepEqual(look(null, [gone('mine', 't1')]), { at: null, how: null, twice: false });
});

test('the copy it showed is gone: another live since that very write is where it moved, and so on along the way', () => {
  for (const [from, to] of [['mine', 'attic'], ['mine', 'yard'], ['yard', 'club'], ['yard', 'mine']]) {
    assert.deepEqual(look(from, [gone(from, 't2'), live(to, 't2')]), { at: to, how: 'moved', twice: false }, `${from} to ${to}`);
  }
  assert.equal(look('yard', [gone('yard', 't2'), gone('mine', 't3', 't2'), live('club', 't3')]).at, 'club');
  assert.equal(look('yard', [gone('yard', 't2'), gone('mine', 't3', 't2'), live('club', 't3')]).how, 'moved');
  // Of two that are there, the one it moved to; and it moving on in a circle ends.
  assert.deepEqual(look('mine', [gone('mine', 't2'), live('attic', 't2'), live('club')]), { at: 'attic', how: 'moved', twice: true });
  assert.equal(look('yard', [gone('yard', 't2', 't2'), gone('mine', 't2', 't2'), live('club')]).how, 'other');
});

test('…and one that was there all along isn’t, nor one no one can tell of', () => {
  for (const [from, to, since] of [['mine', 'yard', 't0'], ['mine', 'yard', 't3'], ['yard', 'club', 't0'], ['yard', 'mine', 't0'], ['mine', 'attic', 't0'], ['mine', 'yard', null], ['yard', 'mine', null]] as const) {
    assert.equal(look(from, [gone(from, 't2'), live(to, since)]).how, 'other', `${from}, ${to} since ${since}`);
  }
  // A Space of their own is another matter if it went there later: they kept it.
  assert.deepEqual(look('yard', [gone('yard', 't2'), live('mine', 't3')]), { at: 'mine', how: 'moved', twice: false });
  // …but not the copy that was somewhere else all along, and was put there: that isn't his, wherever it is now.
  assert.equal(look('mine', [gone('mine', 't2'), gone('yard', 't4', 't1'), live('attic', 't4')]).how, 'other');
  assert.equal(look('mine', [gone('mine', 't2'), gone('yard', 't4', 't1'), gone('club', 't5', 't4'), live('attic', 't5')]).how, 'other');
  assert.equal(look('mine', [gone('mine', 't2'), gone('yard', 't4', 't3'), live('attic', 't4')]).how, 'moved');
  // An old tombstone of another copy says nothing.
  assert.equal(look('yard', [gone('yard', 't2'), gone('mine', 't1'), live('club', 't1')]).how, 'other');
  // Where it can have been last, for finding what another phone made of it.
  assert.deepEqual((look('mine', [gone('mine', 't2'), gone('attic', 't3', 't2'), live('yard')]) as { last?: string[] }).last, ['attic']);
});

test('its Space is gone altogether: a copy in another of their own is where it is now, if that one was their own', () => {
  assert.deepEqual(look('mine', [live('attic'), live('yard')], { without: ['mine'] }), { at: 'attic', how: 'moved', twice: true });
  assert.deepEqual(look('mine', [live('yard')], { without: ['mine'] }), { at: 'yard', how: 'other', last: ['mine'], twice: false });
  for (const to of ['club', 'attic']) assert.equal(look('yard', [live(to)], { without: ['yard'] }).how, 'other', to);
});

test('…or where this person has put it since: into a shared Space too, with the old one gone at another time, or with its Space', () => {
  const at = (rows: Row[], { news = () => true, put = () => true }: { news?: (r: Row) => boolean; put?: (r: Row) => boolean } = {}, full = false) => {
    const { shown } = copies({ folders: rows, spaces: SPACES, homes: new Map([['x', 'mine']]), wasOwn: (s) => SPACES.get(s) === true, full, news, put });
    return shown.get('x');
  };
  assert.deepEqual(at([live('yard', 't3')]), { at: 'mine', how: 'same' }); // (nothing's become of the old one)
  assert.deepEqual(at([gone('mine', 't4'), live('yard', 't5')]), { at: 'yard', how: 'moved' });
  assert.deepEqual(at([gone('mine', 't4'), gone('yard', 't6', 't5'), live('club', 't6')]), { at: 'club', how: 'moved' }); // and on
  assert.equal(at([gone('mine', 't4'), live('yard', 't5')], { put: () => false })?.how, 'other'); // it's hers
  assert.equal(at([gone('mine', 't4'), live('yard', 't5')], { news: () => false })?.how, 'other'); // it was known
  assert.equal(at([gone('mine', 't4'), live('yard', 't1')])?.how, 'other'); // it was there all along
  // With its Space gone too, no row says when: then only what's news isn't one that was there.
  assert.deepEqual(at([live('yard', 't5')], {}, true), { at: 'yard', how: 'moved' });
  assert.equal(at([live('yard', 't5'), live('club', 't1')], { news: (r) => r.space_id === 'yard' }, true)?.at, 'yard');
  assert.equal(at([live('yard', 't1')], { news: () => false }, true)?.how, 'other');
  // What was shared isn't his for having gone: one of his own that's there is another.
  assert.equal(look('yard', [live('mine')], { full: true }).how, 'other');
});

test('…but not into a shared Space if what’s here may be another idea by then: asked of the copy it left, if that’s where it went from', () => {
  const at = (rows: Row[], kept: (to: Row, was?: Row) => boolean, home = 'mine') =>
    copies({ folders: rows, spaces: SPACES, homes: new Map([['x', home]]), wasOwn: (s) => SPACES.get(s) === true, full: true, news: () => true, put: () => true, kept }).shown.get('x');
  const asked: unknown[] = [];
  const keep = (to: Row, was?: Row) => (asked.push([to.space_id, was?.space_id]), true);
  assert.deepEqual(at([gone('mine', 't4'), live('yard', 't4')], keep), { at: 'yard', how: 'other', last: ['yard'] });
  assert.equal(at([gone('mine', 't4'), live('yard', 't5')], keep)?.how, 'other');
  assert.equal(at([live('yard', 't5')], keep)?.how, 'other');
  assert.deepEqual(asked, [['yard', 'mine'], ['yard', undefined], ['yard', undefined]]);
  // One of their own, or one that was shared already, isn't asked about.
  assert.equal(at([gone('mine', 't4'), live('attic', 't4')], keep)?.how, 'moved');
  assert.equal(at([live('attic', 't4')], keep)?.how, 'moved');
  assert.equal(at([gone('yard', 't4'), live('club', 't4')], keep, 'yard')?.how, 'moved');
  assert.equal(asked.length, 3);
});
