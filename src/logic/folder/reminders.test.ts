import test from 'node:test';
import assert from 'node:assert/strict';
import { remindersToLines } from './reminders';

test('open reminders become checklist lines (blank ones skipped), with notes as a line under them', () => {
  assert.deepEqual(
    remindersToLines([
      { title: 'Milk', notes: null, completed: false },
      { title: '  ', notes: null, completed: false },
      { title: 'Call the bank', notes: 'about the card', completed: false },
      { title: 'Done already', notes: null, completed: true },
    ]),
    [
      { kind: 'check', body: 'Milk' },
      { kind: 'check', body: 'Call the bank' },
      { kind: 'text', body: 'about the card' },
    ],
  );
});
