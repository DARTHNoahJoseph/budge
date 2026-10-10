/**
 * One quiet line at the bottom for a moment. Each modal sheet mounts its own
 * ToastHost (a sheet covers the root's); the newest mounted host shows it.
 */
import { useEffect, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createHostStack } from '../logic/app/hostStack';
import { ORB_DEFAULT } from '../logic/orb/geometry';
import { RADIUS, SPACE } from '../design/space';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { Pressable } from './Pressable';

type Msg = { text: string; action?: { label: string; onPress: () => void } };
const hosts = createHostStack<(m: Msg) => void>();

/** With an action (e.g. Undo) it stays 5 s and the action is a 44 pt button. */
export function toast(text: string, action?: Msg['action']): void {
  hosts.top()?.({ text, action });
  AccessibilityInfo.announceForAccessibility(action ? `${text}. ${action.label} available.` : text);
}

export function ToastHost() {
  const [msg, setMsg] = useState<Msg | null>(null);
  const { p } = useTheme();
  const insets = useSafeAreaInsets();
  useEffect(() => {
    return hosts.add(setMsg);
  }, []);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), msg.action ? 5000 : 3200);
    return () => clearTimeout(t);
  }, [msg]);
  if (!msg) return null;
  return (
    <Animated.View
      entering={FadeIn}
      exiting={FadeOut}
      pointerEvents={msg.action ? 'box-none' : 'none'}
      style={{
        position: 'absolute', left: SPACE.l, right: SPACE.l, bottom: insets.bottom + ORB_DEFAULT + SPACE.l, // above the orb's home spot
        backgroundColor: p.ink, borderRadius: RADIUS.m, paddingLeft: SPACE.l, paddingRight: SPACE.xs,
        paddingVertical: msg.action ? 0 : SPACE.m, flexDirection: 'row', alignItems: 'center',
      }}
    >
      <View style={{ flex: 1 }}>
        <Text variant="subhead" style={{ color: p.ground, textAlign: msg.action ? 'left' : 'center' }}>{msg.text}</Text>
      </View>
      {msg.action ? (
        <Pressable
          accessibilityLabel={msg.action.label}
          onPress={() => {
            msg.action!.onPress();
            setMsg(null);
          }}
          style={{ paddingHorizontal: SPACE.l }}
        >
          <Text variant="headline" style={{ color: p.accentBright }}>{msg.action.label}</Text>
        </Pressable>
      ) : null}
    </Animated.View>
  );
}
