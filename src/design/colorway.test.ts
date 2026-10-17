import test from 'node:test';
import assert from 'node:assert/strict';
import { PALETTES, contrastRatio, type ThemeName } from './palette';
import { COLORWAYS, gravityShades, paletteFor, parseColorway } from './colorway';

const THEMES: ThemeName[] = ['light', 'dark', 'black'];
const each = (fn: (t: ThemeName, id: (typeof COLORWAYS)[number]['id']) => void) => {
  for (const t of THEMES) for (const c of COLORWAYS) fn(t, c.id);
};
const HEX = /^#[0-9A-F]{6}$/i;

test('Original is exactly the palette the app already had', () => {
  for (const t of THEMES) assert.equal(paletteFor(t, 'original'), PALETTES[t]);
});

test('the founder’s colorways are all there, Original first', () => {
  assert.deepEqual(COLORWAYS.map((c) => c.id), ['original', 'black', 'white', 'gray', 'brown', 'red', 'orange', 'blue', 'pink', 'purple']);
});

test('an unknown or missing colorway falls back to Original', () => {
  assert.equal(parseColorway(null), 'original');
  assert.equal(parseColorway('teal'), 'original');
  assert.equal(parseColorway('pink'), 'pink');
});

test('every colorway × theme has the same keys and real colors', () => {
  const keys = Object.keys(PALETTES.light).sort();
  each((t, id) => {
    const p = paletteFor(t, id);
    assert.deepEqual(Object.keys(p).sort(), keys);
    for (const [k, v] of Object.entries(p)) if (k !== 'line') assert.match(v, HEX, `${t} ${id} ${k}`);
  });
});

test('every colorway × theme meets the WCAG floors Original does', () => {
  each((t, id) => {
    const p = paletteFor(t, id);
    const at = `${t} ${id}`;
    assert.ok(contrastRatio(p.ink, p.ground) >= 7, `${at} body text AAA on the ground`);
    assert.ok(contrastRatio(p.ink, p.surface) >= 7, `${at} body text AAA on a surface`);
    assert.ok(contrastRatio(p.inkSoft, p.ground) >= 4.5, `${at} secondary AA on the ground`);
    assert.ok(contrastRatio(p.inkSoft, p.surface) >= 4.5, `${at} secondary AA on a surface`);
    assert.ok(contrastRatio(p.accentBright, p.surface) >= 3, `${at} accent reads as a control`);
    assert.ok(contrastRatio(p.accentBright, p.ground) >= 3, `${at} accent reads on the ground`);
    assert.ok(contrastRatio(p.onAccent, p.accent) >= 4.5, `${at} onAccent AA on the accent`);
  });
});

test('true black stays black in every colorway', () => {
  for (const c of COLORWAYS) assert.equal(paletteFor('black', c.id).ground, '#000000');
});

test('a colorway really changes the look', () => {
  for (const t of THEMES)
    for (const c of COLORWAYS.slice(1)) assert.notEqual(paletteFor(t, c.id).accentBright, PALETTES[t].accentBright, `${t} ${c.id}`);
  assert.notEqual(paletteFor('light', 'black').ground, paletteFor('light', 'white').ground);
});

test('gravity: five shades, each stronger than the last, text on each AA', () => {
  each((t, id) => {
    const shades = gravityShades(t, id);
    assert.equal(shades.length, 5);
    if (id === 'original') return;
    const p = paletteFor(t, id);
    const vs = shades.map((s) => contrastRatio(s.fill, p.surface));
    assert.ok(vs[0] >= 3, `${t} ${id} Nudge reads on a surface`);
    for (let i = 1; i < 5; i++) assert.ok(vs[i] > vs[i - 1] + 0.8, `${t} ${id} level ${i + 1} is stronger than ${i}`);
    for (const s of shades) assert.ok(contrastRatio(s.on, s.fill) >= 4.5, `${t} ${id} text on ${s.fill}`);
  });
});

test('gravity in Original keeps the wordmark’s characters', () => {
  assert.deepEqual(gravityShades('light', 'original').map((s) => s.fill), ['#C9962E', '#3FAE58', '#1E8F76', '#1FA6C9', '#C9453A']);
});
