import test from 'node:test';
import assert from 'node:assert/strict';
import { noteToAdd, DOUBLE_ADD_MS } from './addNote';

test('the add box gives its text, trimmed', () => {
  assert.equal(noteToAdd('  Call the venue  ', null, 1000), 'Call the venue');
});

test('blank or spaces-only text is never a note', () => {
  assert.equal(noteToAdd('', null, 1000), null);
  assert.equal(noteToAdd('   \n\t ', null, 1000), null);
});

test('the same text twice in a moment is one note (a double tap, or ✓ then the keyboard closing)', () => {
  const last = { text: 'Call the venue', at: 1000 };
  assert.equal(noteToAdd('Call the venue', last, 1000 + DOUBLE_ADD_MS - 1), null);
  assert.equal(noteToAdd('Call the venue ', last, 1200), null, 'trimmed before comparing');
});

test('the same text again later is a new note; different text right away is too', () => {
  const last = { text: 'Call the venue', at: 1000 };
  assert.equal(noteToAdd('Call the venue', last, 1000 + DOUBLE_ADD_MS), 'Call the venue');
  assert.equal(noteToAdd('Book the room', last, 1001), 'Book the room');
});

test('long text is kept whole', () => {
  const long = 'x'.repeat(5000);
  assert.equal(noteToAdd(long, null, 1), long);
});
