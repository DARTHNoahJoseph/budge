import test from 'node:test';
import assert from 'node:assert/strict';
import { MENU, currentMenu } from './menu';

test('four entries in order', () => {
  assert.deepEqual(MENU.map((m) => [m.id, m.path, m.symbol]), [
    ['home', '/', 'house'],
    ['today', '/today', 'sun.max'],
    ['calendar', '/calendar', 'calendar'],
    ['settings', '/settings', 'gearshape'],
  ]);
});

test('currentMenu knows the tabs and nothing else', () => {
  assert.equal(currentMenu('/today'), 'today');
  assert.equal(currentMenu('/'), 'home');
  assert.equal(currentMenu('/folder/x'), null);
});
