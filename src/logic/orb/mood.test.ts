import test from 'node:test';
import assert from 'node:assert/strict';
import { createSignal } from './mood';

test('a signal reaches everyone listening, and stops reaching those who left', () => {
  const s = createSignal();
  let a = 0;
  let b = 0;
  const offA = s.on(() => a++);
  s.on(() => b++);
  s.emit();
  offA();
  s.emit();
  assert.deepEqual([a, b], [1, 2]);
});
