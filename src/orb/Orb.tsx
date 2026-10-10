/**
 * Budge 2 — the orb, adapted from Budge's src/orb/Orb.tsx (commit 3a6520b).
 * What a touch means is decided by src/logic/orb/gesture.ts: tap = menu, hold
 * and let go = capture, hold and move = drag. Original notes follow.
 *
 * The B (Rubik Black, close to the wordmark's own B) is the
 * nucleus, with a soft teal glow, and the five wordmark dots orbit it clockwise, each on its own tilted path, passing in
 * front of and behind it. It breathes, bobs, and squashes when touched.
 *
 * Tap → onPress (the menu). Press and hold 300ms, then drag → it moves; let go
 * and it stays (onMoveEnd). Calm (Reduce Motion or Low Power): the dots drift
 * 4× slower and the breathing stops. Geometry: ./geometry.ts.
 */

import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Text, View, type GestureResponderEvent } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
  cancelAnimation,
  Easing,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
// Rubik Black: the closest open-licensed match to the B in the Budge wordmark
// (Milker, which is personal-use only).
import { useFonts, Rubik_900Black } from '@expo-google-fonts/rubik';
import { CHARACTER as character } from '../design/palette';
import { haptic } from '../design/haptics';
import { useTheme } from '../ui/ThemeProvider';
import { S } from '../strings';
import { HOLD_MS, classifyOrbRelease, isDragging } from '../logic/orb/gesture';
import {
  DOTS,
  dotAt,
  touchSize,
  clampCenter,
  step,
  describeSpot,
  type Dot,
  type Point,
  type Screen,
  type Direction,
} from '../logic/orb/geometry';

/** How much bigger the orb is as the loading screen. */
const HERO_SCALE = 2.4;
const DOT_COLORS = [character.nudge, character.mudge, character.budge, character.hudge, character.judge];

export interface OrbProps {
  size: number;
  /** The orb's centre, in window coordinates. */
  center: Point;
  calm: boolean;
  onPress?: () => void;
  /** Hold and let go without moving. */
  onCapture?: () => void;
  onMoveEnd?: (c: Point) => void;
  screen?: Screen;
  /** false: just the orb (the Settings preview) — no touch, no positioning. */
  interactive?: boolean;
  /** The loading screen: big in the middle of the screen. When it turns off,
   *  the orb shrinks and glides to its spot (or just appears there, calm). */
  hero?: boolean;
}

function OrbDot({
  dot,
  color,
  time,
  sphereR,
  layer,
  box,
}: {
  dot: Dot;
  color: string;
  time: SharedValue<number>;
  sphereR: number;
  layer: 'front' | 'back';
  box: number;
}) {
  const d = Math.max(4, sphereR * 0.34);
  const style = useAnimatedStyle(() => {
    const p = dotAt(dot, time.value, sphereR);
    const mine = (layer === 'front') === p.front;
    return {
      opacity: mine ? p.opacity : 0,
      transform: [{ translateX: p.x }, { translateY: p.y }, { scale: p.scale }],
    };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: 'absolute',
          left: box / 2 - d / 2,
          top: box / 2 - d / 2,
          width: d,
          height: d,
          borderRadius: d / 2,
          backgroundColor: color,
          shadowColor: color,
          shadowOpacity: 0.7,
          shadowRadius: d * 0.6,
          shadowOffset: { width: 0, height: 0 },
        },
        style,
      ]}
    />
  );
}

