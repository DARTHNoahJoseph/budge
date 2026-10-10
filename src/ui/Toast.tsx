/** One quiet line at the bottom for a moment. Used for the single error v1 can show (a write that didn't save). */
import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RADIUS, SPACE } from '../design/space';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';

let show: ((msg: string) => void) | null = null;

export function toast(msg: string): void {
  show?.(msg);
  AccessibilityInfo.announceForAccessibility(msg);
}

export function ToastHost() {
  const [msg, setMsg] = useState<string | null>(null);
  const { p } = useTheme();
  const insets = useSafeAreaInsets();
  useEffect(() => {
    show = setMsg;
    return () => {
      show = null;
    };
  }, []);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 3200);
    return () => clearTimeout(t);
  }, [msg]);
  if (!msg) return null;
  return (
    <Animated.View
      entering={FadeIn}
      exiting={FadeOut}
      pointerEvents="none"
      style={{
        position: 'absolute', left: SPACE.l, right: SPACE.l, bottom: insets.bottom + 72,
        backgroundColor: p.ink, borderRadius: RADIUS.m, padding: SPACE.m,
      }}
    >
      <Text variant="subhead" style={{ color: p.ground, textAlign: 'center' }}>{msg}</Text>
    </Animated.View>
  );
}
