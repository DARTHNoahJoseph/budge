import test from 'node:test';
import assert from 'node:assert/strict';
import { withoutMentions } from './mentions';

test('withoutMentions takes "@Space" words out, any case, and leaves the rest', () => {
  assert.equal(withoutMentions('lift @Gym tomorrow 6pm', ['Gym']), 'lift tomorrow 6pm');
  assert.equal(withoutMentions('@work plan @Home', ['Work', 'Home']), 'plan');
  assert.equal(withoutMentions('email @Gymnasium', ['Gym']), 'email @Gymnasium', 'only whole names');
  assert.equal(withoutMentions('call @Mom (2)! today', ['Mom (2)!']), 'call today', 'names with symbols');
  assert.equal(withoutMentions('note', []), 'note');
});
