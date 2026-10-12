/** Everything as Markdown — readable in any notes app (Settings → Export as Markdown). Done folders last. */
import { describeSchedule } from '../board/describe';

type F = { id: string; title: string; color?: string | null; gravity: number | null; pinned: boolean; pinOrder: number | null; touchedAt: number; completedAt: number | null };
type B = { id: string; folderId: string; kind: 'text' | 'heading' | 'check'; body: string; checked: boolean; position: number };
type Sched = { id?: string; folderId: string; recur: 'once' | 'weekly'; days: number[]; date: string | null; startMinute: number | null; durationMinutes: number | null; travelMinutes?: number | null; travelSource?: string | null };

const GRAVITY = ['Nudge', 'Mudge', 'Budge', 'Hudge', 'Judge'];

/** One line, and not read as Markdown structure (a leading #, -, +, *, > or "1." stays text). */
const oneLine = (t: string) => t.replace(/\s*\n\s*/g, ' ').trim();
const literal = (t: string) => t.replace(/^(\s*)([#>+*-])/, '$1\\$2').replace(/^(\s*)(\d+)([.)])/, '$1$2\\$3');
const inItalics = (t: string) => t.replace(/([_*])/g, '\\$1');

export function toMarkdown(
  s: {
    folders: Record<string, F>;
    blocks: Record<string, B>;
    spaces: Record<string, { id: string; name: string; color?: string; position?: number }>;
    folderSpaces: Record<string, string[]>;
    schedules: Record<string, Sched>;
  },
  today: string,
): string {
  const folders = Object.values(s.folders).sort(
    (a, b) =>
      Number(a.completedAt !== null) - Number(b.completedAt !== null) ||
      Number(b.pinOrder !== null) - Number(a.pinOrder !== null) ||
      (a.pinOrder ?? 0) - (b.pinOrder ?? 0) ||
      b.touchedAt - a.touchedAt,
  );
  const lines = ['# Budge 2', ''];
  for (const f of folders) {
    lines.push(`## ${literal(oneLine(f.title)) || 'Untitled'}${f.completedAt !== null ? ' (done)' : ''}`);
    const scheds = Object.values(s.schedules).filter((x) => x.folderId === f.id);
    const meta = [
      ...(s.folderSpaces[f.id] ?? []).map((id) => s.spaces[id]?.name).filter(Boolean),
      ...scheds.map((x) => describeSchedule(x, today)),
      f.gravity ? GRAVITY[f.gravity - 1] : null,
      f.pinned ? 'pinned' : null,
    ].filter(Boolean);
    if (meta.length) lines.push(`_${inItalics(meta.join(' · '))}_`);
    const blocks = Object.values(s.blocks).filter((b) => b.folderId === f.id).sort((a, b) => a.position - b.position);
    // A blank line between blocks, so each stays its own paragraph / item.
    for (const b of blocks) {
      lines.push('');
      if (b.kind === 'heading') lines.push(`### ${oneLine(b.body)}`);
      else if (b.kind === 'check') lines.push(`- [${b.checked ? 'x' : ' '}] ${oneLine(b.body)}`);
      else lines.push(literal(b.body));
    }
    lines.push('');
  }
  return lines.join('\n');
}
