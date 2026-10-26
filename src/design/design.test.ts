import test from 'node:test';
import assert from 'node:assert/strict';
import { PALETTES, contrastRatio, type ThemeName } from './palette';
import { mixHex } from './tint';
import { URGENCY } from '../logic/folder/urgency';
import { TYPE } from './type';
import { DOCK, SPRINGS, dampingRatio } from './motion';

const THEMES: ThemeName[] = ['light', 'dark', 'black'];

test('every palette has the same keys', () => {
  const keys = Object.keys(PALETTES.light).sort();
  for (const t of THEMES) assert.deepEqual(Object.keys(PALETTES[t]).sort(), keys);
});

test('contrastRatio of black on white is 21', () => {
  assert.ok(Math.abs(contrastRatio('#000000', '#FFFFFF') - 21) < 0.01);
});

test('body text is AAA on every ground', () => {
  for (const t of THEMES) assert.ok(contrastRatio(PALETTES[t].ink, PALETTES[t].ground) >= 7, t);
});

test('secondary text is AA on every ground', () => {
  for (const t of THEMES) assert.ok(contrastRatio(PALETTES[t].inkSoft, PALETTES[t].ground) >= 4.5, t);
});

test('the accent reads as a control on every surface', () => {
  for (const t of THEMES) assert.ok(contrastRatio(PALETTES[t].accentBright, PALETTES[t].surface) >= 3, t);
});

test('onAccent is AA on the accent', () => {
  for (const t of THEMES) assert.ok(contrastRatio(PALETTES[t].onAccent, PALETTES[t].accent) >= 4.5, t);
});

test('true black has a black ground', () => {
  assert.equal(PALETTES.black.ground, '#000000');
});

test('snappy never overshoots', () => {
  assert.ok(dampingRatio(SPRINGS.snappy) >= 1);
});

test('calm is soft but settles', () => {
  const r = dampingRatio(SPRINGS.calm);
  assert.ok(r >= 0.6 && r <= 0.95, String(r));
});

test('type sizes never go below 12 and line heights exceed sizes', () => {
  for (const [name, t] of Object.entries(TYPE)) {
    assert.ok(t.size >= 12, name);
    assert.ok(t.lineHeight > t.size, name);
  }
});

test('the folder button\'s 12% urgency fill keeps ink readable in every theme', () => {
  for (const t of THEMES) for (const u of URGENCY) {
    const fill = mixHex(PALETTES[t].surface, u.color, 0.12);
    assert.ok(contrastRatio(PALETTES[t].ink, fill) >= 4.5, `${t} ${u.key}`);
    assert.ok(contrastRatio(PALETTES[t].inkSoft, fill) >= 4.5, `${t} ${u.key} inkSoft`);
  }
});

test('the tuck dock leaps past its place and lands with a bounce that still settles', () => {
  assert.ok(dampingRatio(DOCK.land) < 1, 'overshoots on landing');
  assert.ok(dampingRatio(DOCK.land) > 0.25, 'but settles quickly');
  assert.ok(dampingRatio(DOCK.sway) < 1 && dampingRatio(DOCK.sway) > 0.2, 'sways, then stands still');
  assert.ok(DOCK.from > DOCK.leap && DOCK.squash < 1 && DOCK.squash > 0.85);
});
