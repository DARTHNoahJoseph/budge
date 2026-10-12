import test from 'node:test';
import assert from 'node:assert/strict';
import { understand, spokenNumbers } from './understand';

const NOW = new Date(2026, 9, 12, 8, 0); // Monday 12 Oct 2026, 8am
const ctx = (over: Partial<Parameters<typeof understand>[1]> = {}) => ({
  now: NOW,
  spaces: [{ id: 'w', name: 'Work' }, { id: 'h', name: 'Health' }],
  folders: [{ id: 'g', title: 'Groceries' }, { id: 'wk', title: 'Work' }],
  ...over,
});
const dates = (u: ReturnType<typeof understand>) => (u.kind === 'plan' ? u.plan.schedules.map((s) => `${s.date ?? 'w' + s.days.join('')}@${s.startMinute}+${s.durationMinutes}`) : []);

test('spoken numbers and times become ones Budge reads', () => {
  assert.equal(spokenNumbers('nine to five'), '9 to 5');
  assert.equal(spokenNumbers('ten thirty a.m. till two p.m.'), '10:30 am till 2 pm');
  assert.equal(spokenNumbers('for the next two weeks'), 'for the next 2 weeks');
  assert.equal(spokenNumbers("seven o'clock"), '7');
  assert.equal(spokenNumbers('quarter past nine'), '9:15');
  assert.equal(spokenNumbers('half past six'), '6:30');
});

test('the founder’s example: a work schedule for the next two weeks, into the Work space', () => {
  const u = understand(
    'Hey Budge, I need to put my work schedule into my work space for the next two weeks. Monday and Wednesday nine to five, and Friday ten to two.',
    ctx({ folders: [] }),
  );
  assert.equal(u.kind, 'plan');
  if (u.kind !== 'plan') return;
  assert.deepEqual(u.plan.space, { id: 'w' });
  assert.deepEqual(u.plan.folder, { title: 'Work' });
  assert.deepEqual(dates(u), [
    '2026-10-12@540+480', '2026-10-14@540+480', '2026-10-16@600+240',
    '2026-10-19@540+480', '2026-10-21@540+480', '2026-10-23@600+240',
  ]);
  assert.match(u.summary.join(' | '), /Work/);
  assert.match(u.summary.join(' | '), /6 times/);
});

test('an existing folder with that name is added to, not doubled', () => {
  const u = understand('Put my work schedule in Work for next week: Tuesday 8 to 4', ctx());
  assert.equal(u.kind, 'plan');
  if (u.kind !== 'plan') return;
  assert.deepEqual(u.plan.folder, { id: 'wk' });
  assert.deepEqual(dates(u), ['2026-10-20@480+480']);
});

test('without a span of weeks, days repeat every week', () => {
  const u = understand('Piano every Tuesday and Thursday 6 to 7 pm', ctx());
  assert.equal(u.kind, 'plan');
  if (u.kind !== 'plan') return;
  assert.deepEqual(u.plan.folder, { title: 'Piano' });
  assert.deepEqual(dates(u), ['w24@1080+60']);
});

test('a space that doesn’t exist yet is made', () => {
  const u = understand('Add my gym schedule to my fitness space: Mondays 6am', ctx());
  assert.equal(u.kind, 'plan');
  if (u.kind !== 'plan') return;
  assert.deepEqual(u.plan.space, { name: 'Fitness' });
  assert.deepEqual(u.plan.folder, { title: 'Gym' });
  assert.deepEqual(dates(u), ['w1@360+null']);
});

test('a list into a folder: each item a checklist line', () => {
  const u = understand('Add milk, eggs and bread to my groceries', ctx());
  assert.equal(u.kind, 'plan');
  if (u.kind !== 'plan') return;
  assert.deepEqual(u.plan.folder, { id: 'g' });
  assert.deepEqual(u.plan.lines, [{ kind: 'check', body: 'Milk' }, { kind: 'check', body: 'Eggs' }, { kind: 'check', body: 'Bread' }]);
  assert.deepEqual(u.plan.schedules, []);
});

test('a list into a folder that doesn’t exist makes it', () => {
  const u = understand('add passport and charger to the packing list', ctx());
  assert.equal(u.kind, 'plan');
  if (u.kind !== 'plan') return;
  assert.deepEqual(u.plan.folder, { title: 'Packing list' });
  assert.equal(u.plan.lines.length, 2);
});

