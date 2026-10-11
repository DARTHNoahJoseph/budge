import test from 'node:test';
import assert from 'node:assert/strict';
import { createDropTargets } from './targets';

test('dropping the orb asks each place in turn; the first that takes it wins; none → the orb just moves', async () => {
  const t = createDropTargets();
  const got: string[] = [];
  t.add(async (p) => (p.y < 100 ? () => got.push(`chip@${p.x}`) : null));
  const off = t.add(async () => () => got.push('everything'));
  assert.equal(await t.drop({ x: 5, y: 50 }), true);
  assert.deepEqual(got, ['chip@5']);
  off();
  assert.equal(await t.drop({ x: 5, y: 500 }), false);
  assert.deepEqual(got, ['chip@5']);
});

test('a place that fails to answer is skipped', async () => {
  const t = createDropTargets();
  t.add(async () => {
    throw new Error('gone');
  });
  assert.equal(await t.drop({ x: 0, y: 0 }), false);
});
