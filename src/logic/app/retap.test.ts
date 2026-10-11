import test from 'node:test';
import assert from 'node:assert/strict';
import { createRetap } from './retap';

test('a re-tap reaches the page listening for it, and only that page', () => {
  const r = createRetap();
  const got: string[] = [];
  r.on('/', () => got.push('home'));
  r.on('/today', () => got.push('today'));
  assert.equal(r.emit('/today'), true);
  assert.deepEqual(got, ['today']);
  assert.equal(r.emit('/calendar'), false);
});

test('the newest listener for a page wins; when it goes, the one before comes back', () => {
  const r = createRetap();
  const got: string[] = [];
  r.on('/', () => got.push('a'));
  const off = r.on('/', () => got.push('b'));
  r.emit('/');
  off();
  r.emit('/');
  assert.deepEqual(got, ['b', 'a']);
});
