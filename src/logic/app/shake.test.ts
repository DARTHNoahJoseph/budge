import test from 'node:test';
import assert from 'node:assert/strict';
import { createShakeDetector } from './shake';

const still = { x: 0, y: -1, z: 0 };
const jolt = { x: 2.6, y: -1, z: 0.4 };

test('two strong jolts close together are a shake', () => {
  const d = createShakeDetector();
  assert.equal(d.sample(still, 0), false);
  assert.equal(d.sample(jolt, 100), false);
  assert.equal(d.sample(jolt, 300), true);
});

test('one jolt, or jolts far apart, are not', () => {
  const d = createShakeDetector();
  assert.equal(d.sample(jolt, 0), false);
  assert.equal(d.sample(jolt, 1500), false);
});

test('after a shake it rests, so one shake asks once', () => {
  const d = createShakeDetector();
  d.sample(jolt, 0);
  assert.equal(d.sample(jolt, 200), true);
  assert.equal(d.sample(jolt, 400), false);
  assert.equal(d.sample(jolt, 600), false);
  d.sample(jolt, 3000);
  assert.equal(d.sample(jolt, 3200), true);
});

test('one swing sampled twice is not a shake', () => {
  const d = createShakeDetector();
  assert.equal(d.sample(jolt, 0), false);
  assert.equal(d.sample(jolt, 60), false);
  assert.equal(d.sample(jolt, 300), true);
});
