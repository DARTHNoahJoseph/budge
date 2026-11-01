import test from 'node:test';
import assert from 'node:assert/strict';
import { BUTTON_SHAPE, CARD_SHAPE, folderPath, folderTabPath, shapedFolderPath } from './shape';

const SIZES: [number, number][] = [[40, 30], [390, 80], [2000, 400]];

test('folderPath is a closed path', () => {
  for (const [w, h] of SIZES) {
    const d = folderPath(w, h);
    assert.ok(d.startsWith('M'), d);
    assert.ok(d.endsWith('Z'), d);
  }
});

test('folderPath stays inside the box, stroke included', () => {
  for (const [w, h] of SIZES) {
    const points: [number, number][] = [];
    for (const seg of folderPath(w, h).match(/[MLA][^MLAZ]*/g) ?? []) {
      const v = seg.slice(1).trim().split(/\s+/).map(Number);
      assert.ok(v.every((x) => !Number.isNaN(x)));
      points.push(seg[0] === 'A' ? [v[5], v[6]] : [v[0], v[1]]);
    }
    for (const [x, y] of points) {
      assert.ok(x >= 0.9 && x <= w - 0.9, `${w}x${h}: x ${x}`);
      assert.ok(y >= 0.9 && y <= h - 0.9, `${w}x${h}: y ${y}`);
    }
  }
});

test('folderPath: the tab is 36% of the width, at most 150, and its top is 10 above the body', () => {
  const d = folderPath(390, 80, 2);
  // tab right edge at x = 1 + 140.4 → the slope ends there at the body top (y = 1 + 10)
  assert.ok(d.includes('L141.4 11'), d);
  const wide = folderPath(2000, 400, 2);
  assert.ok(wide.includes('L151 11'), wide);
});

test('folderPath with the card\'s shape: a taller tab, still inside the box', () => {
  const d = shapedFolderPath(390, 600, 2, CARD_SHAPE);
  assert.ok(d.startsWith('M') && d.endsWith('Z'));
  assert.ok(d.includes(` ${1 + CARD_SHAPE.tab}`), 'the body starts a tab-height down');
});

test('folderTabPath is the tab alone: from the body\'s top up to the tip and back, closed', () => {
  const d = folderTabPath(390, 1.8);
  assert.ok(d.startsWith('M0.9 10.9'), d);
  assert.ok(d.endsWith('Z'));
  const ys = [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[2]));
  assert.ok(Math.max(...ys) <= 10.9 && Math.min(...ys) >= 0.9);
});

test('shapedFolderPath with the button\'s proportions draws exactly folderPath', () => {
  for (const [w, h] of SIZES) assert.equal(shapedFolderPath(w, h, 1.8, BUTTON_SHAPE), folderPath(w, h, 1.8));
});
