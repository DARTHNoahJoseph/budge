import test from 'node:test';
import assert from 'node:assert/strict';
import { copyName, restorable } from './copies';

test('restore offers the newest copy from before an import and the newest from before the server copy, newest first', () => {
  const names = [copyName('import', 100), copyName('whole', 300), copyName('import', 200), copyName('whole', 50), 'notes.txt', 'before-other-9.json'];
  assert.deepEqual(restorable(names), [
    { kind: 'whole', name: 'before-whole-300.json', at: 300 },
    { kind: 'import', name: 'before-import-200.json', at: 200 },
  ]);
  assert.deepEqual(restorable([copyName('whole', 7)]).map((c) => c.kind), ['whole'], 'a copy from before the server copy alone is offered');
  assert.deepEqual(restorable([]), []);
});
