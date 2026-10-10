import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSerial } from './serial';

test('serialized tasks run one at a time, in call order', async () => {
  const serial = createSerial();
  const log: string[] = [];
  const slow = (name: string, ms: number) => () =>
    new Promise<string>((r) => {
      log.push(`start ${name}`);
      setTimeout(() => {
        log.push(`end ${name}`);
        r(name);
      }, ms);
    });
  const results = await Promise.all([serial(slow('a', 20)), serial(slow('b', 1))]);
  assert.deepEqual(results, ['a', 'b']);
  assert.deepEqual(log, ['start a', 'end a', 'start b', 'end b']);
});

test('a failing task does not block the next one', async () => {
  const serial = createSerial();
  await assert.rejects(
    serial(async () => {
      throw new Error('x');
    }),
  );
  assert.equal(await serial(async () => 'ok'), 'ok');
});
