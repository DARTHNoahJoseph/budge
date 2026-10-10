/** A page reopens where you left it: its scroll position is kept in kv `scroll.<key>`. */
import { useRef } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from '../data/StoreProvider';
import { scrolledDistance } from '../logic/board/pull';

export function useRestoredScroll(key: string) {
  const store = useStore();
  const safeTop = useSafeAreaInsets().top;
  const [initial] = [Number(store.getState().kv[`scroll.${key}`] ?? 0) || 0];
  const last = useRef(0);
  const save = (e: NativeSyntheticEvent<NativeScrollEvent>, force: boolean) => {
    const y = scrolledDistance(e.nativeEvent.contentOffset.y, e.nativeEvent.contentInset.top, safeTop);
    const t = Date.now();
    if (!force && t - last.current < 300) return;
    last.current = t;
    if (String(y) !== store.getState().kv[`scroll.${key}`]) store.setKv(`scroll.${key}`, String(y));
  };
  return {
    // Restored relative to where the list rests.
    initialY: initial - safeTop,
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => save(e, false),
    /** Where it came to rest (the throttle can miss it). */
    onSettle: (e: NativeSyntheticEvent<NativeScrollEvent>) => save(e, true),
  };
}
