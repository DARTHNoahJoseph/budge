/**
 * All · each Space · +. Choosing one scopes Home; hold a Space to manage Spaces.
 *
 * Spaces, as in space (founder, 2026-10-26: "give off a space type feel"): each Space is a small planet in its own
 * color with a soft halo — its symbol, if it has one, glows the same way — and the chosen one has a moon in orbit,
 * like the dots around the orb. A faint field of stars twinkles behind the row; All is the galaxy (sparkles). All
 * of it stays quiet so the names read first. Reduce Motion: the stars hold still and the moon rests.
 */
import { useEffect, useMemo } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import type { Space } from '../data/store';
import { RADIUS, SPACE } from '../design/space';
import { useReduceMotion } from '../design/useMotion';
import { Chip, Pressable, Sym, Text, useTheme } from '../ui';
import { S } from '../strings';

const BAR_H = 36;
const PAD_Y = 8;
const PLANET = 10;
const HALO = 26;
const ORBIT = 11;

/** A deterministic scatter of stars across the row (the same every time). */
function stars(width: number, height: number, count: number) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  return Array.from({ length: count }, () => ({ x: rnd() * width, y: rnd() * height, r: 0.6 + rnd() * 0.9, phase: rnd() * Math.PI * 2, speed: 0.6 + rnd() * 0.9 }));
}

function Star({ s, t, color }: { s: { x: number; y: number; r: number; phase: number; speed: number }; t: SharedValue<number>; color: string }) {
  const look = useAnimatedStyle(() => ({ opacity: 0.18 + 0.32 * (0.5 + 0.5 * Math.sin(t.value * s.speed + s.phase)) }));
  return <Animated.View style={[{ position: 'absolute', left: s.x - s.r, top: s.y - s.r, width: s.r * 2, height: s.r * 2, borderRadius: s.r, backgroundColor: color }, look]} />;
}

function Starfield({ width, height }: { width: number; height: number }) {
  const { p } = useTheme();
  const still = useReduceMotion();
  const t = useSharedValue(0);
  useEffect(() => {
    if (still) return;
    t.value = withRepeat(withTiming(Math.PI * 200, { duration: 400_000, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(t);
  }, [still, t]);
  const field = useMemo(() => stars(width, height, Math.round(width / 18)), [width, height]);
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width, height }}>
      {field.map((s, i) => (
        <Star key={i} s={s} t={t} color={p.ink} />
      ))}
    </View>
  );
}

/** A Space as a planet: its color lit from the upper left, a soft halo, and (chosen) a moon going round. */
function Planet({ color, symbol, chosen, id }: { color: string; symbol?: string | null; chosen: boolean; id: string }) {
  const { p } = useTheme();
  const still = useReduceMotion();
  const turn = useSharedValue(0);
  useEffect(() => {
    if (!chosen || still) {
      cancelAnimation(turn);
      return;
    }
    turn.value = 0;
    turn.value = withRepeat(withTiming(360, { duration: 3600, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(turn);
  }, [chosen, still, turn]);
  const orbit = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }));
  return (
    <View style={{ width: HALO - 8, height: HALO - 8, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={HALO} height={HALO} style={{ position: 'absolute', left: -4, top: -4 }} pointerEvents="none">
        <Defs>
          <RadialGradient id={`halo-${id}`} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={color} stopOpacity="0.5" />
            <Stop offset="0.45" stopColor={color} stopOpacity="0.16" />
            <Stop offset="1" stopColor={color} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id={`body-${id}`} cx="35%" cy="32%" r="70%">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.85" />
            <Stop offset="0.35" stopColor={color} stopOpacity="1" />
            <Stop offset="1" stopColor={color} stopOpacity="1" />
          </RadialGradient>
        </Defs>
        <Circle cx={HALO / 2} cy={HALO / 2} r={HALO / 2} fill={`url(#halo-${id})`} />
        {symbol ? null : <Circle cx={HALO / 2} cy={HALO / 2} r={PLANET / 2} fill={`url(#body-${id})`} />}
      </Svg>
      {symbol ? <Sym name={symbol as never} size={13} tintColor={color} playOn={chosen} /> : null}
      {chosen ? (
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: ORBIT * 2, height: ORBIT * 2, left: (HALO - 8) / 2 - ORBIT, top: (HALO - 8) / 2 - ORBIT }, orbit]}>
          <View style={{ position: 'absolute', left: ORBIT - 2, top: -1, width: 4, height: 4, borderRadius: 2, backgroundColor: p.ground, borderWidth: 0.5, borderColor: color }} />
        </Animated.View>
      ) : null}
    </View>
  );
}

function SpaceChip({ sp, chosen, hot, onPress, onLongPress }: { sp: Space; chosen: boolean; hot: boolean; onPress: () => void; onLongPress: () => void }) {
  const { p } = useTheme();
  return (
    <Pressable
      accessibilityLabel={sp.name}
      accessibilityState={{ selected: chosen }}
      haptic="select"
      onPress={onPress}
      onLongPress={onLongPress}
      style={{
        flexDirection: 'row', alignItems: 'center', gap: SPACE.s, minHeight: BAR_H,
        paddingLeft: SPACE.s + 2, paddingRight: SPACE.m, borderRadius: RADIUS.l,
        backgroundColor: chosen ? p.ink : p.surface, borderWidth: hot ? 2 : chosen ? 0 : 0.5, borderColor: hot ? p.accentBright : p.line,
      }}
    >
      <Planet id={sp.id} color={sp.color} symbol={sp.symbol} chosen={chosen} />
      <Text variant="subhead" style={{ color: chosen ? p.ground : p.ink }}>{sp.name}</Text>
    </Pressable>
  );
}

export function SpaceBar({ spaces, current, onChange, hot = null, chipRef, color = null, onClearColor }: {
  spaces: Space[]; current: string | null; onChange: (id: string | null) => void;
  /** A color filter on top of the Space (composable): shown as its own chip; tap to clear. */
  color?: { hex: string; name: string } | null; onClearColor?: () => void;
  /** The Space a dragged card is over. */ hot?: string | null;
  /** Each Space chip's view, so Home can tell where a dragged card is. */ chipRef?: (id: string, v: View | null) => void;
}) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  return (
    <View style={{ marginHorizontal: -20, marginBottom: SPACE.l - PAD_Y }}>
      <Starfield width={width} height={BAR_H + PAD_Y * 2} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: PAD_Y, gap: SPACE.s }}>
        {color ? <Chip label={`${color.name} ×`} color={color.hex} selected accessibilityLabel={S.clearColor(color.name)} onPress={onClearColor} /> : null}
        <Chip label={S.all} symbol="sparkles" selected={current === null} onPress={() => onChange(null)} />
        {spaces.map((sp) => (
          <View key={sp.id} ref={(v) => chipRef?.(sp.id, v)} collapsable={false}>
            <SpaceChip sp={sp} chosen={current === sp.id} hot={hot === sp.id} onPress={() => onChange(sp.id)} onLongPress={() => router.push('/spaces')} />
          </View>
        ))}
        <Chip label="+" accessibilityLabel={S.newSpace} onPress={() => router.push('/spaces')} />
      </ScrollView>
    </View>
  );
}
