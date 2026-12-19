/**
 * Shared Spaces, as the person meets them: sign in only at the moment it's needed (Q7), then share, invite, join or
 * leave — and keeping a copy of the whole Budge on Budge's server (asked first, in plain words). Every failure says what
 * happened in plain words; nothing on the phone is ever lost by one.
 */
import { Alert, Share } from 'react-native';
import type { Store } from '../data/store';
import type { Sync } from './engine';
import { canSignIn, signedIn, signInWithApple } from './remote';
import { toast } from '../ui/toastBus';
import { S } from '../strings';

const NAME_KEY = 'sync.name';

/** Signs in if needed (Sign in with Apple). False: not signed in (cancelled, failed, or not possible here — it says so). */
export async function ensureSignedIn(store: Store): Promise<boolean> {
  if (await signedIn()) return true;
  if (!(await canSignIn())) {
    toast(S.shareNeedsBuild);
    return false;
  }
  const r = await signInWithApple();
  if (!r.ok) {
    if (!r.cancelled) toast(S.signInFailed);
    return false;
  }
  // Apple gives a name only on the very first sign-in; keep it for the others to see.
  if (r.name) store.setKv(NAME_KEY, r.name);
  return true;
}

async function sendInvite(space: string, code: string): Promise<void> {
  await Share.share({ message: S.inviteMessage(space, code) });
}

export async function shareSpace(store: Store, sync: Sync, spaceId: string): Promise<void> {
  const sp = store.getState().spaces[spaceId];
  if (!sp || !(await ensureSignedIn(store))) return;
  try {
    await sendInvite(sp.name, await sync.share(spaceId));
  } catch {
    toast(S.offline);
  }
}

export async function inviteTo(store: Store, sync: Sync, spaceId: string): Promise<void> {
  const sp = store.getState().spaces[spaceId];
  if (!sp) return;
  try {
    await sendInvite(sp.name, await sync.invite(spaceId));
  } catch {
    toast(S.offline);
  }
}

export async function joinSpace(store: Store, sync: Sync, code: string): Promise<string | null> {
  if (!code.trim() || !(await ensureSignedIn(store))) return null;
  try {
    const id = await sync.join(code, store.getState().kv[NAME_KEY] ?? '');
    toast(S.joined(store.getState().spaces[id]?.name ?? ''));
    return id;
  } catch (e) {
    toast((e as { code?: string }).code === 'P0001' ? S.joinFailed : S.offline);
    return null;
  }
}

/** Owner: stop sharing (it stays here). Anyone else: leave (it goes from here). Asks first. */
export function leaveSpace(store: Store, sync: Sync, spaceId: string, owner: boolean): void {
  const sp = store.getState().spaces[spaceId];
  if (!sp) return;
  Alert.alert(owner ? S.stopSharingAsk(sp.name) : S.leaveAsk(sp.name), owner ? S.stopSharingBody : S.leaveBody, [
    { text: S.cancel, style: 'cancel' },
    {
      text: owner ? S.stopSharing : S.leaveSpace,
      style: 'destructive',
      onPress: () => void sync.leave(spaceId).catch(() => toast(S.offline)),
    },
  ]);
}

/**
 * Keep a copy on Budge's server: says what goes and what stays first, then signs in if needed, then turns it on (a
 * backup on the phone first; the upload carries on in the background).
 */
export function turnOnWhole(store: Store, sync: Sync): void {
  Alert.alert(S.whole.ask, S.whole.askBody, [
    { text: S.whole.notNow, style: 'cancel' },
    {
      text: S.whole.keep,
      onPress: () =>
        void (async () => {
          if (!(await ensureSignedIn(store))) return;
          await sync.enableWhole();
        })().catch(() => toast(S.whole.unreachable)),
    },
  ]);
}

/** Stop keeping a copy: asks first, then deletes the copy on the server (one call). Nothing on the phone changes. */
export function turnOffWhole(store: Store, sync: Sync): void {
  Alert.alert(S.whole.offAsk, S.whole.offBody, [
    { text: S.cancel, style: 'cancel' },
    {
      text: S.whole.deleteCopy,
      style: 'destructive',
      onPress: () =>
        void (async () => {
          if (!(await ensureSignedIn(store))) return;
          await sync.disableWhole();
        })().catch(() => toast(S.whole.unreachable)),
    },
  ]);
}
