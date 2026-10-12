import test from 'node:test';
import assert from 'node:assert/strict';
import { sharedToThought } from './shared';

test('shared text becomes the thought; a link keeps its page title and the link', () => {
  assert.equal(sharedToThought({ text: '  Call the plumber tomorrow 9am ', webUrl: null, meta: null }), 'Call the plumber tomorrow 9am');
  assert.equal(sharedToThought({ text: null, webUrl: 'https://example.com/recipe', meta: { title: 'Best lentil soup' } }), 'Best lentil soup https://example.com/recipe');
  assert.equal(sharedToThought({ text: 'https://example.com/a', webUrl: 'https://example.com/a', meta: null }), 'https://example.com/a');
  assert.equal(sharedToThought({ text: null, webUrl: null, meta: null }), null);
});
