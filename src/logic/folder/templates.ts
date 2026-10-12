/**
 * Templates (Notion, Things): a folder's title, symbol and lines, saved to start new folders from — fresh, with
 * nothing checked. Kept in kv `templates.v1`, newest first; a template with the same title is replaced. Pure.
 */
export type TemplateLine = { kind: 'text' | 'heading' | 'check'; body: string };
export type Template = { id: string; title: string; symbol: string | null; lines: TemplateLine[] };

export const MAX_TEMPLATES = 20;
const KINDS = new Set(['text', 'heading', 'check']);

export function templateFrom(
  folder: { title: string; symbol: string | null },
  lines: { kind: TemplateLine['kind']; body: string; checked: boolean; position: number }[],
  id: string,
): Template {
  return {
    id,
    title: folder.title.trim(),
    symbol: folder.symbol,
    lines: [...lines].sort((a, b) => a.position - b.position).filter((l) => l.body.trim()).map((l) => ({ kind: l.kind, body: l.body })),
  };
}

export function withTemplate(list: Template[], t: Template): Template[] {
  const same = (x: Template) => x.title.toLowerCase() === t.title.toLowerCase();
  return [t, ...list.filter((x) => !same(x))].slice(0, MAX_TEMPLATES);
}

export function withoutTemplate(list: Template[], id: string): Template[] {
  return list.filter((t) => t.id !== id);
}

export function parseTemplates(raw: string | undefined): Template[] {
  try {
    const v = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(v)) return [];
    return v.flatMap((t) =>
      t && typeof t.id === 'string' && typeof t.title === 'string' && Array.isArray(t.lines)
        ? [{
            id: t.id,
            title: t.title,
            symbol: typeof t.symbol === 'string' ? t.symbol : null,
            lines: t.lines.filter((l: unknown) => {
              const x = l as { kind?: unknown; body?: unknown };
              return !!x && KINDS.has(x.kind as string) && typeof x.body === 'string';
            }).map((l: TemplateLine) => ({ kind: l.kind, body: l.body })),
          }]
        : [],
    );
  } catch {
    return [];
  }
}

/** Ready to use before you've saved any of your own (value before asking). */
export const STARTER_TEMPLATES: Template[] = [
  {
    id: 'starter:packing', title: 'Packing list', symbol: 'airplane',
    lines: [
      { kind: 'heading', body: 'Essentials' }, { kind: 'check', body: 'Phone charger' }, { kind: 'check', body: 'ID / passport' },
      { kind: 'check', body: 'Wallet' }, { kind: 'heading', body: 'Clothes' }, { kind: 'check', body: 'Shirts' }, { kind: 'check', body: 'Socks' },
      { kind: 'heading', body: 'Toiletries' }, { kind: 'check', body: 'Toothbrush' },
    ],
  },
  {
    id: 'starter:groceries', title: 'Weekly groceries', symbol: 'cart',
    lines: [
      { kind: 'heading', body: 'Fresh' }, { kind: 'check', body: 'Fruit' }, { kind: 'check', body: 'Vegetables' },
      { kind: 'heading', body: 'Staples' }, { kind: 'check', body: 'Milk' }, { kind: 'check', body: 'Eggs' }, { kind: 'check', body: 'Bread' },
    ],
  },
  {
    id: 'starter:workout', title: 'Workout', symbol: 'dumbbell',
    lines: [
      { kind: 'text', body: 'Warm up, 5 minutes' }, { kind: 'check', body: 'Squats, 3 × 10' }, { kind: 'check', body: 'Push-ups, 3 × 10' },
      { kind: 'check', body: 'Rows, 3 × 10' }, { kind: 'text', body: 'Stretch' },
    ],
  },
  {
    id: 'starter:review', title: 'Weekly review', symbol: 'book',
    lines: [
      { kind: 'heading', body: 'Looking back' }, { kind: 'text', body: 'What happened this week?' },
      { kind: 'heading', body: 'Looking ahead' }, { kind: 'text', body: 'What matters next week?' },
      { kind: 'check', body: 'Check next week on Today' },
    ],
  },
];

export function templatesToOffer(saved: Template[]): Template[] {
  return saved.length ? saved : STARTER_TEMPLATES;
}
