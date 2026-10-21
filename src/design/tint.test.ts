import test from 'node:test';
import assert from 'node:assert/strict';
import { CHARACTER, PALETTES, contrastRatio, type ThemeName } from './palette';
import { mixHex, tintGround, TINT } from './tint';

const THEMES: ThemeName[] = ['light', 'dark', 'black'];

test('a Space tints the ground softly; text keeps the same contrast bar as everywhere else', () => {
  for (const t of THEMES) {
    for (const c of Object.values(CHARACTER)) {
      const g = tintGround(PALETTES[t].ground, c, t);
      assert.ok(contrastRatio(PALETTES[t].ink, g) >= 7, `${t} ${c} body`);
      assert.ok(contrastRatio(PALETTES[t].inkSoft, g) >= 4.5, `${t} ${c} secondary`);
    }
  }
});

test('mixes by a small amount', () => {
  assert.equal(tintGround('#000000', '#FFFFFF', 'dark'), '#' + Math.round(255 * TINT).toString(16).padStart(2, '0').repeat(3).toUpperCase());
});

test('true black stays black (that’s the point of it); a color that isn’t #rrggbb leaves the ground as it is', () => {
  assert.equal(tintGround('#000000', CHARACTER.budge, 'black'), '#000000');
  assert.equal(tintGround('#F2F4EE', 'teal', 'light'), '#F2F4EE');
});

test('mixHex: 0 is the first color, 1 the second, halfway between; junk returns the first', () => {
  assert.equal(mixHex('#000000', '#FFFFFF', 0), '#000000');
  assert.equal(mixHex('#000000', '#FFFFFF', 1), '#FFFFFF');
  assert.equal(mixHex('#000000', '#FFFFFF', 0.5), '#808080');
  assert.equal(mixHex('#EAEEE8', '#0C201C', 0.12), '#CFD5D0');
  assert.equal(mixHex('rgba(0,0,0,0.1)', '#FFFFFF', 0.5), 'rgba(0,0,0,0.1)');
});
