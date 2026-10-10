import test from 'node:test';
import assert from 'node:assert/strict';
import { openNodeSql } from './sqlNode';
import { createStore } from './store';

test('marking a folder done moves it off the board, with one Undo', () => {
  const s = createStore(openNodeSql(':memory:'));
  const f = s.createFolder({ title: 'Taxes' })!;
  assert.equal(s.setDone(f.id, true), true);
  assert.ok(s.getState().folders[f.id].completedAt);
  assert.equal(s.undoLabel(), 'Marked done');
  assert.equal(s.undo(), 'Marked done');
  assert.equal(s.getState().folders[f.id].completedAt, null);
});

test('a done folder can be brought back', () => {
  const s = createStore(openNodeSql(':memory:'));
  const f = s.createFolder({ title: 'Taxes' })!;
  s.setDone(f.id, true);
  assert.equal(s.setDone(f.id, false), true);
  assert.equal(s.getState().folders[f.id].completedAt, null);
  assert.equal(s.setDone(f.id, false), false);
});

test('undoLabel names the newest action, or null', () => {
  const s = createStore(openNodeSql(':memory:'));
  assert.equal(s.undoLabel(), null);
  s.createFolder({ title: 'x' });
  assert.equal(s.undoLabel(), 'Made a folder');
});

test('undoAge says how long ago the newest action was', () => {
  let t = 1000;
  const s = createStore(openNodeSql(':memory:'), { now: () => t });
  assert.equal(s.undoAge(), null);
  s.createFolder({ title: 'x' });
  t = 61_000;
  assert.equal(s.undoAge(), 60_000);
});
