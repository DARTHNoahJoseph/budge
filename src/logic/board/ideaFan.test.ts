import test from 'node:test';
import assert from 'node:assert/strict';
import { gravityFromFanKey, ideaFanOptions, urgencyFanOptions } from './ideaFan';
import { URGENCY } from '../folder/urgency';

test('an open idea offers Tuck away first, Done near the top, Urgency beside it, Delete last', () => {
  const keys = ideaFanOptions({ pinned: false, completedAt: null }).map((o) => o.key);
  assert.deepEqual(keys, ['tuck', 'pin', 'done', 'urgency', 'spaces', 'delete']);
});

test('a pinned idea offers Unpin; a finished one Not done; a tucked one Bring back', () => {
  const keys = ideaFanOptions({ pinned: true, completedAt: 1 }, true).map((o) => o.key);
  assert.deepEqual(keys, ['untuck', 'unpin', 'undone', 'urgency', 'spaces', 'delete']);
});

test('only Delete is dangerous, only Urgency opens a second fan, and every option has a name and a symbol', () => {
  const opts = ideaFanOptions({ pinned: false, completedAt: null });
  assert.deepEqual(opts.filter((o) => o.danger).map((o) => o.key), ['delete']);
  assert.deepEqual(opts.filter((o) => o.opens).map((o) => o.key), ['urgency']);
  assert.ok(opts.every((o) => o.label && o.symbol));
  assert.ok(opts.length <= 6); // the fan holds six
});

test('Urgency wears the idea\'s urgency color when it has one', () => {
  assert.equal(ideaFanOptions({ pinned: false, completedAt: null, gravity: 5 }).find((o) => o.key === 'urgency')?.color, URGENCY[4].color);
  assert.equal(ideaFanOptions({ pinned: false, completedAt: null, gravity: null }).find((o) => o.key === 'urgency')?.color, undefined);
});

test('the urgency fan: Nudge … Judge in their colors; the current one checked; Clear only when one is set', () => {
  const none = urgencyFanOptions(null);
  assert.deepEqual(none.map((o) => o.key), ['urgency:1', 'urgency:2', 'urgency:3', 'urgency:4', 'urgency:5']);
  assert.deepEqual(none.map((o) => o.color), URGENCY.map((u) => u.color));
  assert.ok(none.every((o) => !o.on));
  const set = urgencyFanOptions(3);
  assert.equal(set.length, 6);
  assert.equal(set.at(-1)?.key, 'urgency:clear');
  assert.deepEqual(set.filter((o) => o.on).map((o) => o.key), ['urgency:3']);
});

test('fan keys read back as the gravity they set', () => {
  assert.equal(gravityFromFanKey('urgency:1'), 1);
  assert.equal(gravityFromFanKey('urgency:5'), 5);
  assert.equal(gravityFromFanKey('urgency:clear'), null);
  assert.equal(gravityFromFanKey('urgency:9'), undefined);
  assert.equal(gravityFromFanKey('pin'), undefined);
});
