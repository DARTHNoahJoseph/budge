/**
 * What the Notes add box turns into a note. Pure. Whatever is typed is kept (founder: nothing typed is ever lost —
 * ✓, the keyboard's ✓, tapping away and closing the folder all add it), but blank text is never a note, and the same
 * text arriving twice in a moment (a double tap, or ✓ then the keyboard closing) is one note.
 */
export const DOUBLE_ADD_MS = 1500;

export function noteToAdd(draft: string, last: { text: string; at: number } | null, now: number): string | null {
  const text = draft.trim();
  if (!text) return null;
  if (last && last.text === text && now - last.at < DOUBLE_ADD_MS) return null;
  return text;
}
