/**
 * What happens at launch before the board: onboarding on a fresh install (no folders yet); someone who
 * already has folders is never onboarded. "What's new" shows once per version — not on a first run, where
 * everything is new.
 */
export function launchSteps(s: { onboarded: boolean; whatsNewSeen: string | null; folderCount: number; version: string }) {
  if (!s.onboarded && s.folderCount === 0) return { onboard: true, markOnboarded: false, whatsNew: false };
  return { onboard: false, markOnboarded: !s.onboarded, whatsNew: s.whatsNewSeen !== s.version };
}
