/** Budge 2 — the orb menu: the three tabs, then Settings. (Rewritten for Budge 2; Budge's version navigated a WebView board.) */

export type MenuId = 'home' | 'today' | 'calendar' | 'settings';
export type MenuPath = '/' | '/today' | '/calendar' | '/settings';

export const MENU: readonly { id: MenuId; label: string; path: MenuPath; symbol: string }[] = [
  { id: 'home', label: 'Home', path: '/', symbol: 'house' },
  { id: 'today', label: 'Today', path: '/today', symbol: 'sun.max' },
  { id: 'calendar', label: 'Calendar', path: '/calendar', symbol: 'calendar' },
  { id: 'settings', label: 'Settings', path: '/settings', symbol: 'gearshape' },
];

export function currentMenu(pathname: string): MenuId | null {
  return MENU.find((m) => m.path === pathname)?.id ?? null;
}