export function Orb({
  size,
  center,
  calm,
  onPress,
  onCapture,
  onMoveEnd,
  screen,
  interactive = true,
  hero = false,
}: OrbProps) {
  const [fontsLoaded] = useFonts({ Rubik_900Black });
  const palette = useTheme().p;
  const box = interactive ? touchSize(size) : size;
  const sphere = size / 1.5;
  const sphereR = sphere / 2;

  // Time for the dots, advanced every frame (slower when calm).
  const time = useSharedValue(0);
  const speed = useSharedValue(calm ? 0.25 : 1);
  useEffect(() => {
    speed.value = calm ? 0.25 : 1;
  }, [calm, speed]);
  useFrameCallback((f) => {
    time.value += ((f.timeSincePreviousFrame ?? 16) / 1000) * speed.value;
  });

  // Breathing and bob; off when calm.
  const breath = useSharedValue(0);
  useEffect(() => {
    if (calm) {
      cancelAnimation(breath);
      breath.value = withTiming(0, { duration: 300 });
    } else {
      breath.value = withRepeat(
        withTiming(1, { duration: 2000, easing: Easing.inOut(Easing.sin) }),
        -1,
        true,
      );
    }
  }, [calm, breath]);

  // Touch: squash on press, lift while carried.
  const press = useSharedValue(1);
  const lift = useSharedValue(0);
  const px = useSharedValue(center.x);
  const py = useSharedValue(center.y);
  const g = useRef({
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
    t0: 0,
    far: 0,
    sx: 0,
    sy: 0,
    ox: 0,
    oy: 0,
    moved: false,
    carrying: false,
  });
  // Hero (loading): big in the middle. Leaving hero, it glides to its spot.
  const heroScale = useSharedValue(hero ? HERO_SCALE : 1);
  const wasHero = useRef(hero);
  useEffect(() => {
    if (g.current.carrying) return;
    const mid = screen ? { x: screen.w / 2, y: screen.h / 2 } : center;
    const to = hero ? mid : center;
    if (wasHero.current && !hero && !calm) {
      const spring = { damping: 18, stiffness: 120, mass: 0.9 };
      px.value = withSpring(to.x, spring);
      py.value = withSpring(to.y, spring);
      heroScale.value = withSpring(1, spring);
    } else {
      px.value = to.x;
      py.value = to.y;
      heroScale.value = hero ? HERO_SCALE : 1;
    }
    wasHero.current = hero;
  }, [hero, calm, center.x, center.y, screen, px, py, heroScale]);
  useEffect(() => () => clearTimeout(g.current.timer), []);

  const place = useAnimatedStyle(() =>
    interactive
      ? { left: px.value - box / 2, top: py.value - box / 2 }
      : {},
  );
  const body = useAnimatedStyle(() => ({
    transform: [
      { translateY: -1.5 * breath.value },
      {
        scale:
          (1 + 0.03 * breath.value) * press.value * (1 + 0.08 * lift.value) * heroScale.value,
      },
    ],
  }));
  // The glow around the B: soft, and a little brighter while it's carried.
  const glow = useAnimatedStyle(() => ({
    opacity: 0.55 + 0.1 * breath.value + 0.35 * lift.value,
  }));

  const clamp = (p: Point) => (screen ? clampCenter(p, size, screen) : p);

  const art = (
    <Animated.View style={[{ width: box, height: box }, body]} pointerEvents="none">
      {DOTS.map((d, i) => (
        <OrbDot key={`b${i}`} dot={d} color={DOT_COLORS[i]} time={time} sphereR={sphereR} layer="back" box={box} />
      ))}
      {/* The nucleus: the B itself, with a soft glow behind it. */}
      <Animated.View
        style={[
          { position: 'absolute', left: box / 2 - sphereR * 1.5, top: box / 2 - sphereR * 1.5 },
          glow,
        ]}
      >
        {/* A round glow: many soft stops, fully clear well before the edge. */}
        <Svg width={sphereR * 3} height={sphereR * 3}>
          <Defs>
            <RadialGradient id="nucleusGlow" cx="50%" cy="50%" r="50%" gradientUnits="objectBoundingBox">
              <Stop offset="0" stopColor={palette.accentBright} stopOpacity="0.42" />
              <Stop offset="0.25" stopColor={palette.accentBright} stopOpacity="0.28" />
              <Stop offset="0.5" stopColor={palette.accentBright} stopOpacity="0.12" />
              <Stop offset="0.75" stopColor={palette.accentBright} stopOpacity="0.03" />
              <Stop offset="0.92" stopColor={palette.accentBright} stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Circle cx={sphereR * 1.5} cy={sphereR * 1.5} r={sphereR * 1.5} fill="url(#nucleusGlow)" />
        </Svg>
      </Animated.View>
      <View
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          right: 0,
          bottom: 0,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text
          allowFontScaling={false}
          style={{
            color: palette.accentBright,
            fontSize: sphere * 0.82,
            lineHeight: sphere * 0.98,
            fontFamily: fontsLoaded ? 'Rubik_900Black' : undefined,
            fontWeight: fontsLoaded ? undefined : '900',
            marginTop: sphere * 0.03,
          }}
        >
          B
        </Text>
      </View>
      {DOTS.map((d, i) => (
        <OrbDot key={`f${i}`} dot={d} color={DOT_COLORS[i]} time={time} sphereR={sphereR} layer="front" box={box} />
      ))}
    </Animated.View>
  );

  if (!interactive) return art;

  const moveBy = (dir: Direction) => {
    if (!screen) return;
    const next = step(center, dir, size, screen);
    onMoveEnd?.(next);
    AccessibilityInfo.announceForAccessibility(describeSpot(next, screen));
  };

  return (
    <Animated.View
      style={[{ position: 'absolute', width: box, height: box }, place]}
      accessible
      accessibilityRole="button"
      accessibilityLabel={S.orbLabel}
      accessibilityHint={S.orbHint}
      accessibilityValue={screen ? { text: describeSpot(center, screen) } : undefined}
      accessibilityActions={[
        { name: 'activate' },
        { name: 'capture', label: S.orbCapture },
        { name: 'up', label: 'Move up' },
        { name: 'down', label: 'Move down' },
        { name: 'left', label: 'Move left' },
        { name: 'right', label: 'Move right' },
      ]}
      onAccessibilityAction={(e) => {
        const n = e.nativeEvent.actionName;
        if (n === 'activate') onPress?.();
        else if (n === 'capture') onCapture?.();
        else if (n === 'up' || n === 'down' || n === 'left' || n === 'right') moveBy(n);
      }}
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => !g.current.carrying}
      onResponderGrant={(e: GestureResponderEvent) => {
        const s = g.current;
        s.t0 = Date.now();
        s.far = 0;
        s.sx = e.nativeEvent.pageX;
        s.sy = e.nativeEvent.pageY;
        s.ox = px.value;
        s.oy = py.value;
        s.moved = false;
        s.carrying = false;
        press.value = withSpring(0.92, { damping: 14, stiffness: 400 });
        clearTimeout(s.timer);
        // At the hold: lift a little and tick, so the finger knows it can let go
        // (capture) or move (drag). Carrying starts only once it moves.
        s.timer = setTimeout(() => {
          if (s.moved) return;
          press.value = withSpring(1);
          lift.value = withSpring(1);
          haptic('select');
        }, HOLD_MS);
      }}
      onResponderMove={(e: GestureResponderEvent) => {
        const s = g.current;
        const dx = e.nativeEvent.pageX - s.sx;
        const dy = e.nativeEvent.pageY - s.sy;
        s.far = Math.max(s.far, Math.hypot(dx, dy));
        const heldMs = Date.now() - s.t0;
        if (!s.carrying && isDragging({ heldMs, movedPt: s.far })) s.carrying = true;
        if (s.carrying) {
          const p = clamp({ x: s.ox + dx, y: s.oy + dy });
          px.value = p.x;
          py.value = p.y;
        } else if (heldMs < HOLD_MS && classifyOrbRelease({ heldMs, movedPt: s.far }) === 'cancel') {
          s.moved = true;
          clearTimeout(s.timer);
          press.value = withSpring(1);
        }
      }}
      onResponderRelease={() => {
        const s = g.current;
        clearTimeout(s.timer);
        press.value = withSpring(1, { damping: 9, stiffness: 300 });
        lift.value = withSpring(0);
        if (s.carrying) {
          s.carrying = false;
          onMoveEnd?.(clamp({ x: px.value, y: py.value }));
          return;
        }
        if (s.moved) return;
        const intent = classifyOrbRelease({ heldMs: Date.now() - s.t0, movedPt: s.far });
        if (intent === 'menu') onPress?.();
        else if (intent === 'capture') onCapture?.();
      }}
      onResponderTerminate={() => {
        const s = g.current;
        clearTimeout(s.timer);
        press.value = withSpring(1);
        lift.value = withSpring(0);
        if (s.carrying) {
          s.carrying = false;
          onMoveEnd?.(clamp({ x: px.value, y: py.value }));
        }
      }}
    >
      {art}
    </Animated.View>
  );
}