test('making a Space', () => {
  const u = understand('Budge, make a new space called Side projects', ctx());
  assert.deepEqual(u, { kind: 'space', name: 'Side projects', summary: ['A new Space: Side projects'] });
  assert.equal(understand('create a space for health', ctx()).kind, 'nothing'); // exists already
});

test('anything else is a thought, read like Capture reads it', () => {
  const u = understand('Call mom tomorrow at 5 pm', ctx());
  assert.equal(u.kind, 'plan');
  if (u.kind !== 'plan') return;
  assert.deepEqual(u.plan.folder, { title: 'Call mom' });
  assert.deepEqual(dates(u), ['2026-10-13@1020+null']);
  assert.equal(u.plan.space, undefined);
});

test('a thought into a space', () => {
  const u = understand('book the dentist next friday in my health space', ctx());
  assert.equal(u.kind, 'plan');
  if (u.kind !== 'plan') return;
  assert.deepEqual(u.plan.space, { id: 'h' });
  assert.deepEqual(u.plan.folder, { title: 'Book the dentist' });
});

test('nothing said, nothing done', () => {
  assert.deepEqual(understand('   ', ctx()), { kind: 'nothing' });
  assert.deepEqual(understand('hey budge', ctx()), { kind: 'nothing' });
});

test('a shift today that already started is left out of the span; one later today is kept', () => {
  const late = new Date(2026, 9, 12, 12, 0); // Monday noon
  const u = understand('my work schedule for this week in work: monday 9 to 5, monday 6 to 9 pm, tuesday 9 to 5', ctx({ now: late, folders: [] }));
  assert.deepEqual(dates(u), ['2026-10-12@1080+180', '2026-10-13@540+480']);
});

test('a range of days: "Monday through Friday"', () => {
  const u = understand('my work schedule in my work space for next week, Monday through Friday 9 to 5', ctx({ folders: [] }));
  assert.deepEqual(dates(u), ['2026-10-19@540+480', '2026-10-20@540+480', '2026-10-21@540+480', '2026-10-22@540+480', '2026-10-23@540+480']);
});

test('typed short: "work shifts mon wed 9-5, sat 10am-4pm next 2 weeks @work"', () => {
  const u = understand('my work shifts mon wed 9-5, sat 10am-4pm next 2 weeks @work', ctx({ folders: [] }));
  assert.equal(u.kind, 'plan');
  if (u.kind !== 'plan') return;
  assert.deepEqual(u.plan.space, { id: 'w' });
  assert.deepEqual(dates(u), [
    '2026-10-12@540+480', '2026-10-14@540+480', '2026-10-17@600+360',
    '2026-10-19@540+480', '2026-10-21@540+480', '2026-10-24@600+360',
  ]);
});

test('the summary says it plainly, with the first few times', () => {
  const u = understand('Put my work schedule into my work space for the next two weeks. Monday and Wednesday nine to five, and Friday ten to two.', ctx({ folders: [] }));
  assert.deepEqual(u.kind === 'plan' ? u.summary : [], [
    'In Work',
    'A new folder: Work',
    '6 times: Today · 9am–5pm; Wed, Oct 14 · 9am–5pm; Fri, Oct 16 · 10am–2pm; Mon, Oct 19 · 9am–5pm; and 2 more',
  ]);
});

test('the buttons, by voice: pin, unpin, mark done, move to a Space, open — on folders that exist', () => {
  const c = ctx({ folders: [{ id: 'g', title: 'Groceries' }, { id: 'd', title: 'Dentist appointment' }] });
  assert.deepEqual(understand('pin groceries', c), { kind: 'action', action: 'pin', folderId: 'g', summary: ['Pin Groceries'] });
  assert.deepEqual(understand('Budge, unpin my groceries', c), { kind: 'action', action: 'unpin', folderId: 'g', summary: ['Unpin Groceries'] });
  assert.deepEqual(understand('mark the dentist appointment as done', c), { kind: 'action', action: 'done', folderId: 'd', summary: ['Mark Dentist appointment done'] });
  assert.deepEqual(understand('move groceries to my health space', c), { kind: 'action', action: 'space', folderId: 'g', spaceId: 'h', summary: ['Add Groceries to Health'] });
  assert.deepEqual(understand('open groceries', c), { kind: 'action', action: 'open', folderId: 'g', summary: ['Open Groceries'] });
  // A folder name not there: it's a thought, not a button.
  assert.equal(understand('pin the laundry', c).kind, 'plan');
});

