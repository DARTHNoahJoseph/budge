import test from 'node:test';
import assert from 'node:assert/strict';
import { memoSelect, shallowEqual } from './memo';

test('shallowEqual compares arrays and objects one level deep', () => {
  const a = { id: 1 };
  assert.equal(shallowEqual([a], [a]), true);
  assert.equal(shallowEqual([a], [{ id: 1 }]), false);
  assert.equal(shallowEqual({ x: a }, { x: a }), true);
  assert.equal(shallowEqual('a', 'a'), true);
});

test('memoSelect returns the same reference while the result is equal', () => {
  const sel = memoSelect((s: { list: number[] }) => s.list.filter((n) => n > 1), shallowEqual);
  const first = sel({ list: [1, 2, 3] });
  assert.equal(sel({ list: [0, 2, 3] }), first);
  assert.notEqual(sel({ list: [2, 4] }), first);
});
