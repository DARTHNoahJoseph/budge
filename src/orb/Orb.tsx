/**
 * Budge 2 — the orb, adapted from Budge's src/orb/Orb.tsx (commit 3a6520b).
 * What a touch means is decided by src/logic/orb/gesture.ts: tap = menu, hold
 * and let go = capture, hold and move = drag; with the menu open, hold = tuck the menu and move freely.
 * Original notes follow.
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
  withSequence,
  withSpring,
  withTiming,
  withDelay,
  interpolateColor,
  cancelAnimation,
  Easing,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
// Rubik Black: the closest open-licensed match to the B in the Budge wordmark
// (Milker, which is personal-use only).
import { useFonts, Rubik_900Black } from '@expo-google-fonts/rubik';
import { CHARACTER as character } from '../design/palette';
import { SPRINGS } from '../design/motion';
import { INTRO_FALL_MS } from '../logic/app/opening';
import { haptic } from '../design/haptics';
import { useTheme } from '../ui/ThemeProvider';
import { S } from '../strings';
import { HOLD_MS, createOrbTracker } from '../logic/orb/gesture';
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

/** How many points the orb grows while it's grabbed to move (about an eighth of an inch). */
const GRAB_GROW = 20;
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
  /** A slide off the orb: the page fan follows the finger (page coordinates); end(picked) on release, end(false) if interrupted. */
  onFan?: { move: (x: number, y: number) => void; end: (release: boolean) => void };
  onMoveEnd?: (c: Point) => void;
  /** The menu is out: a hold on the orb tucks it in (onTuck) and the orb moves freely. */
  menuOpen?: boolean;
  onTuck?: () => void;
  screen?: Screen;
  /** false: just the orb (the Settings preview) — no touch, no positioning. */
  interactive?: boolean;
  /** Bumped to glide the orb back to `center` (after it was dropped on a place that took it). */
  sendHome?: number;
  /** Bumped when something is marked done: a warm glow and quickened dots, once (the glow only, when calm). */
  cheer?: number;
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
  onFan,
  onMoveEnd,
  menuOpen = false,
  onTuck,
  screen,
  interactive = true,
  hero = false,
  cheer,
  sendHome,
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

  // "Done": a warm glow that fades, and dots that quicken and settle (when calm, the glow alone).
  const warm = useSharedValue(0);
  const cheered = useRef(cheer ?? 0);
  useEffect(() => {
    if (!cheer || cheer === cheered.current) return;
    cheered.current = cheer;
    warm.value = withSequence(withTiming(1, { duration: 220 }), withTiming(0, { duration: 900 }));
    if (!calm) speed.value = withSequence(withTiming(3, { duration: 220 }), withTiming(1, { duration: 900 }));
  }, [cheer, calm, warm, speed]);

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
  // Grabbed to move: it swells by GRAB_GROW points (about an eighth of an inch) with a little overshoot, and settles back on the drop.
  const grab = useSharedValue(0);
  const px = useSharedValue(center.x);
  const py = useSharedValue(center.y);
  // Read at touch time (the timer and handlers outlive a render).
  const menuOpenRef = useRef(menuOpen);
  menuOpenRef.current = menuOpen;
  const onTuckRef = useRef(onTuck);
  onTuckRef.current = onTuck;
  const g = useRef({
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
    track: createOrbTracker(),
    sx: 0,
    sy: 0,
    ox: 0,
    oy: 0,
  });
  // Hero (the opening): big in the middle, its B white on the teal blanket. Leaving hero, it falls into its place
  // (src/logic/app/opening.ts) — accelerating down like something dropped, shrinking as it goes, the B turning back
  // to teal — and lands with a small squash and a tick.
  const heroScale = useSharedValue(hero ? HERO_SCALE : 1);
  const wasHero = useRef(hero);
  useEffect(() => {
    if (g.current.track.isCarrying()) return;
    const mid = screen ? { x: screen.w / 2, y: screen.h / 2 } : center;
    const to = hero ? mid : center;
    if (wasHero.current && !hero && !calm) {
      px.value = withTiming(to.x, { duration: INTRO_FALL_MS, easing: Easing.inOut(Easing.quad) });
      py.value = withTiming(to.y, { duration: INTRO_FALL_MS, easing: Easing.in(Easing.quad) });
      heroScale.value = withTiming(1, { duration: INTRO_FALL_MS, easing: Easing.out(Easing.cubic) });
      press.value = withDelay(
        INTRO_FALL_MS,
        withSequence(withTiming(0.86, { duration: 90, easing: Easing.out(Easing.quad) }), withSpring(1, { damping: 12, stiffness: 240, mass: 1 })),
      );
      const landed = setTimeout(() => haptic('light'), INTRO_FALL_MS);
      wasHero.current = hero;
      return () => clearTimeout(landed);
    } else {
      px.value = to.x;
      py.value = to.y;
      heroScale.value = hero ? HERO_SCALE : 1;
    }
    wasHero.current = hero;
  }, [hero, calm, center.x, center.y, screen, px, py, heroScale]);
  // Dropped on a place that took it: back to its spot (the calm spring; at once with Reduce Motion).
  const sentHome = useRef(sendHome ?? 0);
  useEffect(() => {
    if (!sendHome || sendHome === sentHome.current) return;
    sentHome.current = sendHome;
    if (calm) {
      px.value = center.x;
      py.value = center.y;
    } else {
      px.value = withSpring(center.x, { damping: SPRINGS.calm.damping, stiffness: SPRINGS.calm.stiffness, mass: SPRINGS.calm.mass });
      py.value = withSpring(center.y, { damping: SPRINGS.calm.damping, stiffness: SPRINGS.calm.stiffness, mass: SPRINGS.calm.mass });
    }
  }, [sendHome, calm, center.x, center.y, px, py]);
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
          (1 + 0.03 * breath.value) * press.value * (1 + 0.08 * lift.value) * (1 + (GRAB_GROW / size) * grab.value) * heroScale.value,
      },
    ],
  }));
  // The glow around the B: soft, and a little brighter while it's carried.
  // White on the opening's blanket, teal once it's in its place.
  const accent = palette.accentBright;
  const bColor = useAnimatedStyle(() => ({ color: interpolateColor(heroScale.value, [1, HERO_SCALE], [accent, '#FFFFFF']) }));
  const glow = useAnimatedStyle(() => ({
    opacity: Math.min(1, 0.55 + 0.1 * breath.value + 0.35 * lift.value + 0.45 * warm.value),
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
        <Animated.Text
          allowFontScaling={false}
          style={[{
            fontSize: sphere * 0.82,
            lineHeight: sphere * 0.98,
            fontFamily: fontsLoaded ? 'Rubik_900Black' : undefined,
            fontWeight: fontsLoaded ? undefined : '900',
            marginTop: sphere * 0.03,
          }, bColor]}
        >
          B
        </Animated.Text>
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
      onResponderTerminationRequest={() => !g.current.track.keepTouch()}
      onResponderGrant={(e: GestureResponderEvent) => {
        const s = g.current;
        s.sx = e.nativeEvent.pageX;
        s.sy = e.nativeEvent.pageY;
        s.ox = px.value;
        s.oy = py.value;
        s.track.down(Date.now(), s.sx, s.sy, menuOpenRef.current);
        press.value = withSpring(0.92, { damping: 14, stiffness: 400 });
        clearTimeout(s.timer);
        // At the hold: lift a little and tick, so the finger knows it can let go
        // (capture) or move (drag).
        s.timer = setTimeout(() => {
          if (!s.track.hold(Date.now())) return;
          // Menu out: the hold tucks it in, and the orb is free to move.
          if (menuOpenRef.current) onTuckRef.current?.();
          press.value = withSpring(1);
          lift.value = withSpring(1);
          haptic('select');
        }, HOLD_MS);
      }}
      onResponderMove={(e: GestureResponderEvent) => {
        const s = g.current;
        const x = e.nativeEvent.pageX;
        const y = e.nativeEvent.pageY;
        const step = s.track.move(Date.now(), x, y);
        if (step === 'fan') {
          clearTimeout(s.timer);
          press.value = withSpring(1);
          onFan?.move(x, y);
        } else if (step === 'startDrag' || step === 'drag') {
          if (step === 'startDrag') {
            // The signal it's yours to move: the menu tucks in, a firm tick, and it swells.
            if (menuOpenRef.current) onTuckRef.current?.();
            haptic('medium');
            grab.value = withSpring(1, { damping: 9, stiffness: 320 });
          }
          const p = clamp({ x: s.ox + x - s.sx, y: s.oy + y - s.sy });
          px.value = p.x;
          py.value = p.y;
        }
      }}
      onResponderRelease={() => {
        const s = g.current;
        clearTimeout(s.timer);
        press.value = withSpring(1, { damping: 9, stiffness: 300 });
        lift.value = withSpring(0);
        grab.value = withSpring(0, { damping: 14, stiffness: 260 });
        const intent = s.track.up(Date.now());
        if (intent === 'drag') onMoveEnd?.(clamp({ x: px.value, y: py.value }));
        else if (intent === 'menu') onPress?.();
        else if (intent === 'capture') onCapture?.();
        else if (intent === 'fan') onFan?.end(true);
      }}
      onResponderTerminate={() => {
        const s = g.current;
        clearTimeout(s.timer);
        press.value = withSpring(1);
        lift.value = withSpring(0);
        grab.value = withSpring(0, { damping: 14, stiffness: 260 });
        if (s.track.isCarrying()) onMoveEnd?.(clamp({ x: px.value, y: py.value }));
        onFan?.end(false);
        s.track.down(0, 0, 0);
      }}
    >
      {art}
    </Animated.View>
  );
}
