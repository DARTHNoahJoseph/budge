import test from 'node:test';
import assert from 'node:assert/strict';
import { MENU, currentMenu } from './menu';

test('five entries in order — Home, Today, + Idea in the middle, Calendar, Settings (Spaces live on Home)', () => {
  assert.deepEqual(MENU.map((m) => [m.id, m.label, m.path, m.symbol]), [
    ['home', 'Home', '/', 'house'],
    ['today', 'Today', '/today', 'sun.max'],
    ['idea', 'Idea', '/capture', 'plus'],
    ['calendar', 'Calendar', '/calendar', 'calendar'],
    ['settings', 'Settings', '/settings', 'gearshape'],
  ]);
});

test('Idea is an action, not a page: it is never the page you are on', () => {
  assert.equal(currentMenu('/capture'), null);
});

test('currentMenu knows the tabs and nothing else', () => {
  assert.equal(currentMenu('/today'), 'today');
  assert.equal(currentMenu('/'), 'home');
  assert.equal(currentMenu('/folder/x'), null);
});
