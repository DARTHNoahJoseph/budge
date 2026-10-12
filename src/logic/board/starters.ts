/**
 * "Ways to start" on Home: while Home is still sparse, a few cards — each one does the thing when tapped (Instagram
 * teaches by doing; Things gives value before asking). Each is one of the ten qualities made concrete, and goes once
 * done; the whole section steps aside when Home is full enough or the person hides it (content first, calm). Pure.
 */
export const STARTER_LIMIT = 6;

export type StarterId = 'tell' | 'orb' | 'space' | 'template' | 'today' | 'calendar';
export type Starter = { id: StarterId; quality: string };

export function starterCards(s: {
  folders: number; spaces: number; timed: number; templates: number; calendarOn: boolean; toldBudge: boolean; hidden: boolean; done: string[];
}): Starter[] {
  if (s.hidden || s.folders >= STARTER_LIMIT) return [];
  const all: (Starter & { show: boolean })[] = [
    { id: 'tell', quality: 'Q6', show: !s.toldBudge },
    { id: 'orb', quality: 'Q6', show: true },
    { id: 'space', quality: 'Q9', show: s.spaces === 0 },
    { id: 'template', quality: 'Q7', show: s.templates === 0 },
    { id: 'today', quality: 'Q8', show: true },
    { id: 'calendar', quality: 'Q9', show: !s.calendarOn },
  ];
  return all.filter((c) => c.show && !s.done.includes(c.id)).map(({ id, quality }) => ({ id, quality }));
}
