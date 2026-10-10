import test from 'node:test';
import assert from 'node:assert/strict';
import { toMarkdown } from './markdown';

test('folders become readable Markdown: spaces, schedule, lines, checklists, done last', () => {
  const md = toMarkdown(
    {
      folders: {
        g: { id: 'g', title: 'Gym', color: null, gravity: 2, pinned: true, pinOrder: 1, touchedAt: 5, completedAt: null },
        t: { id: 't', title: 'Taxes', color: null, gravity: null, pinned: false, pinOrder: null, touchedAt: 9, completedAt: 20 },
        u: { id: 'u', title: '', color: null, gravity: null, pinned: false, pinOrder: null, touchedAt: 7, completedAt: null },
      },
      blocks: {
        b1: { id: 'b1', folderId: 'g', kind: 'heading', body: 'Plan', checked: false, position: 1 },
        b2: { id: 'b2', folderId: 'g', kind: 'check', body: 'shoes', checked: true, position: 2 },
        b3: { id: 'b3', folderId: 'g', kind: 'text', body: 'legs on tuesday', checked: false, position: 3 },
      },
      spaces: { h: { id: 'h', name: 'Health', color: '#3FAE58', position: 1 } },
      folderSpaces: { g: ['h'] },
      schedules: { s: { id: 's', folderId: 'g', recur: 'weekly', days: [1, 3], date: null, startMinute: 420, durationMinutes: 60, travelMinutes: null, travelSource: null } },
    },
    '2026-10-10',
  );
  assert.equal(
    md,
    [
      '# Budge 2',
      '',
      '## Gym',
      '_Health · Mon & Wed · 7–8am · Mudge · pinned_',
      '',
      '### Plan',
      '',
      '- [x] shoes',
      '',
      'legs on tuesday',
      '',
      '## Untitled',
      '',
      '## Taxes (done)',
      '',
    ].join('\n'),
  );
});

test('text that looks like Markdown stays text; each line stays its own', () => {
  const md = toMarkdown(
    {
      folders: { f: { id: 'f', title: '# not a heading', color: null, gravity: null, pinned: false, pinOrder: null, touchedAt: 1, completedAt: null } },
      blocks: {
        a: { id: 'a', folderId: 'f', kind: 'text', body: '- not a list', checked: false, position: 1 },
        b: { id: 'b', folderId: 'f', kind: 'text', body: '1. not numbered', checked: false, position: 2 },
        c: { id: 'c', folderId: 'f', kind: 'heading', body: 'two\nlines', checked: false, position: 3 },
      },
      spaces: { s: { id: 's', name: 'a_b*c' } },
      folderSpaces: { f: ['s'] },
      schedules: {},
    },
    '2026-10-10',
  );
  assert.equal(md, ['# Budge 2', '', '## \\# not a heading', '_a\\_b\\*c_', '', '\\- not a list', '', '1\\. not numbered', '', '### two lines', ''].join('\n'));
});
