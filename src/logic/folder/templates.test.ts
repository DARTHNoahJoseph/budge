import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_TEMPLATES, STARTER_TEMPLATES, parseTemplates, templateFrom, templatesToOffer, withTemplate, withoutTemplate } from './templates';

const folder = { title: 'Packing', symbol: 'airplane' };
const lines = [
  { kind: 'heading' as const, body: 'Clothes', checked: false, position: 2 },
  { kind: 'check' as const, body: 'socks', checked: true, position: 3 },
  { kind: 'text' as const, body: '  ', checked: false, position: 4 },
  { kind: 'text' as const, body: 'first', checked: false, position: 1 },
];

test('a template keeps the title, symbol and lines in order — fresh: nothing checked, blank lines dropped', () => {
  const t = templateFrom(folder, lines, 't1');
  assert.deepEqual(t, {
    id: 't1', title: 'Packing', symbol: 'airplane',
    lines: [{ kind: 'text', body: 'first' }, { kind: 'heading', body: 'Clothes' }, { kind: 'check', body: 'socks' }],
  });
});

test('saving one with the same title replaces it (newest first); the list is capped; one can be removed', () => {
  const a = templateFrom({ title: 'A', symbol: null }, [], 'a');
  const b = templateFrom({ title: 'B', symbol: null }, [], 'b');
  const a2 = templateFrom({ title: 'a', symbol: null }, [{ kind: 'text', body: 'x', checked: false, position: 1 }], 'a2');
  assert.deepEqual(withTemplate(withTemplate(withTemplate([], a), b), a2).map((t) => t.id), ['a2', 'b']);
  const many = Array.from({ length: MAX_TEMPLATES + 3 }, (_, i) => templateFrom({ title: `t${i}`, symbol: null }, [], `t${i}`));
  assert.equal(many.reduce((l, t) => withTemplate(l, t), [] as ReturnType<typeof parseTemplates>).length, MAX_TEMPLATES);
  assert.deepEqual(withoutTemplate([a, b], 'a').map((t) => t.id), ['b']);
});

test('templates are read safely: odd entries and lines are dropped', () => {
  assert.deepEqual(parseTemplates('nope'), []);
  assert.deepEqual(parseTemplates(undefined), []);
  assert.deepEqual(
    parseTemplates(JSON.stringify([{ id: 'x', title: 'X', symbol: null, lines: [{ kind: 'video', body: 'a' }, { kind: 'check', body: 'b' }] }, { title: 5 }])),
    [{ id: 'x', title: 'X', symbol: null, lines: [{ kind: 'check', body: 'b' }] }],
  );
});

test('until you save your own, Capture offers a few starters (fresh, sensible lines)', () => {
  assert.deepEqual(templatesToOffer([]).map((t) => t.title), ['Packing list', 'Weekly groceries', 'Workout', 'Weekly review']);
  for (const t of STARTER_TEMPLATES) assert.ok(t.lines.length >= 3 && t.symbol);
  const mine = templateFrom({ title: 'Mine', symbol: null }, [], 'm');
  assert.deepEqual(templatesToOffer([mine]).map((t) => t.id), ['m']);
});
