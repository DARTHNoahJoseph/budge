/**
 * The share sheet (development build): text or a link shared into Budge 2 from any app opens Capture with it written
 * in — Capture's parser reads any date or time, and nothing is saved until the person saves. In Expo Go there is no
 * share extension: nothing happens.
 */
import { useEffect } from 'react';
import { requireOptionalNativeModule } from 'expo';
import { useRouter } from 'expo-router';
import { useStore } from '../data/StoreProvider';
import { sharedToThought } from '../logic/capture/shared';

const available = !!requireOptionalNativeModule('ExpoShareIntentModule');

function useShared(): void {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useShareIntent } = require('expo-share-intent') as typeof import('expo-share-intent');
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent();
  const store = useStore();
  const router = useRouter();
  useEffect(() => {
    if (!hasShareIntent) return;
    const thought = sharedToThought(shareIntent);
    resetShareIntent();
    if (!thought) return;
    store.setDraft('capture', thought);
    router.push('/capture');
  }, [hasShareIntent, shareIntent, resetShareIntent, store, router]);
}

/** Constant for the app's life (the module is there or it isn't), so the hook order never changes. */
export const useSharedIn: () => void = available ? useShared : () => {};
