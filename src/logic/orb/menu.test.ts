import test from 'node:test';
import assert from 'node:assert/strict';
import { MENU, currentMenu } from './menu';

test('five entries in order; Spaces opens its own ring rather than a page', () => {
  assert.deepEqual(MENU.map((m) => [m.id, m.path, m.symbol]), [
    ['home', '/', 'house'],
    ['spaces', null, 'square.grid.2x2'],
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
