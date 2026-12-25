/**
 * Budge 2 — which copy of an idea this phone shows after a pull.
 *
 * An idea keeps its id wherever it goes, so it can be live in two Spaces at once: Olive shares it, Ed keeps it in a
 * Space of his own, she deletes hers, and then has it back. Each copy has words of its own. This phone shows one, and
 * remembers which Space that's in (its home). While that copy is there, it's the one, whatever others a pull brings.
 * (Between two copies in their own Spaces it's the one changed last, so all their phones show the same.)
 *
 * When it's gone and another is live, either the idea moved there, and what this phone hasn't sent yet follows; or the
 * other was there all along, and nothing this phone has may ever go into it. It moved if:
 * - the new copy went live (`live_since`) in the very write that deleted the old one (`deleted_at`), or a chain of such
 *   moves leads to it;
 * - or it went live after that in a Space of this person's own: they kept it there (unless it's another copy that was
 *   there all along, and moved to it);
 * - or the old one went with a Space of their own, and it's live in another of their own;
 * - or the old one was in a Space of their own, and after all this phone had heard of they've put it in a shared one, where
 *   it's live, or moved on from (unless that copy was there all along).
 * But not from a Space of their own to a shared one if this phone has anything of it that hasn't synced: that stays theirs
 * alone (`kept`).
 * Anything else, or anything the server can't say, isn't a move.
 *
 * Pure.
 */
import type { Row } from '../../data/rows';

export interface Shown {
  /** The Space (server id) of the copy this phone shows from now on. ('' once it's been taken out of all of them here.) */
  at: string;
  /** The one it showed (or an idea that's new here); where that one moved to; or one that was there all along. */
  how: 'same' | 'moved' | 'other';
  /** `other`: the Spaces the one it showed can have been in last, if it moved before it went. */
  last?: string[];
}

export const dead = (r: Row): boolean => r.deleted_at !== null && r.deleted_at !== undefined;

export function copies(input: {
  /** The pulled rows of the ideas, deleted ones too. */
  folders: readonly Row[];
  /** The Spaces that sync here after this pull (server ids), and whether each is this person's own. */
  spaces: ReadonlyMap<string, boolean>;
  /** Idea → the Space (server id) of the copy this phone shows. */
  homes: ReadonlyMap<string, string>;
  /** Whether a Space that's gone was this person's own. */
  wasOwn: (space: string) => boolean;
  /** The pull has everything there is, so a copy that isn't in it isn't there. */
  full: boolean;
  /** Whether this phone hears of a copy only now (incoming.ts `isNews`)… */
  news?: (r: Row) => boolean;
  /** …and whether this person put it there. */
  put?: (r: Row) => boolean;
  /**
   * Whether what this phone has of an idea in a Space of their own must stay out of this copy, a shared one that the idea
   * seems to have moved to: from `was`, or, if that's missing, by `put`.
   */
  kept?: (to: Row, was?: Row) => boolean;
}): {
  /** Every idea with a live copy in the pull. */
  shown: Map<string, Shown>;
  /** The ones live in a Space of this person's own and in a shared one as well. */
  twice: Set<string>;
} {
  const { folders, spaces, homes, wasOwn, full, news = () => false, put = () => false, kept = () => false } = input;
  const at = (r: Row) => String(r.space_id);
  const own = (r: Row) => spaces.get(at(r))!;
  const byIdea = new Map<string, Row[]>();
  for (const r of folders) if (spaces.has(at(r))) byIdea.set(String(r.id), [...(byIdea.get(String(r.id)) ?? []), r]);

  const shown = new Map<string, Shown>();
  const twice = new Set<string>();
  for (const [f, rows] of byIdea) {
    // A shared one first, then the one of their own changed last, then by the server's id: every phone picks the same.
    const changed = (r: Row) => (own(r) ? String(r.updated_at ?? '') : '');
    const live = rows.filter((r) => !dead(r)).sort((a, b) => Number(own(a)) - Number(own(b)) || (changed(a) !== changed(b) ? (changed(a) > changed(b) ? -1 : 1) : at(a) < at(b) ? -1 : 1));
    if (!live.length) continue;
    const home = homes.get(f);
    const was = rows.find((r) => at(r) === home);
    const there = home !== undefined && spaces.has(home) && (was ? !dead(was) : !full);
    const mine = live.filter(own);
    if (there) shown.set(f, { at: spaces.get(home) && mine.length ? at(mine[0]) : home, how: 'same' });
    else if (home === undefined) shown.set(f, { at: at(live[0]), how: 'same' });
    else {
      const end = was && moves(was, rows);
      // Those that were there before the old one went (or don't say since when), wherever they've moved to since. (Both
      // times come from one answer of the server's, written alike, so they compare as they are.)
      // (With its Space gone, no row says when: then it's those this phone has heard of, but for another of their own.)
      const others = rows.filter((r) => r !== was && (was ? String(r.live_since ?? '') <= String(was.deleted_at) : !(wasOwn(home) && own(r)) && !news(r))).map((r) => moves(r, rows));
      const since = (rs: Row[]) => rs.find((r) => !dead(r) && !others.includes(r));
      const later = wasOwn(home) ? since(mine) ?? since(rows.filter((r) => news(r) && put(r)).map((r) => moves(r, rows))) : was && since(mine);
      const went = end && !dead(end) ? end : later;
      const to = went && wasOwn(home) && !own(went) && kept(went, went === end ? was : undefined) ? undefined : went;
      shown.set(f, to ? { at: at(to), how: 'moved' } : { at: at(live[0]), how: 'other', last: end ? [at(end)] : [home, ...rows.filter((r) => dead(r) && own(r)).map(at)] });
    }
    const whose = new Set([...live.map(own), ...(there ? [spaces.get(home)] : [])]);
    if (whose.size > 1) twice.add(f);
  }
  return { shown, twice };
}

/** The last copy that moves lead to from `was`, which is deleted: each went live in the write that deleted the one before. */
export function moves(was: Row, rows: readonly Row[]): Row {
  const been = new Set([was]);
  for (let r = was; ; been.add(r)) {
    const next = dead(r) && rows.find((x) => !been.has(x) && x.live_since === r.deleted_at);
    if (!next) return r;
    r = next;
  }
}
