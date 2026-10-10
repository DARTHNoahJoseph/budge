/** The two springs, and whether to use them at all (Reduce Motion → crossfades). */
import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import type { WithSpringConfig } from 'react-native-reanimated';
import { SPRINGS } from './motion';

export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduce).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => sub.remove();
  }, []);
  return reduce;
}

export function useMotion(): { reduceMotion: boolean; spring(name: keyof typeof SPRINGS): WithSpringConfig } {
  const reduceMotion = useReduceMotion();
  return { reduceMotion, spring: (name) => ({ ...SPRINGS[name] }) };
}
