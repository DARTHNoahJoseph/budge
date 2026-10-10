import test from 'node:test';
import assert from 'node:assert/strict';
import { introSteps, SPACE_SUGGESTIONS } from './intro';

test('six steps when the first idea has a time — the last one asks about touches', () => {
  assert.deepEqual(introSteps({ firstHasTime: true }), ['hello', 'idea', 'space', 'orb', 'checkin', 'day+touches']);
});

test('without a time, the day step does not ask about touches (no reason to yet)', () => {
  assert.deepEqual(introSteps({ firstHasTime: false }), ['hello', 'idea', 'space', 'orb', 'checkin', 'day']);
});

test('space suggestions are plain and few', () => {
  assert.deepEqual(SPACE_SUGGESTIONS.map((s) => s.name), ['Work', 'Home', 'Health']);
});
