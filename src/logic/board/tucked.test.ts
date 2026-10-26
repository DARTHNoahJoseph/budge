import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTucked, withTucked } from './tucked';

const all = () => true;

test('parseTucked reads a list of ids and survives junk', () => {
  assert.deepEqual([...parseTucked('["a","b","a"]')], ['a', 'b']);
  assert.deepEqual([...parseTucked(undefined)], []);
  assert.deepEqual([...parseTucked('not json')], []);
  assert.deepEqual([...parseTucked('{"a":1}')], []);
  assert.deepEqual([...parseTucked('["a",3,null,""]')], ['a']);
});

test('withTucked tucks and brings back; null when nothing changes', () => {
  const one = withTucked(undefined, ['b'], true, all);
  assert.equal(one, '["b"]');
  assert.equal(withTucked(one, ['b'], true, all), null, 'already tucked');
  assert.equal(withTucked(one, ['a'], false, all), null, 'was never tucked');
  assert.equal(withTucked(one, ['a'], true, all), '["a","b"]');
  assert.equal(withTucked('["a","b"]', ['a'], false, all), '["b"]');
});

test('withTucked drops ideas that are gone, and never tucks one that does not exist', () => {
  const exists = (id: string) => id !== 'gone';
  assert.equal(withTucked('["gone","a"]', ['b'], true, exists), '["a","b"]');
  assert.equal(withTucked(undefined, ['gone'], true, exists), null);
});
