/**
 * The optional lock (Settings → Lock with Face ID): on launch, and after more than a minute away (rules in
 * src/logic/app/lock.ts). A cover with the orb and one Unlock button, added straight onto the window
 * (FullWindowOverlay), so it sits above any open sheet — a React Native Modal can't be presented while a sheet is.
 * While the lock is on and the app goes away, the cover goes up too (best effort: iOS may take its app-switcher
 * picture before it draws). Face ID is asked for as soon as the app is in front; the phone's passcode is the
 * fallback. A phone that can't check at all any more (no passcode) opens: the lock never shuts anyone out.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Keyboard, View } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';
import * as LocalAuthentication from 'expo-local-authentication';
import { useStoreState } from '../data/StoreProvider';
import { afterFailure, lockStart, lockStep, type LockState } from '../logic/app/lock';
import { Orb } from '../orb/Orb';
import { useMotion } from '../design/useMotion';
import { haptic } from '../design/haptics';
import { SPACE } from '../design/space';
import { Pressable, Text, useTheme } from '../ui';
import { S } from '../strings';

export const LOCK_KEY = 'lock.v1';

let lockedNow = false;
/** For things that would show what's inside over the cover (shake to undo's prompt). */
export const appLocked = () => lockedNow;

/** Asks the phone to check who's there. Returns true when it's fine to open. */
export async function checkOwner(promptMessage: string): Promise<boolean> {
  try {
    const r = await LocalAuthentication.authenticateAsync({ promptMessage, cancelLabel: S.cancel });
    return r.success || afterFailure(r.error) === 'open';
  } catch {
    // The check itself isn't working on this phone: never shut someone out of their own things.
    return true;
  }
}

export function LockGate({ onChange }: { onChange?: (locked: boolean) => void }) {
  const enabled = useStoreState((s) => s.kv[LOCK_KEY] === '1');
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const [state, setState] = useState<LockState>(() => lockStart(enabled));
  const [away, setAway] = useState(false);
  const checking = useRef(false);
  const { p } = useTheme();
  const { reduceMotion } = useMotion();

  const step = useCallback((e: Parameters<typeof lockStep>[1]) => setState((s) => lockStep(s, e, enabledRef.current)), []);

  // Turning the lock off (Settings, Delete everything, an import) opens it.
  useEffect(() => {
    if (!enabled) step({ type: 'active', at: Date.now() });
  }, [enabled, step]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') {
        step({ type: 'background', at: Date.now() });
        setAway(true);
      } else if (s === 'active') {
        step({ type: 'active', at: Date.now() });
        setAway(false);
      }
    });
    return () => sub.remove();
  }, [step]);

  const unlock = useCallback(async () => {
    if (checking.current) return;
    checking.current = true;
    try {
      if (await checkOwner(S.lock.prompt)) {
        step({ type: 'unlocked' });
        haptic('light');
      }
    } finally {
      checking.current = false;
    }
  }, [step]);

  const locked = state.locked;
  useEffect(() => {
    lockedNow = locked;
    onChange?.(locked);
    if (locked) Keyboard.dismiss();
  }, [locked, onChange]);
  // Ask straight away whenever it's locked and in front: on launch, and on each return while still locked.
  // (The prompt itself makes the app 'inactive', not 'background', so it doesn't ask twice.)
  useEffect(() => {
    if (locked && !away && AppState.currentState === 'active') unlock();
  }, [locked, away, unlock]);

  if (!(locked || (away && enabled))) return null;
  return (
    <FullWindowOverlay>
      <View accessibilityViewIsModal style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: p.ground, alignItems: 'center', justifyContent: 'center', gap: SPACE.xl }}>
        <Orb size={88} center={{ x: 0, y: 0 }} calm={reduceMotion} interactive={false} />
        {locked ? (
          <>
            <Text variant="title2" accessibilityRole="header">{S.lock.title}</Text>
            <Pressable accessibilityLabel={S.lock.unlock} onPress={unlock} style={{ paddingHorizontal: SPACE.xl }}>
              <Text variant="headline" color="accentBright">{S.lock.unlock}</Text>
            </Pressable>
          </>
        ) : null}
      </View>
    </FullWindowOverlay>
  );
}
