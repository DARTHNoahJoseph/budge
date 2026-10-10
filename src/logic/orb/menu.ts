/** Budge 2 — the orb's fan: Home, Spaces, Today, Calendar, Settings. Spaces opens a second ring of your Spaces. */

export type MenuId = 'home' | 'spaces' | 'today' | 'calendar' | 'settings';
export type MenuPath = '/' | '/today' | '/calendar' | '/settings';

export const MENU: readonly { id: MenuId; label: string; path: MenuPath | null; symbol: string }[] = [
  { id: 'home', label: 'Home', path: '/', symbol: 'house' },
  { id: 'spaces', label: 'Spaces', path: null, symbol: 'square.grid.2x2' },
  { id: 'today', label: 'Today', path: '/today', symbol: 'sun.max' },
  { id: 'calendar', label: 'Calendar', path: '/calendar', symbol: 'calendar' },
  { id: 'settings', label: 'Settings', path: '/settings', symbol: 'gearshape' },
];

export function currentMenu(pathname: string): MenuId | null {
  return MENU.find((m) => m.path === pathname)?.id ?? null;
}
