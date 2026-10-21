/**
 * Habit or task: one button at the card's top right — the current choice as its icon in accentBright with a small
 * label (two arrows circling = Habit, a check in a circle = Task, a faint dashed circle = Not set).
 *
 * It works like the orb's fan (src/orb/OrbFan.tsx): tap → the choices spring out around it, 30 ms apart, from 9 o'clock
 * down to 6 o'clock (Habit, Task, and Clear when one is set); each is its icon and name, no circles, with the orb's
 * soft glow only while touched; tap one, or anywhere else to tuck them in. Or press and slide straight onto a choice
 * (it glows under the finger, a select haptic as it changes) and let go to choose. Choosing sets the folder's kind.
 */
import { useEffect, useRef, useState } from 'react';
import { Pressable as RNPressable, View, type LayoutChangeEvent } from 'react-native';
import { SymbolView } from 'expo-symbols';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import type { FolderKind } from '../data/store';
import { haptic } from '../design/haptics';
import { CROSSFADE_MS, SPRINGS } from '../design/motion';
import { useReduceMotion } from '../design/useMotion';
import { RADIUS, SPACE } from '../design/space';
import { Text, useTheme } from '../ui';
import { S } from '../strings';

type Pick = 'habit' | 'task' | 'none';
export const KIND_SYMBOL: Record<Pick, string> = { habit: 'arrow.triangle.2.circlepath', task: 'checkmark.circle', none: 'circle.dashed' };

/** How far the choices sit from the button's centre, and each choice's size. */
const RADIUS_FAN = 78;
const ITEM_W = 64;
const ITEM_H = 56;
const GLOW = 76;
/** A finger within this of a choice's centre is on it. */
const HIT = 34;
/** Further than this, a press has become a slide. */
const SLIDE = 10;

/** Where each choice sits, relative to the button's centre: evenly from 9 o'clock (180°) down to 6 o'clock (270°). */
export function fanSpots(n: number): { x: number; y: number }[] {
  const a0 = 180;
  const a1 = n >= 3 ? 270 : 245;
  return Array.from({ length: n }, (_, i) => {
    const a = ((a0 + (a1 - a0) * (n === 1 ? 0 : i / (n - 1))) * Math.PI) / 180;
    return { x: Math.round(Math.cos(a) * RADIUS_FAN), y: Math.round(-Math.sin(a) * RADIUS_FAN) };
  });
}

function Choice({ k, label, on, at, progress, lit, still, onPress }: {
  k: Pick; label: string; on: boolean; at: { x: number; y: number }; progress: SharedValue<number>; lit: boolean;
  /** Reduce Motion: it fades in where it sits, no flight, no growth. */ still: boolean; onPress: () => void;
}) {
  const { p } = useTheme();
  const [pressed, setPressed] = useState(false);
  const glow = useSharedValue(0);
  useEffect(() => {
    glow.value = withTiming(lit || pressed ? 1 : 0, { duration: lit || pressed ? 90 : 220 });
  }, [lit, pressed, glow]);
  const style = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: still
      ? []
      : [
          { translateX: -at.x * (1 - progress.value) },
          { translateY: -at.y * (1 - progress.value) },
          { scale: (0.6 + 0.4 * progress.value) * (1 + 0.08 * glow.value) },
        ],
  }));
  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.value }));
  const tint = on ? p.accentBright : k === 'none' ? p.inkSoft : p.ink;
  return (
    <Animated.View style={[{ position: 'absolute', left: at.x - ITEM_W / 2, top: at.y - ITEM_H / 2, width: ITEM_W, height: ITEM_H, alignItems: 'center', justifyContent: 'center' }, style]}>
      {/* The orb's glow: soft, round, clear well before its edge. */}
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: ITEM_W / 2 - GLOW / 2, top: ITEM_H / 2 - GLOW / 2 }, glowStyle]}>
        <Svg width={GLOW} height={GLOW}>
          <Defs>
            <RadialGradient id={`kindGlow-${k}`} cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={p.accentBright} stopOpacity="0.45" />
              <Stop offset="0.35" stopColor={p.accentBright} stopOpacity="0.22" />
              <Stop offset="0.7" stopColor={p.accentBright} stopOpacity="0.06" />
              <Stop offset="1" stopColor={p.accentBright} stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Circle cx={GLOW / 2} cy={GLOW / 2} r={GLOW / 2} fill={`url(#kindGlow-${k})`} />
        </Svg>
      </Animated.View>
      <RNPressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: on }}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        onPress={onPress}
        hitSlop={6}
        style={{ width: ITEM_W, height: ITEM_H, alignItems: 'center', justifyContent: 'center' }}
      >
        <SymbolView name={KIND_SYMBOL[k] as never} size={26} tintColor={tint} />
        <Text variant="caption" color={on ? 'accentBright' : k === 'none' ? 'inkSoft' : 'ink'} numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ fontSize: 11, lineHeight: 14 }}>
          {label}
        </Text>
      </RNPressable>
    </Animated.View>
  );
}

