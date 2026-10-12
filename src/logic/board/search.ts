/**
 * Budge 2 — search (pull down on Home). Local and instant: folder titles, the
 * text inside folders, Spaces, and commands. Case- and accent-insensitive;
 * every word you type must start a word of what it finds.
 */

export type Hit = { kind: 'folder' | 'block' | 'space' | 'command'; id: string; title: string; snippet?: string; folderId?: string };
export type CommandId = 'new-folder' | 'new-space' | 'settings' | 'today' | 'calendar' | 'tell';

export const COMMANDS: readonly { id: CommandId; title: string; words: string[] }[] = [
  { id: 'new-folder', title: 'New folder', words: ['new', 'folder', 'catch', 'thought', 'capture'] },
  { id: 'new-space', title: 'New space', words: ['new', 'space', 'make'] },
  { id: 'settings', title: 'Settings', words: ['settings', 'look', 'theme', 'dark'] },
  { id: 'tell', title: 'Tell Budge', words: ['tell', 'voice', 'speak', 'say', 'mic', 'microphone', 'dictate'] },
  { id: 'today', title: 'Go to Today', words: ['go', 'today'] },
  { id: 'calendar', title: 'Go to Calendar', words: ['go', 'calendar', 'week', 'month'] },
];

const norm = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const wordsOf = (t: string) => norm(t).split(/[^a-z0-9]+/).filter(Boolean);
const allMatch = (q: string[], target: string[]) => q.every((w) => target.some((t) => t.startsWith(w)));

function snippetOf(body: string, q: string[]): string {
  const n = norm(body);
  const at = Math.max(0, n.indexOf(q[0]));
  const s = Math.max(0, at - 24);
  return (s > 0 ? '…' : '') + body.slice(s, s + 72).trim() + (s + 72 < body.length ? '…' : '');
}

export function search(
  query: string,
  s: {
    folders: Record<string, { id: string; title: string }>;
    blocks: Record<string, { id: string; folderId: string; body: string }>;
    spaces: Record<string, { id: string; name: string }>;
  },
  limit = 30,
): Hit[] {
  const q = wordsOf(query);
  if (!q.length) return [];
  const nq = q.join(' ');
  const scored: { hit: Hit; score: number }[] = [];

  for (const c of COMMANDS) {
    if (allMatch(q, [...wordsOf(c.title), ...c.words])) scored.push({ hit: { kind: 'command', id: c.id, title: c.title }, score: 120 });
  }
  const spaceQ = q[0] === 'go' && q[1] === 'to' ? q.slice(2) : q[0] === 'open' ? q.slice(1) : q;
  for (const sp of Object.values(s.spaces)) {
    if (spaceQ.length && allMatch(spaceQ, wordsOf(sp.name))) {
      scored.push({ hit: { kind: 'space', id: sp.id, title: sp.name }, score: spaceQ === q ? 90 : 110 });
    }
  }
  for (const f of Object.values(s.folders)) {
    const t = norm(f.title);
    const w = wordsOf(f.title);
    if (!allMatch(q, w)) continue;
    const score = t === nq ? 100 : t.startsWith(nq) ? 80 : 60;
    scored.push({ hit: { kind: 'folder', id: f.id, title: f.title }, score });
  }
  for (const b of Object.values(s.blocks)) {
    const f = s.folders[b.folderId];
    if (!f || !allMatch(q, wordsOf(b.body))) continue;
    scored.push({ hit: { kind: 'block', id: b.id, folderId: f.id, title: f.title, snippet: snippetOf(b.body, q) }, score: 40 });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.hit.title.localeCompare(b.hit.title))
    .slice(0, limit)
    .map((x) => x.hit);
}
