/**
 * The orb's fan. Tap the orb: Home, Spaces, Today, Calendar and Settings spring out around it, evenly from
 * 9 to 3 o'clock (downward from the top half). Spaces swaps the ring for your Spaces — All, each Space in
 * its color, + New — and choosing one takes Home there. Tap anywhere else and the fan tucks back in.
 * Placement: src/logic/orb/fanMenu.ts.
 */
import { useEffect, useState } from 'react';
import { Pressable as RNPressable, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { SymbolView } from 'expo-symbols';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { MENU, currentMenu } from '../logic/orb/menu';
import { FAN_ITEM, placeOrbFan } from '../logic/orb/fanMenu';
import type { Point, Screen } from '../logic/orb/geometry';
import { useStore, useStoreState } from '../data/StoreProvider';
import { haptic } from '../design/haptics';
import { SPRINGS, CROSSFADE_MS } from '../design/motion';
import { useReduceMotion } from '../design/useMotion';
import { Text, useTheme } from '../ui';
import { S } from '../strings';

const FILLED: Record<string, string> = {
  house: 'house.fill', 'sun.max': 'sun.max.fill', calendar: 'calendar', gearshape: 'gearshape.fill', 'square.grid.2x2': 'square.grid.2x2.fill',
};
const MAX_SPACES = 5;

type Button = { key: string; label: string; symbol: string; color?: string; on: boolean; onPress: () => void };

function Item({ b, at, from, progress }: { b: Button; at: Point; from: Point; progress: SharedValue<number> }) {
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
  const tint = b.on ? (glass ? '#FFFFFF' : p.onAccent) : b.color ?? p.ink;
  return (
    <Animated.View style={[{ position: 'absolute', left: at.x - FAN_ITEM / 2 - 12, top: at.y - FAN_ITEM / 2, width: FAN_ITEM + 24, alignItems: 'center' }, style]}>
      <RNPressable accessibilityRole="button" accessibilityLabel={b.label} accessibilityState={{ selected: b.on }} onPress={b.onPress} hitSlop={6}>
        <Disc
          {...(glass ? { glassEffectStyle: 'regular', colorScheme: name === 'light' ? 'light' : 'dark', tintColor: b.on ? p.accentBright : undefined } : {})}
          style={{
            width: FAN_ITEM, height: FAN_ITEM, borderRadius: FAN_ITEM / 2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
            backgroundColor: glass ? undefined : b.on ? p.accent : p.surface, borderWidth: glass ? 0 : 0.5, borderColor: p.line,
          }}
        >
          <SymbolView name={(b.on ? FILLED[b.symbol] ?? b.symbol : b.symbol) as never} size={b.color ? 18 : 24} tintColor={tint} />
        </Disc>
      </RNPressable>
      <Text variant="caption" color={b.on ? 'ink' : 'inkSoft'} numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ marginTop: 2 }}>{b.label}</Text>
    </Animated.View>
  );
}

export function OrbFan({ orb, size, screen, onClose }: { orb: Point; size: number; screen: Screen; onClose: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const store = useStore();
  const reduce = useReduceMotion();
  const spaces = useStoreState((s) => s.spaces);
  const homeSpace = useStoreState((s) => s.kv['home.space'] || null);
  const [ring, setRing] = useState<'pages' | 'spaces'>('pages');
  const progress = [useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0)];

  const onHome = pathname === '/';
  const current = currentMenu(pathname);
  const go = (path: string) => {
    haptic('select');
    onClose();
    if (path !== pathname) router.navigate(path as never);
  };
  const toSpace = (id: string | null) => {
    haptic('select');
    store.setKv('home.space', id ?? '');
    onClose();
    if (!onHome) router.navigate('/');
  };

  const pages: Button[] = MENU.map((m) => ({
    key: m.id,
    label: m.label,
    symbol: m.symbol,
    on: m.id === 'spaces' ? onHome && !!homeSpace : m.id === 'home' ? onHome && !homeSpace : m.id === current,
    onPress: m.path ? () => go(m.path!) : () => (haptic('light'), setRing('spaces')),
  }));
  const list = Object.values(spaces).sort((a, b) => a.position - b.position);
  const shown = list.slice(0, list.length > MAX_SPACES + 1 ? MAX_SPACES : MAX_SPACES + 1);
  const spaceButtons: Button[] = [
    { key: 'all', label: S.all, symbol: 'square.stack', on: onHome && !homeSpace, onPress: () => toSpace(null) },
    ...shown.map((sp) => ({ key: sp.id, label: sp.name, symbol: 'circle.fill', color: sp.color, on: onHome && homeSpace === sp.id, onPress: () => toSpace(sp.id) })),
    list.length > shown.length
      ? { key: 'more', label: 'More…', symbol: 'ellipsis', on: false, onPress: () => (onClose(), router.push('/spaces')) }
      : { key: 'new', label: S.newSpace, symbol: 'plus', on: false, onPress: () => (onClose(), router.push('/spaces')) },
  ];
  const buttons = ring === 'pages' ? pages : spaceButtons;
  const spots = placeOrbFan(orb, size, screen, buttons.length);

  useEffect(() => {
    progress.forEach((v, i) => {
      v.value = 0;
      v.value = reduce ? withTiming(1, { duration: CROSSFADE_MS }) : withDelay(i * 30, withSpring(1, { ...SPRINGS.snappy }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ring]);

  const tuck = () => {
    progress.forEach((v, i) => {
      v.value = withTiming(0, { duration: reduce ? CROSSFADE_MS : 140 }, i === 0 ? (done) => done && runOnJS(onClose)() : undefined);
    });
  };

  return (
    <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
      <RNPressable accessibilityLabel="Close menu" style={{ flex: 1 }} onPress={tuck} />
      {buttons.map((b, i) => (
        <Item key={`${ring}:${b.key}`} b={b} at={spots[i]} from={orb} progress={progress[i]} />
      ))}
    </View>
  );
}
