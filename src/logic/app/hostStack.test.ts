import test from 'node:test';
import assert from 'node:assert/strict';
import { createHostStack } from './hostStack';

test('the newest host is on top, and removing it uncovers the one below', () => {
  const s = createHostStack<string>();
  const offRoot = s.add('root');
  const offSheet = s.add('sheet');
  assert.equal(s.top(), 'sheet');
  offSheet();
  assert.equal(s.top(), 'root');
  offRoot();
  assert.equal(s.top(), undefined);
});

test('removing a host that is not on top keeps the top', () => {
  const s = createHostStack<string>();
  const offA = s.add('a');
  s.add('b');
  offA();
  assert.equal(s.top(), 'b');
});
