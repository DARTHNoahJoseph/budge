/**
 * The orb's page fan: tap the orb and Home, Today, Calendar and Settings spring out around it at 9, 11, 1
 * and 3 o'clock (downward from the top half). Tap one to go there; tap anywhere else and they tuck back in.
 * Placement: src/logic/orb/fanMenu.ts.
 */
import { useEffect } from 'react';
import { Pressable as RNPressable, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { SymbolView } from 'expo-symbols';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { MENU, currentMenu } from '../logic/orb/menu';
import { FAN_ITEM, placeOrbFan } from '../logic/orb/fanMenu';
import type { Point, Screen } from '../logic/orb/geometry';
import { haptic } from '../design/haptics';
import { SPRINGS, CROSSFADE_MS } from '../design/motion';
import { useReduceMotion } from '../design/useMotion';
import { Text, useTheme } from '../ui';

const FILLED: Record<string, string> = { house: 'house.fill', 'sun.max': 'sun.max.fill', calendar: 'calendar', gearshape: 'gearshape.fill' };

function Item({ i, at, from, progress, label, symbol, on, onPress }: {
  i: number; at: Point; from: Point; progress: SharedValue<number>; label: string; symbol: string; on: boolean; onPress: () => void;
}) {
  const { p, name } = useTheme();
  const style = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [
      { translateX: (from.x - at.x) * (1 - progress.value) },
      { translateY: (from.y - at.y) * (1 - progress.value) },
      { scale: 0.6 + 0.4 * progress.value },
    ],
  }));
  const glass = isLiquidGlassAvailable();
  const Disc = glass ? GlassView : View;
  return (
    <Animated.View style={[{ position: 'absolute', left: at.x - FAN_ITEM / 2, top: at.y - FAN_ITEM / 2, width: FAN_ITEM, alignItems: 'center' }, style]}>
      <RNPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={onPress} hitSlop={6}>
        <Disc
          {...(glass ? { glassEffectStyle: 'regular', colorScheme: name === 'light' ? 'light' : 'dark', tintColor: on ? p.accentBright : undefined } : {})}
          style={{
            width: FAN_ITEM, height: FAN_ITEM, borderRadius: FAN_ITEM / 2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
            backgroundColor: glass ? undefined : on ? p.accent : p.surface, borderWidth: glass ? 0 : 0.5, borderColor: p.line,
          }}
        >
          <SymbolView name={(on ? FILLED[symbol] ?? symbol : symbol) as never} size={24} tintColor={on ? (glass ? '#FFFFFF' : p.onAccent) : p.ink} />
        </Disc>
      </RNPressable>
      <Text variant="caption" color={on ? 'ink' : 'inkSoft'} maxFontSizeMultiplier={1.3} style={{ marginTop: 2 }} key={`l${i}`}>{label}</Text>
    </Animated.View>
  );
}

export function OrbFan({ orb, size, screen, onClose }: { orb: Point; size: number; screen: Screen; onClose: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const reduce = useReduceMotion();
  const current = currentMenu(pathname);
  const spots = placeOrbFan(orb, size, screen);
  const progress = [useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0)];

  useEffect(() => {
    progress.forEach((v, i) =>
      (v.value = reduce ? withTiming(1, { duration: CROSSFADE_MS }) : withDelay(i * 35, withSpring(1, { ...SPRINGS.snappy }))),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tuck = (then: () => void) => {
    progress.forEach((v, i) => {
      v.value = withTiming(0, { duration: reduce ? CROSSFADE_MS : 140 }, i === 0 ? (done) => done && runOnJS(then)() : undefined);
    });
  };

  return (
    <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
      <RNPressable accessibilityLabel="Close menu" style={{ flex: 1 }} onPress={() => tuck(onClose)} />
      {MENU.map((m, i) => (
        <Item
          key={m.id}
          i={i}
          at={spots[i]}
          from={orb}
          progress={progress[i]}
          label={m.label}
          symbol={m.symbol}
          on={m.id === current}
          onPress={() => {
            haptic('select');
            onClose();
            if (m.id !== current) router.navigate(m.path);
          }}
        />
      ))}
    </View>
  );
}
