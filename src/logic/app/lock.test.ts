import test from 'node:test';
import assert from 'node:assert/strict';
import { LOCK_GRACE_MS, afterFailure, lockMethod, lockStart, lockStep, shouldLock } from './lock';

test('locks on launch and after more than the grace period away; never when off', () => {
  assert.equal(shouldLock({ enabled: true, awaySince: null, now: 0, launching: true }), true);
  assert.equal(shouldLock({ enabled: true, awaySince: 1000, now: 1000 + LOCK_GRACE_MS - 1, launching: false }), false);
  assert.equal(shouldLock({ enabled: true, awaySince: 1000, now: 1000 + LOCK_GRACE_MS + 1, launching: false }), true);
  assert.equal(shouldLock({ enabled: false, awaySince: 1000, now: 999999, launching: true }), false);
  assert.equal(shouldLock({ enabled: true, awaySince: null, now: 5000, launching: false }), false);
});

test('a clock that went backwards while away locks (it cannot be trusted to say how long)', () => {
  assert.equal(shouldLock({ enabled: true, awaySince: 10_000, now: 5_000, launching: false }), true);
});

test('launch: locked only when the lock is on', () => {
  assert.deepEqual(lockStart(true), { locked: true, awaySince: null });
  assert.deepEqual(lockStart(false), { locked: false, awaySince: null });
});

test('away a short while: still open; away longer: locked; unlocking opens and forgets the time away', () => {
  let s = lockStart(false);
  s = lockStep(s, { type: 'background', at: 1000 }, true);
  assert.deepEqual(s, { locked: false, awaySince: 1000 });
  s = lockStep(s, { type: 'active', at: 1000 + 30_000 }, true);
  assert.deepEqual(s, { locked: false, awaySince: null });
  s = lockStep(s, { type: 'background', at: 100_000 }, true);
  s = lockStep(s, { type: 'active', at: 100_000 + LOCK_GRACE_MS + 1 }, true);
  assert.deepEqual(s, { locked: true, awaySince: null });
  s = lockStep(s, { type: 'unlocked' }, true);
  assert.deepEqual(s, { locked: false, awaySince: null });
});

test('the first time it went away counts (a second background does not restart the clock)', () => {
  let s = lockStep(lockStart(false), { type: 'background', at: 0 }, true);
  s = lockStep(s, { type: 'background', at: LOCK_GRACE_MS }, true);
  s = lockStep(s, { type: 'active', at: LOCK_GRACE_MS + 1 }, true);
  assert.equal(s.locked, true);
});

test('locked stays locked through coming back; only unlocking opens it', () => {
  let s = lockStart(true);
  s = lockStep(s, { type: 'background', at: 0 }, true);
  s = lockStep(s, { type: 'active', at: 10 }, true);
  assert.equal(s.locked, true);
});

test('turning the lock off opens it; with the lock off, nothing locks', () => {
  assert.equal(lockStep(lockStart(true), { type: 'active', at: 0 }, false).locked, false);
  let s = lockStep(lockStart(false), { type: 'background', at: 0 }, false);
  s = lockStep(s, { type: 'active', at: 10 * LOCK_GRACE_MS }, false);
  assert.equal(s.locked, false);
});

test('a phone that can no longer check who you are never shuts you out; a cancel stays locked', () => {
  for (const e of ['not_enrolled', 'passcode_not_set', 'not_available']) assert.equal(afterFailure(e), 'open');
  for (const e of ['user_cancel', 'system_cancel', 'app_cancel', 'authentication_failed', 'lockout', 'unknown', undefined]) assert.equal(afterFailure(e), 'stay');
});

test('names the way the phone checks: Face ID, Touch ID, else passcode', () => {
  assert.equal(lockMethod({ face: true, finger: false }), 'Face ID');
  assert.equal(lockMethod({ face: false, finger: true }), 'Touch ID');
  assert.equal(lockMethod({ face: false, finger: false }), 'passcode');
});
