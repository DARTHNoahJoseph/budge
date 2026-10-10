/** A page reopens where you left it: its scroll position is kept in kv `scroll.<key>`. */
import { useRef } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useStore } from '../data/StoreProvider';

export function useRestoredScroll(key: string) {
  const store = useStore();
  const [initial] = [Number(store.getState().kv[`scroll.${key}`] ?? 0) || 0];
  const last = useRef(0);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = Math.max(0, Math.round(e.nativeEvent.contentOffset.y + e.nativeEvent.contentInset.top));
    const t = Date.now();
    if (t - last.current < 300) return;
    last.current = t;
    if (String(y) !== store.getState().kv[`scroll.${key}`]) store.setKv(`scroll.${key}`, String(y));
  };
  return { initialY: initial, onScroll };
}
