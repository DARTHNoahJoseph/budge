import test from 'node:test';
import assert from 'node:assert/strict';
import { readBudge1 } from './read';
import { S } from '../../strings';

const file = (over: Record<string, unknown> = {}, board: Record<string, unknown> = {}) =>
  JSON.stringify({
    kind: 'budge-board',
    version: 1,
    exportedAt: '2026-10-01T00:00:00Z',
    board: { ideas: {}, daylogs: {}, ...board },
    ...over,
  });

const fails = (text: string, message: string) => assert.deepEqual(readBudge1(text), { ok: false, message });

test('text that is not JSON is unreadable', () => {
  fails('{', S.budge1.unreadable);
});

test('JSON that is not a Budge export is not Budge 1', () => {
  fails('[]', S.budge1.notBudge1);
  fails('{"kind":"x"}', S.budge1.notBudge1);
  fails('null', S.budge1.notBudge1);
});

test('a Budge 2 export is pointed at the Budge 2 import', () => {
  fails('{"app":"budge-2","version":5,"tables":{}}', S.budge1.isBudge2);
});

test('versions: newer is told apart from nonsense', () => {
  fails(file({ version: 2 }), S.budge1.newer);
  fails(file({ version: 0 }), S.budge1.notBudge1);
  fails(file({ version: '1' }), S.budge1.notBudge1);
});

test('a board with the wrong shape is damaged', () => {
  fails(file({}, { ideas: [] }), S.budge1.damaged);
  fails(JSON.stringify({ kind: 'budge-board', version: 1, board: { ideas: {} } }), S.budge1.damaged);
  fails(file({}, { spaces: 'x' }), S.budge1.damaged);
  fails(file({}, { ideas: { a: null } }), S.budge1.damaged);
  fails(JSON.stringify({ kind: 'budge-board', version: 1 }), S.budge1.damaged);
});

test('a minimal valid file reads, with spaces defaulting to empty', () => {
  const r = readBudge1(file({}, { ideas: { a: { title: 'Gym' } }, daylogs: { '2026-10-01': { text: 'hi' } } }));
  assert.ok(r.ok);
  if (r.ok) {
    assert.deepEqual(r.board.spaces, {});
    assert.deepEqual(r.board.ideas, { a: { title: 'Gym' } });
    assert.deepEqual(r.board.daylogs, { '2026-10-01': { text: 'hi' } });
  }
});

test('a non-object day log or space entry is dropped, not fatal; a non-object idea is still damaged', () => {
  const r = readBudge1(file({}, {
    ideas: { a: { title: 'Gym' } },
    daylogs: { '2026-10-01': { text: 'hi' }, '2026-10-02': 'oops', '2026-10-03': null, '2026-10-04': [] },
    spaces: { s1: { name: 'Fitness' }, s2: 7, s3: null },
  }));
  assert.ok(r.ok);
  if (r.ok) {
    assert.deepEqual(r.board.daylogs, { '2026-10-01': { text: 'hi' } });
    assert.deepEqual(r.board.spaces, { s1: { name: 'Fitness' } });
  }
  fails(file({}, { ideas: { a: { title: 'Gym' }, b: 'x' } }), S.budge1.damaged);
});
