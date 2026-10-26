/**
 * Budge 2 — the orb's fan: Home, Today, + Idea (in the middle), Calendar, Settings. Idea starts a new idea log
 * (Capture); it's an action, not a page. Spaces are chosen and managed on Home (founder, 2026-10-24).
 */

export type MenuId = 'home' | 'today' | 'idea' | 'calendar' | 'settings';
export type MenuPath = '/' | '/today' | '/capture' | '/calendar' | '/settings';

export const MENU: readonly { id: MenuId; label: string; path: MenuPath; symbol: string }[] = [
  { id: 'home', label: 'Home', path: '/', symbol: 'house' },
  { id: 'today', label: 'Today', path: '/today', symbol: 'sun.max' },
  { id: 'idea', label: 'Idea', path: '/capture', symbol: 'plus' },
  { id: 'calendar', label: 'Calendar', path: '/calendar', symbol: 'calendar' },
  { id: 'settings', label: 'Settings', path: '/settings', symbol: 'gearshape' },
];

/** The page you're on, as a fan entry (Idea is an action, never "on"). */
export function currentMenu(pathname: string): MenuId | null {
  return MENU.find((m) => m.id !== 'idea' && m.path === pathname)?.id ?? null;
}
