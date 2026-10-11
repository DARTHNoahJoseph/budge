import { S } from '../../strings';

/** What empty search offers to browse (Spotify's browse grid): each Space with its open folders, then the pages. Pure. */
export type Tile =
  | { kind: 'space'; id: string; title: string; color: string; count: number; symbol: string | null }
  | { kind: 'page'; id: 'today' | 'calendar'; title: string; symbol: string; count?: undefined };

export function browseTiles(s: {
  spaces: Record<string, { id: string; name: string; color: string; position: number; symbol?: string | null }>;
  folders: Record<string, { id: string; completedAt: number | null }>;
  folderSpaces: Record<string, string[]>;
}): Tile[] {
  const counts: Record<string, number> = {};
  for (const [fid, sids] of Object.entries(s.folderSpaces)) {
    const f = s.folders[fid];
    if (!f || f.completedAt !== null) continue;
    for (const sid of sids) counts[sid] = (counts[sid] ?? 0) + 1;
  }
  const spaces: Tile[] = Object.values(s.spaces)
    .sort((a, b) => a.position - b.position)
    .map((sp) => ({ kind: 'space', id: sp.id, title: sp.name, color: sp.color, count: counts[sp.id] ?? 0, symbol: sp.symbol ?? null }));
  return [
    ...spaces,
    { kind: 'page', id: 'today', title: S.todayTitle, symbol: 'sun.max' },
    { kind: 'page', id: 'calendar', title: S.calendarTitle, symbol: 'calendar' },
  ];
}
