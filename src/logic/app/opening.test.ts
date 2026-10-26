import test from 'node:test';
import assert from 'node:assert/strict';
import { BLANKET, INTRO_CALM_MS, INTRO_MS, blanketPath, introEndsAt } from './opening';

test('the opening lasts its length from launch, shorter when calm, never ending before the first screen', () => {
  assert.equal(introEndsAt(1000, 1400, false), 1000 + INTRO_MS);
  assert.equal(introEndsAt(1000, 1400, true), 1000 + INTRO_CALM_MS);
  assert.equal(introEndsAt(1000, 9000, false), 9000);
  assert.ok(INTRO_MS >= 3000 && INTRO_MS <= 5000, 'three to five seconds (founder)');
});

test('a fold is a closed shape: a wave across the whole width, filled to the bottom', () => {
  const d = blanketPath(2, 7, 1.5, 390, 844);
  assert.ok(d.startsWith('M0 '));
  assert.ok(d.endsWith('L390 844 L0 844 Z'));
  assert.equal((d.match(/[ML]/g) ?? []).length, BLANKET.steps + 1 + 2);
  assert.ok(!/NaN/.test(d));
});

test('the blanket moves with time, billows more on the right, and folds stay in order down the screen', () => {
  assert.notEqual(blanketPath(1, 7, 0, 390, 844), blanketPath(1, 7, 0.5, 390, 844));
  const ys = (d: string) => [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].slice(0, BLANKET.steps + 1).map((m) => Number(m[2]));
  const swing = (side: 'left' | 'right') => {
    const per = Array.from({ length: 40 }, (_, k) => ys(blanketPath(3, 7, k * 0.2, 390, 844)));
    const col = side === 'left' ? 1 : BLANKET.steps - 1;
    const v = per.map((r) => r[col]);
    return Math.max(...v) - Math.min(...v);
  };
  assert.ok(swing('right') > swing('left'));
  const mean = (i: number) => ys(blanketPath(i, 7, 0, 390, 844)).reduce((a, b) => a + b, 0) / (BLANKET.steps + 1);
  for (let i = 1; i < 7; i++) assert.ok(mean(i) > mean(i - 1), `fold ${i} below fold ${i - 1}`);
});
