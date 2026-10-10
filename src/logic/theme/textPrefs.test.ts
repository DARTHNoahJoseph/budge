/**
 * Text settings: reading what's stored, the board's stylesheet, native sizes.
 * Plain Node — `npm test`.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_TEXT_PREFS,
  FACES,
  boardTextCss,
  nativeText,
  parseTextPrefs,
} from './textPrefs';

test("parseTextPrefs: Budge's own by default; unknown values fall back field by field", () => {
  assert.deepEqual(parseTextPrefs(null), DEFAULT_TEXT_PREFS);
  assert.deepEqual(parseTextPrefs({ face: 'comic', size: 'huge' }), DEFAULT_TEXT_PREFS);
  assert.deepEqual(parseTextPrefs({ face: 'rounded', size: 'nope' }), { face: 'rounded', size: 'default' });
  assert.deepEqual(parseTextPrefs({ face: 'x', size: 'large' }), { face: 'budge', size: 'large' });
});

test("boardTextCss: Budge's own fonts at the default size", () => {
  const css = boardTextCss(DEFAULT_TEXT_PREFS);
  assert.match(css, /--f-display:'Fraunces'/);
  assert.match(css, /--f-body:'Newsreader'/);
  assert.match(css, /--f-mono:'JetBrains Mono'/);
  assert.match(css, /html body\{zoom:1;\}/);
});

test('boardTextCss: another face and size', () => {
  const css = boardTextCss({ face: 'readable', size: 'xlarge' });
  assert.match(css, /--f-body:'Atkinson Hyperlegible'/);
  assert.match(css, /--budge-zoom:1.3;/);
  assert.match(css, /html body\{zoom:1.3;\}/);
  // Nothing in it can close the style element it's put in.
  for (const f of FACES) assert.doesNotMatch(boardTextCss({ face: f.id, size: 'default' }), /<|\}\s*<\/style/);
});

test('nativeText: sizes scale to the half point; families follow the face', () => {
  const t = nativeText({ face: 'classic', size: 'large' });
  assert.equal(t.size(16), 18.5);
  assert.equal(t.heading, 'Georgia');
  assert.equal(nativeText(DEFAULT_TEXT_PREFS).size(16), 16);
  assert.equal(nativeText({ face: 'clean', size: 'default' }).heading, undefined);
});