// ——— from the review ———

test('times with minutes: "9:30", "nine thirty", "5 30", "9 to 5:30"', () => {
  const c = ctx();
  assert.deepEqual([understand('dentist tomorrow at 9:30', c)].map((u) => u.kind === 'plan' && [u.plan.folder, dates(u)]), [[{ title: 'Dentist' }, ['2026-10-13@570+null']]]);
  assert.deepEqual([understand('dentist tomorrow at nine thirty am', c)].map((u) => u.kind === 'plan' && dates(u)), [['2026-10-13@570+null']]);
  const call = understand('call mom at 5 30 pm', c);
  assert.deepEqual(call.kind === 'plan' && [call.plan.folder, dates(call)], [{ title: 'Call mom' }, ['2026-10-12@1050+null']]);
  const w = understand('work 9 to 5:30 on monday', c);
  assert.deepEqual(w.kind === 'plan' && [w.plan.folder, dates(w)], [{ id: 'wk' }, ['2026-10-12@540+510']]);
  assert.deepEqual(dates(understand('my work schedule next week: monday 9:30 to 5:30', ctx({ folders: [] }))), ['2026-10-19@570+480']);
});

test('"go to work" is not the Work space; "in work" is', () => {
  const u = understand('go to work tomorrow at 9', ctx({ folders: [] }));
  assert.deepEqual(u.kind === 'plan' && [u.plan.space, u.plan.folder], [undefined, { title: 'Go to work' }]);
  const v = understand('drive to home depot saturday', ctx({ spaces: [{ id: 'hm', name: 'Home' }] }));
  assert.equal(v.kind === 'plan' && v.plan.space, undefined);
  const x = understand('standup tomorrow 9am in work', ctx());
  assert.deepEqual(x.kind === 'plan' && x.plan.space, { id: 'w' });
});

test('every weekday, noon to midnight, this Saturday, two spans in one day', () => {
  assert.deepEqual(dates(understand('work 9 to 5 every weekday', ctx())), ['w12345@540+480']);
  assert.deepEqual(dates(understand('shift noon to midnight on friday', ctx({ folders: [] }))), ['2026-10-16@720+720']);
  const sat = understand('work this saturday 10 to 2', ctx());
  assert.deepEqual(sat.kind === 'plan' && [sat.plan.folder, dates(sat)], [{ id: 'wk' }, ['2026-10-17@600+240']]);
  const two = understand('work 9 to 12 and 1 to 5 tomorrow', ctx());
  assert.deepEqual(two.kind === 'plan' && [two.plan.folder, dates(two)], [{ id: 'wk' }, ['2026-10-13@540+180', '2026-10-13@780+240']]);
});

test('a list item can hold a number when the list is a folder that exists', () => {
  const u = understand('add tea at 5 to my groceries', ctx());
  assert.deepEqual(u.kind === 'plan' && [u.plan.folder, u.plan.lines], [{ id: 'g' }, [{ kind: 'check', body: 'Tea at 5' }]]);
});

test('the same shift said twice is one shift', () => {
  assert.deepEqual(dates(understand('my work schedule next week: monday 9 to 5, monday 9 to 5', ctx({ folders: [] }))), ['2026-10-19@540+480']);
});

test('ordinary words keep their numbers and letters', () => {
  assert.equal(spokenNumbers('Plan A. Maybe call Bob'), 'Plan A. Maybe call Bob');
  assert.equal(spokenNumbers('One Direction concert'), 'One Direction concert');
  assert.equal(spokenNumbers('2 30-minute calls'), '2 30-minute calls');
  assert.equal(spokenNumbers('Route 66 in 2027'), 'Route 66 in 2027');
});

test('a very long or empty-ish input is quick and safe', () => {
  const t = Date.now();
  understand(' '.repeat(40000) + 'call mom' + ' '.repeat(40000), ctx());
  understand('🙂'.repeat(3000), ctx());
  assert.ok(Date.now() - t < 300);
});
