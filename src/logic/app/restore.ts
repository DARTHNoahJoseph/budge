/** Budge 2 reopens where you left it: the last tab, and the folder that was open (if it still exists). */
export type Tab = '/' | '/today' | '/calendar';
const TABS: Tab[] = ['/', '/today', '/calendar'];

export function tabOf(pathname: string): Tab | null {
  return (TABS as string[]).includes(pathname) ? (pathname as Tab) : null;
}

export function restoreTarget(kv: Record<string, string>, folderExists: (id: string) => boolean): { tab: Tab; folder: string | null } {
  const tab = tabOf(kv['nav.tab'] ?? '') ?? '/';
  const f = kv['folder.open'];
  return { tab, folder: f && folderExists(f) ? f : null };
}
