import test from 'node:test';
import assert from 'node:assert/strict';
import { LOCK_GRACE_MS, shouldLock } from './lock';

test('locks on launch and after more than the grace period away; never when off', () => {
  assert.equal(shouldLock({ enabled: true, awaySince: null, now: 0, launching: true }), true);
  assert.equal(shouldLock({ enabled: true, awaySince: 1000, now: 1000 + LOCK_GRACE_MS - 1, launching: false }), false);
  assert.equal(shouldLock({ enabled: true, awaySince: 1000, now: 1000 + LOCK_GRACE_MS + 1, launching: false }), true);
  assert.equal(shouldLock({ enabled: false, awaySince: 1000, now: 999999, launching: true }), false);
  assert.equal(shouldLock({ enabled: true, awaySince: null, now: 5000, launching: false }), false);
});
