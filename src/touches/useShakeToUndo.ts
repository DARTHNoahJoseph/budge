/**
 * Shake to undo, as iOS does it: "Undo marked done?" — Cancel / Undo. Only for something done in the last few
 * minutes (undo survives relaunch; a shake shouldn't reach back days), and never while typing (iOS has its own
 * "Undo Typing" then). In Expo Go, turn off its shake-for-menu gesture to test this.
 */
const RECENT_MS = 5 * 60_000;
import { useEffect, useRef } from 'react';
import { Alert, Keyboard } from 'react-native';
import { Accelerometer } from 'expo-sensors';
import { useStore } from '../data/StoreProvider';
import { appLocked } from '../lock/LockGate';
import { createShakeDetector } from '../logic/app/shake';
import { haptic } from '../design/haptics';
import { S } from '../strings';

export function useShakeToUndo(): void {
  const store = useStore();
  const asking = useRef(false);
  useEffect(() => {
    const d = createShakeDetector();
    Accelerometer.setUpdateInterval(60);
    const sub = Accelerometer.addListener((a) => {
      if (asking.current || !d.sample(a, Date.now())) return;
      if (Keyboard.isVisible() || appLocked()) return;
      const label = store.undoLabel();
      const age = store.undoAge();
      const mark = store.undoMark();
      if (!label || age === null || age > RECENT_MS) return;
      asking.current = true;
      haptic('warning');
      Alert.alert(S.undoPrompt(label), undefined, [
        { text: S.cancel, style: 'cancel', onPress: () => (asking.current = false) },
        {
          text: S.undo,
          onPress: () => {
            asking.current = false;
            if (store.undo(mark)) haptic('light');
          },
        },
      ], { onDismiss: () => (asking.current = false) });
    });
    return () => sub.remove();
  }, [store]);
}
