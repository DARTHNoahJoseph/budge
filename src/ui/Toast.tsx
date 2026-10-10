/**
 * One quiet line at the bottom for a moment. Each modal sheet mounts its own
 * ToastHost (a sheet covers the root's); the newest mounted host shows it.
 */
import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createHostStack } from '../logic/app/hostStack';
import { RADIUS, SPACE } from '../design/space';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';

const hosts = createHostStack<(msg: string) => void>();

export function toast(msg: string): void {
  hosts.top()?.(msg);
  AccessibilityInfo.announceForAccessibility(msg);
}

export function ToastHost() {
  const [msg, setMsg] = useState<string | null>(null);
  const { p } = useTheme();
  const insets = useSafeAreaInsets();
  useEffect(() => {
    return hosts.add(setMsg);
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
