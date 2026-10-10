/** Shake to undo, as iOS does it: "Undo marked done?" — Cancel / Undo. Only when there is something to undo. */
import { useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import { Accelerometer } from 'expo-sensors';
import { useStore } from '../data/StoreProvider';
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
      const label = store.undoLabel();
      const mark = store.undoMark();
      if (!label) return;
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
