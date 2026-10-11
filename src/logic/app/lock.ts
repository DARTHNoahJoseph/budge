/** Face ID lock (optional, Settings): on launch, and after more than a minute away. Pure. */
export const LOCK_GRACE_MS = 60_000;

export function shouldLock(s: { enabled: boolean; awaySince: number | null; now: number; launching: boolean }): boolean {
  if (!s.enabled) return false;
  if (s.launching) return true;
  if (s.awaySince === null) return false;
  // A clock that went backwards can't say how long the phone was away: lock.
  return s.now < s.awaySince || s.now - s.awaySince > LOCK_GRACE_MS;
}

export interface LockState {
  locked: boolean;
  /** When the app last went to the background (the first time, until it comes back). */
  awaySince: number | null;
}

/** 'inactive' (the Face ID prompt itself, Control Center, a call banner) isn't away: only 'background' is. */
export type LockEvent = { type: 'background'; at: number } | { type: 'active'; at: number } | { type: 'unlocked' };

export const lockStart = (enabled: boolean): LockState => ({ locked: shouldLock({ enabled, awaySince: null, now: 0, launching: true }), awaySince: null });

export function lockStep(s: LockState, e: LockEvent, enabled: boolean): LockState {
  if (!enabled) return { locked: false, awaySince: e.type === 'background' ? (s.awaySince ?? e.at) : null };
  switch (e.type) {
    case 'background':
      return { locked: s.locked, awaySince: s.awaySince ?? e.at };
    case 'active':
      return { locked: s.locked || shouldLock({ enabled, awaySince: s.awaySince, now: e.at, launching: false }), awaySince: null };
    case 'unlocked':
      return { locked: false, awaySince: null };
  }
}

/**
 * After a failed check: when the phone can't check who you are at all (no Face ID and no passcode any more),
 * open — the lock must never shut someone out of their own things. A cancel or a miss stays locked.
 */
export function afterFailure(error: string | undefined): 'open' | 'stay' {
  return error === 'not_enrolled' || error === 'passcode_not_set' || error === 'not_available' ? 'open' : 'stay';
}

export function lockMethod(t: { face: boolean; finger: boolean }): 'Face ID' | 'Touch ID' | 'passcode' {
  return t.face ? 'Face ID' : t.finger ? 'Touch ID' : 'passcode';
}