export function KindFan({ kind, onChoose }: { kind: FolderKind; onChoose: (k: FolderKind) => void }) {
  const { p } = useTheme();
  const reduce = useReduceMotion();
  const [open, setOpen] = useState(false);
  const [lit, setLit] = useState(-1);
  const progress = [useSharedValue(0), useSharedValue(0), useSharedValue(0)];
  const size = useRef({ w: 0, h: 0 });
  const press = useRef<{ wasOpen: boolean; moved: boolean } | null>(null);
  const litRef = useRef(-1);

  const choices: { k: Pick; label: string }[] = [
    { k: 'habit', label: S.card.kind.habit },
    { k: 'task', label: S.card.kind.task },
    ...(kind ? [{ k: 'none' as const, label: S.card.kind.clear }] : []),
  ];
  const spots = fanSpots(choices.length);
  const current: Pick = kind ?? 'none';

  const fanOut = () => {
    setOpen(true);
    progress.forEach((v, i) => {
      v.value = 0;
      v.value = reduce ? withTiming(1, { duration: CROSSFADE_MS }) : withDelay(i * 30, withSpring(1, { ...SPRINGS.snappy }));
    });
  };
  const tuck = () => {
    // Explicit 'worklet': the Babel plugin only workletizes a callback written straight into withTiming (OrbFan e481522).
    const closed = (done?: boolean) => {
      'worklet';
      if (done) runOnJS(setOpen)(false);
    };
    progress.forEach((v, i) => {
      v.value = withTiming(0, { duration: reduce ? CROSSFADE_MS : 140 }, i === 0 ? closed : undefined);
    });
  };
  const choose = (k: Pick) => {
    haptic('select');
    const next: FolderKind = k === 'none' ? null : k;
    if (next !== kind) onChoose(next);
    tuck();
  };

  /** Which choice is under the finger (relative to the button), or -1. */
  const under = (x: number, y: number) => {
    const cx = size.current.w / 2;
    const cy = size.current.h / 2;
    let best = -1;
    let bestD = HIT;
    spots.forEach((s, i) => {
      const d = Math.hypot(x - (cx + s.x), y - (cy + s.y));
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  };
  const setHot = (i: number) => {
    if (i === litRef.current) return;
    litRef.current = i;
    setLit(i);
    if (i >= 0) haptic('select');
  };

  // One gesture for both ways in: a tap opens (or tucks) the fan; a press that slides picks what it's let go on.
  const gesture = Gesture.Pan()
    .minDistance(0)
    .runOnJS(true)
    .onBegin(() => {
      press.current = { wasOpen: open, moved: false };
      if (!open) fanOut();
    })
    .onUpdate((e) => {
      if (!press.current) return;
      if (Math.hypot(e.translationX, e.translationY) > SLIDE) press.current.moved = true;
      if (press.current.moved) setHot(under(e.x, e.y));
    })
    .onFinalize(() => {
      const pr = press.current;
      press.current = null;
      const hot = litRef.current;
      setHot(-1);
      if (!pr) return;
      if (pr.moved) {
        if (hot >= 0) choose(choices[hot].k);
        else tuck();
      } else if (pr.wasOpen) tuck();
      // A plain tap leaves the fan open: tap a choice, or anywhere else.
    });

  const label = S.card.kind[current];
  return (
    <View style={{ marginTop: 2, zIndex: 20 }}>
      {open ? (
        // Anywhere else tucks it in (it reaches past the button, over the whole card).
        <RNPressable
          accessibilityLabel={S.a11y.closeMenu}
          onPress={tuck}
          style={{ position: 'absolute', left: -2000, top: -2000, width: 4000, height: 4000 }}
        />
      ) : null}
      <GestureDetector gesture={gesture}>
        <View
          accessible
          accessibilityRole="button"
          accessibilityLabel={S.card.kindLabel(label)}
          accessibilityHint={S.card.kindHint}
          accessibilityState={{ expanded: open }}
          onAccessibilityTap={() => (open ? tuck() : fanOut())}
          onLayout={(e: LayoutChangeEvent) => (size.current = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
          style={{ alignItems: 'center', gap: 2, backgroundColor: p.ground, borderRadius: RADIUS.m, paddingTop: SPACE.s, paddingBottom: 6, paddingHorizontal: 10, minWidth: 56 }}
        >
          <SymbolView name={KIND_SYMBOL[current] as never} size={26} tintColor={kind ? p.accentBright : p.inkFaint} />
          <Text variant="caption" color={kind ? 'accentBright' : 'inkFaint'} numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ fontSize: 11, lineHeight: 14 }}>
            {label}
          </Text>
        </View>
      </GestureDetector>
      {open ? (
        <View pointerEvents="box-none" style={{ position: 'absolute', left: size.current.w / 2, top: size.current.h / 2, width: 0, height: 0 }}>
          {choices.map((c, i) => (
            <Choice key={c.k} k={c.k} label={c.label} on={c.k === current} at={spots[i]} progress={progress[i]} lit={i === lit} still={reduce} onPress={() => choose(c.k)} />
          ))}
        </View>
      ) : null}
    </View>
  );
}
