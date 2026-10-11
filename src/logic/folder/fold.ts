/**
 * Folding a folder's headings (Notion's toggles): a folded heading hides the lines under it, up to the next heading.
 * Which headings are folded is kept per folder (kv `folds.v1`), not on the lines. Pure.
 */
type Line = { id: string; kind: string };

export function visibleLines<T extends Line>(lines: T[], folded: Set<string>): T[] {
  let hiding = false;
  return lines.filter((l) => {
    if (l.kind === 'heading') {
      hiding = folded.has(l.id);
      return true;
    }
    return !hiding;
  });
}

/** How many lines sit under a heading (what folding it hides). */
export function foldedUnder(lines: Line[], headingId: string): number {
  const i = lines.findIndex((l) => l.id === headingId);
  if (i < 0 || lines[i].kind !== 'heading') return 0;
  let n = 0;
  for (let j = i + 1; j < lines.length && lines[j].kind !== 'heading'; j++) n++;
  return n;
}

/** The heading a line sits under; null above the first heading, and for a heading itself. */
export function sectionOf(lines: Line[], id: string): string | null {
  const i = lines.findIndex((l) => l.id === id);
  if (i < 0 || lines[i].kind === 'heading') return null;
  for (let j = i - 1; j >= 0; j--) if (lines[j].kind === 'heading') return lines[j].id;
  return null;
}

export type Folds = Record<string, string[]>;

export function parseFolds(raw: string | undefined): Folds {
  try {
    const v = raw ? JSON.parse(raw) : {};
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: Folds = {};
    for (const [k, ids] of Object.entries(v)) {
      if (!Array.isArray(ids)) continue;
      const ok = ids.filter((x): x is string => typeof x === 'string');
      if (ok.length) out[k] = ok;
    }
    return out;
  } catch {
    return {};
  }
}

/** Folds or unfolds one heading; keeps only headings that still exist in that folder. */
export function toggleFold(m: Folds, folderId: string, headingId: string, liveHeadings: string[]): Folds {
  const cur = new Set(m[folderId] ?? []);
  if (cur.has(headingId)) cur.delete(headingId);
  else cur.add(headingId);
  const live = new Set(liveHeadings);
  const next = [...cur].filter((h) => live.has(h));
  const out = { ...m };
  if (next.length) out[folderId] = next;
  else delete out[folderId];
  return out;
}

/**
 * After an edit that changes the structure (a heading turned into text, a line or heading moved, a line deleted):
 * the folded headings to open so every line that was showing still shows — an edit never hides what you could see.
 */
export function toUnfold(lines: Line[], folded: Set<string>, wasShown: Set<string>): string[] {
  const shown = new Set(visibleLines(lines, folded).map((l) => l.id));
  const out = new Set<string>();
  for (const l of lines) {
    if (!wasShown.has(l.id) || shown.has(l.id)) continue;
    const h = sectionOf(lines, l.id);
    if (h) out.add(h);
  }
  return [...out];
}
