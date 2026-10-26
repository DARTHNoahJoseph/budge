/**
 * The orb's fan. Tap the orb: Home, Today, + Idea, Calendar and Settings spring out around it, evenly from
 * 9 to 3 o'clock (downward from the top half); + Idea (the middle) starts a new idea log. Spaces are chosen on Home.
 * Tap anywhere else and the fan tucks back in.
 * Or slide straight off the orb: the fan opens under the finger, the page you're on glows, let go to go.
 * No circles: a page is its icon and name, on a soft cloud of the ground (FanCloud) so it reads over any page; a
 * soft glow (like the orb's) only while it's being touched.
 * Placement: src/logic/orb/fanMenu.ts.
 */
import { useEffect, useRef, useState } from 'react';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { Pressable as RNPressable, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { retap } from '../logic/app/retap';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { SymbolView } from 'expo-symbols';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { MENU, currentMenu } from '../logic/orb/menu';
import { FAN_ITEM, pageUnder, placeOrbFan } from '../logic/orb/fanMenu';
import type { Point, Screen } from '../logic/orb/geometry';
import { haptic } from '../design/haptics';
import { SPRINGS, CROSSFADE_MS } from '../design/motion';
import { FONTS } from '../design/type';
import { useReduceMotion } from '../design/useMotion';
import { FanCloud, Text, useTheme } from '../ui';
import { S } from '../strings';

const FILLED: Record<string, string> = {
  house: 'house.fill', 'sun.max': 'sun.max.fill', calendar: 'calendar', gearshape: 'gearshape.fill', 'square.grid.2x2': 'square.grid.2x2.fill',
};

type Button = { key: string; label: string; symbol: string; color?: string; on: boolean; onPress: () => void };

const ICON = 40;
const GLOW = 76;

function Item({ b, at, from, progress, lit }: { b: Button; at: Point; from: Point; progress: SharedValue<number>; lit: boolean }) {
  const { p } = useTheme();
  const [pressed, setPressed] = useState(false);
  const glow = useSharedValue(0);
  useEffect(() => {
    glow.value = withTiming(lit || pressed ? 1 : 0, { duration: lit || pressed ? 90 : 220 });
  }, [lit, pressed, glow]);
  const style = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [
      { translateX: (from.x - at.x) * (1 - progress.value) },
      { translateY: (from.y - at.y) * (1 - progress.value) },
      { scale: (0.6 + 0.4 * progress.value) * (1 + 0.08 * glow.value) },
    ],
  }));
  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.value }));
  const tint = b.on ? p.accentBright : b.color ?? p.ink;
  return (
    <Animated.View style={[{ position: 'absolute', left: at.x - FAN_ITEM / 2 - 12, top: at.y - ICON / 2, width: FAN_ITEM + 24, alignItems: 'center' }, style]}>
      {/* The cloud: the ground, feathered, so the icon and name keep their color over whatever page is under them. */}
      <FanCloud id={`orb-${b.key}`} width={FAN_ITEM + 44} height={ICON + 34} left={-10} top={-8} />
      {/* The glow: soft, round, clear well before its edge — the orb's own. */}
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: ICON / 2 - GLOW / 2, left: (FAN_ITEM + 24) / 2 - GLOW / 2 }, glowStyle]}>
        <Svg width={GLOW} height={GLOW}>
          <Defs>
            <RadialGradient id={`fanGlow-${b.key}`} cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={p.accentBright} stopOpacity="0.45" />
              <Stop offset="0.35" stopColor={p.accentBright} stopOpacity="0.22" />
              <Stop offset="0.7" stopColor={p.accentBright} stopOpacity="0.06" />
              <Stop offset="1" stopColor={p.accentBright} stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Circle cx={GLOW / 2} cy={GLOW / 2} r={GLOW / 2} fill={`url(#fanGlow-${b.key})`} />
        </Svg>
      </Animated.View>
      <RNPressable
        accessibilityRole="button"
        accessibilityLabel={b.label}
        accessibilityState={{ selected: b.on }}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        onPress={b.onPress}
        hitSlop={10}
        style={{ width: FAN_ITEM, height: ICON, alignItems: 'center', justifyContent: 'center' }}
      >
        <SymbolView name={(b.on ? FILLED[b.symbol] ?? b.symbol : b.symbol) as never} size={b.color ? 18 : 26} tintColor={tint} />
      </RNPressable>
      <Text variant="caption" color="ink" numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ marginTop: -1, fontFamily: b.on ? FONTS.uiBold : FONTS.uiMedium }}>{b.label}</Text>
    </Animated.View>
  );
}

export function OrbFan({ orb, size, screen, onClose, finger = null, release = 0 }: {
  orb: Point; size: number; screen: Screen; onClose: () => void;
  /** While sliding off the orb: where the finger is. */ finger?: Point | null;
  /** Bumped when the sliding finger lets go. */ release?: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const reduce = useReduceMotion();
  const progress = [useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0)];

  const onHome = pathname === '/';
  const current = currentMenu(pathname);
  const go = (path: string) => {
    haptic('select');
    onClose();
    if (path !== pathname) router.navigate(path as never);
    else retap.emit(path);
  };
  /** + Idea: a new idea log (Capture), over the page you're on. */
  const newIdea = () => {
    haptic('select');
    onClose();
    router.push('/capture');
  };

  const pages: Button[] = MENU.map((m) => ({
    key: m.id,
    label: m.label,
    symbol: m.symbol,
    on: m.id === 'home' ? onHome : m.id === current,
    onPress: m.id === 'idea' ? newIdea : () => go(m.path),
  }));
  const buttons = pages;
  const spots = placeOrbFan(orb, size, screen, buttons.length);

  useEffect(() => {
    progress.forEach((v, i) => {
      v.value = 0;
      v.value = reduce ? withTiming(1, { duration: CROSSFADE_MS }) : withDelay(i * 30, withSpring(1, { ...SPRINGS.snappy }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sliding: the page under the finger glows (a tick as it changes); letting go goes there.
  const lit = finger ? pageUnder(finger, spots) : -1;
  const lastLit = useRef(-1);
  useEffect(() => {
    if (lit !== lastLit.current) {
      lastLit.current = lit;
      if (lit >= 0) haptic('select');
    }
  }, [lit]);
  const seen = useRef(release);
  useEffect(() => {
    if (release === seen.current) return;
    seen.current = release;
    const i = lastLit.current;
    if (i >= 0) buttons[i].onPress();
    else tuck();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [release]);

  const tuck = () => {
    // Explicit 'worklet': the Babel plugin only workletizes a callback written straight into withTiming, not one behind a ternary.
    const closed = (done?: boolean) => {
      'worklet';
      if (done) runOnJS(onClose)();
    };
    progress.forEach((v, i) => {
      v.value = withTiming(0, { duration: reduce ? CROSSFADE_MS : 140 }, i === 0 ? closed : undefined);
    });
  };

  return (
    <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
      <RNPressable accessibilityLabel={S.a11y.closeMenu} style={{ flex: 1 }} onPress={tuck} />
      {buttons.map((b, i) => (
        <Item key={b.key} b={b} at={spots[i]} from={orb} progress={progress[i]} lit={i === lit} />
      ))}
    </View>
  );
}
