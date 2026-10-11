import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY_PART, legible } from './semantic';
import { PALETTES, contrastRatio } from './palette';

test('each part of the day has its own symbol and color, visible (≥ 3:1) on every ground', () => {
  const parts = Object.values(DAY_PART);
  assert.equal(new Set(parts.map((x) => x.symbol)).size, parts.length);
  assert.equal(new Set(parts.map((x) => x.color)).size, parts.length);
  for (const t of ['light', 'dark', 'black'] as const)
    for (const [k, v] of Object.entries(DAY_PART)) {
      const r = contrastRatio(legible(v.color, PALETTES[t].ground), PALETTES[t].ground);
      assert.ok(r >= 3, `${k} on ${t}: ${r.toFixed(2)}`);
    }
});

test('legible leaves a color that already reads alone, and deepens one that doesn’t only as far as needed', () => {
  assert.equal(legible('#000000', '#FFFFFF'), '#000000');
  const amber = legible('#F5A623', '#F2F4EE');
  assert.ok(contrastRatio(amber, '#F2F4EE') >= 3);
  assert.ok(contrastRatio(amber, '#F2F4EE') < 4.5); // not pushed to black
});
