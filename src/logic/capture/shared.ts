/** Something shared into Budge from another app (the share sheet) becomes a thought in Capture: its words, or a page's title and link. Pure. */
export function sharedToThought(s: { text?: string | null; webUrl?: string | null; meta?: { title?: string | null } | null }): string | null {
  const text = (s.text ?? '').trim();
  const url = (s.webUrl ?? '').trim();
  const title = (s.meta?.title ?? '').trim();
  if (url && title) return `${title} ${url}`;
  if (text) return text;
  return url || null;
}
