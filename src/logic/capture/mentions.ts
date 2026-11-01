/** Budge 2 — "@Space" words in Capture's title. Pure. */

const escape = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The text without "@Name" for each of these Space names (any case), spaces tidied. */
export function withoutMentions(text: string, names: readonly string[]): string {
  return names
    .reduce((acc, name) => (name ? acc.replace(new RegExp(`\\s*@${escape(name)}(?=\\s|$|[.,!?;:])`, 'gi'), '') : acc), text)
    .replace(/[ \t]+/g, ' ')
    .trim();
}
