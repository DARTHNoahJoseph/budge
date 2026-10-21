/** Budge 2 — typing inside a folder: markdown shortcuts, the "/" menu, and when a folder is blank. */

export function shortcut(body: string): { kind: 'heading' | 'check'; body: string } | null {
  const h = /^#\s+(.*)$/s.exec(body);
  if (h) return { kind: 'heading', body: h[1] };
  const c = /^(?:-\s*)?\[\s?\]\s+(.*)$/s.exec(body);
  if (c) return { kind: 'check', body: c[1] };
  return null;
}

export function slashQuery(body: string): string | null {
  return body.startsWith('/') ? body.slice(1) : null;
}

/**
 * Nothing the user gave it: no title, no line with text, no schedule, no space, no color, no gravity, no kind, not
 * pinned, and nothing typed in the Notes add box (Budge's rule).
 */
export function isBlankFolder(
  f: { title: string; color: string | null; gravity: number | null; symbol: string | null; pinned: boolean; kind: string | null },
  blocks: { body: string }[],
  hasSchedule: boolean,
  spaceIds: string[],
  noteDraft = '',
): boolean {
  return (
    !f.title.trim() && !blocks.some((b) => b.body.trim()) && !hasSchedule && !spaceIds.length &&
    f.color === null && f.gravity === null && f.symbol === null && !f.pinned && f.kind === null && !noteDraft.trim()
  );
}
