/** Face ID lock (optional, Settings): on launch, and after more than a minute away. Pure. */
export const LOCK_GRACE_MS = 60_000;

export function shouldLock(s: { enabled: boolean; awaySince: number | null; now: number; launching: boolean }): boolean {
  if (!s.enabled) return false;
  if (s.launching) return true;
  return s.awaySince !== null && s.now - s.awaySince > LOCK_GRACE_MS;
}
