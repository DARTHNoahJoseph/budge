/**
 * A note's (or an idea's) options, fanned out from where it was touched — the orb's fan (src/orb/OrbFan.tsx): each
 * option is its icon and name, no circles, on a soft cloud of the screen's ground (FanCloud) so it reads over
 * anything, the orb's glow under the finger; they spring out on SPRINGS.snappy, 30 ms apart, from 9 o'clock over the
 * top to 3 o'clock, kept inside the card (src/logic/folder/notesView.ts noteFanSpots). Reduce Motion: they fade in
 * where they sit.
 *
 * Two ways to choose: lift and tap an option, or keep the finger down and slide onto one — it glows (a tick as it
 * changes) — and let go. An option that `opens` swaps the fan for its second ring (`ringFor`), which springs out
 * the same way; pick from there.
 *
 * It's drawn on the card's layer (over the whole screen). Under the options, a clear catcher covers everything: a
 * touch anywhere that isn't an option — the space around them, another note, the page, the tabs, the scrim — tucks
 * the fan in and does nothing else. Choosing an option runs it and tucks the fan in.
 */
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable as RNPressable, StyleSheet, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { haptic } from '../design/haptics';
import { CROSSFADE_MS, SPRINGS } from '../design/motion';
import { FONTS } from '../design/type';
import { useReduceMotion } from '../design/useMotion';
import { FAN } from '../logic/folder/notesView';
import { pageUnder } from '../logic/orb/fanMenu';
import { FanCloud, Text, useTheme } from '../ui';
import { S } from '../strings';

export type FanOption = {
  key: string; label: string; symbol: string; danger?: boolean;
  /** Drawn in this color (an urgency, a Space). */ color?: string;
  /** The current choice (checked). */ on?: boolean;
  /** Choosing it opens a second ring instead of running it. */ opens?: boolean;
};
type Point = { x: number; y: number };

const ICON = 24;
const GLOW = 80;
/** The most options a fan has (an idea: Open, Pin, Done, Urgency, Spaces, Delete). */
const MAX = 6;
/** How far the finger must travel before letting go off every option counts as "never mind". */
const DEADZONE = 14;
/** How near an option the sliding finger must be to light it. */
const REACH = FAN.itemW * 0.62;

function Option({ o, at, from, progress, still, lit, onPress }: {
  o: FanOption; at: Point; from: Point; progress: SharedValue<number>; still: boolean; lit: boolean; onPress: () => void;
}) {
  const { p } = useTheme();
  const [pressed, setPressed] = useState(false);
  const glow = useSharedValue(0);
  useEffect(() => {
    glow.value = withTiming(pressed || lit ? 1 : 0, { duration: pressed || lit ? 90 : 220 });
  }, [pressed, lit, glow]);
  const style = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: still
      ? []
      : [
          { translateX: (from.x - at.x) * (1 - progress.value) },
          { translateY: (from.y - at.y) * (1 - progress.value) },
          { scale: (0.6 + 0.4 * progress.value) * (1 + 0.08 * glow.value) },
        ],
  }));
  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.value }));
  const icon = o.danger ? p.stop : o.color ?? p.ink;
  const name = o.danger ? p.stop : p.ink;
  return (
    <Animated.View style={[{ position: 'absolute', left: at.x - FAN.itemW / 2, top: at.y - FAN.itemH / 2, width: FAN.itemW, height: FAN.itemH }, style]}>
      {/* The cloud: the ground, feathered, so the icon and name keep their color over whatever is under them. */}
      <FanCloud id={`note-${o.key}`} width={FAN.itemW + 28} height={FAN.itemH + 18} left={-14} top={-9} />
      {/* The orb's glow: soft, round, clear well before its edge. */}
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: FAN.itemW / 2 - GLOW / 2, top: FAN.itemH / 2 - GLOW / 2 }, glowStyle]}>
        <Svg width={GLOW} height={GLOW}>
          <Defs>
            <RadialGradient id={`noteGlow-${o.key}`} cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={p.accentBright} stopOpacity="0.45" />
              <Stop offset="0.38" stopColor={p.accentBright} stopOpacity="0.2" />
              <Stop offset="0.72" stopColor={p.accentBright} stopOpacity="0.04" />
              <Stop offset="1" stopColor={p.accentBright} stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Circle cx={GLOW / 2} cy={GLOW / 2} r={GLOW / 2} fill={`url(#noteGlow-${o.key})`} />
        </Svg>
      </Animated.View>
      <RNPressable
        accessibilityRole="button"
        accessibilityLabel={o.label}
        accessibilityState={o.on ? { selected: true } : undefined}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        onPress={onPress}
        hitSlop={4}
        style={{ width: FAN.itemW, height: FAN.itemH, alignItems: 'center', justifyContent: 'center', gap: 2 }}
      >
        <SymbolView name={o.symbol as never} size={ICON} tintColor={icon} />
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.3}
          style={{
            fontFamily: o.on ? FONTS.uiBold : FONTS.uiMedium, fontSize: 11, lineHeight: 14, color: name,
            textShadowColor: p.ground, textShadowRadius: 6, textShadowOffset: { width: 0, height: 1 },
          }}
        >
          {o.label}
        </Text>
      </RNPressable>
    </Animated.View>
  );
}

export function NoteFan({ options, origin, spots, place, ringFor, finger = null, release = 0, onChoose, onClose, announce = S.card.note.options }: {
  options: FanOption[];
  /** What VoiceOver says as it opens. */
  announce?: string;
  /** Where it was touched (kept inside the card), in the layer's coordinates. */
  origin: Point;
  spots: Point[];
  /** Where a ring of `count` options sits (needed for a second ring of a different size). */
  place?: (count: number) => Point[];
  /** An option that `opens`: its second ring, and what VoiceOver says as it opens. */
  ringFor?: (key: string) => { options: FanOption[]; announce: string } | null;
  /** While the finger that opened it is still down: where it is (layer coordinates). */
  finger?: Point | null;
  /** Bumped when that finger lets go. */
  release?: number;
  /** Runs the option (the fan tucks itself in). */
  onChoose: (key: string) => void;
  /** It has tucked in: take it away. */
  onClose: () => void;
}) {
  const { p } = useTheme();
  const reduce = useReduceMotion();
  const progress = [useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0)];
  const [ring, setRing] = useState<{ n: number; options: FanOption[]; spots: Point[]; announce: string }>({ n: 0, options, spots, announce });
  const shown = ring.options.slice(0, MAX);
  const closing = useRef(false);
  const backstop = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (backstop.current) clearTimeout(backstop.current); }, []);

  // Fans out as it arrives, and again (from the same point) when a second ring replaces the first.
  useEffect(() => {
    progress.forEach((v, i) => {
      v.value = 0;
      v.value = reduce ? withTiming(1, { duration: CROSSFADE_MS }) : withDelay(i * 30, withSpring(1, { ...SPRINGS.snappy }));
    });
    AccessibilityInfo.announceForAccessibility(ring.announce);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ring.n]);

  const tuck = () => {
    if (closing.current) return;
    closing.current = true;
    // Explicit 'worklet': the Babel plugin only workletizes a callback written straight into withTiming (OrbFan e481522).
    const closed = (done?: boolean) => {
      'worklet';
      if (done) runOnJS(onClose)();
    };
    // Backstop: if the completion ever reports done=false, the fan still goes (onClose is seq-guarded, so a second call is harmless).
    backstop.current = setTimeout(onClose, (reduce ? CROSSFADE_MS : 140) + 250);
    progress.forEach((v, i) => {
      v.value = withTiming(0, { duration: reduce ? CROSSFADE_MS : 140 }, i === 0 ? closed : undefined);
    });
  };

  const choose = (o: FanOption) => {
    if (closing.current) return;
    const next = o.opens ? ringFor?.(o.key) : null;
    if (next && next.options.length) {
      haptic('light');
      const opts = next.options.slice(0, MAX);
      setRing((r) => ({ n: r.n + 1, options: opts, spots: place ? place(opts.length) : r.spots, announce: next.announce }));
      return;
    }
    haptic('select');
    onChoose(o.key);
    tuck();
  };

  // Sliding: the option under the finger glows (a tick as it changes); letting go chooses it. Letting go where it
  // was held keeps the fan open to tap; letting go anywhere else, off every option, tucks it in.
  const lit = finger && ring.n === 0 ? pageUnder(finger, ring.spots.slice(0, shown.length), REACH) : -1;
  const lastLit = useRef(-1);
  const start = useRef<Point | null>(null);
  const moved = useRef(0);
  useEffect(() => {
    if (!finger) return;
    if (!start.current) start.current = finger;
    moved.current = Math.max(moved.current, Math.hypot(finger.x - start.current.x, finger.y - start.current.y));
  }, [finger]);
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
    lastLit.current = -1;
    if (i >= 0 && shown[i]) choose(shown[i]);
    else if (moved.current > DEADZONE) tuck();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [release]);

  const dot = useAnimatedStyle(() => ({ opacity: 0.35 * progress[0].value }));

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal onAccessibilityEscape={tuck}>
      {/* The catcher: any touch that isn't on an option tucks the fan in, and goes no further. */}
      <RNPressable accessibilityLabel={S.a11y.closeMenu} onPressIn={tuck} onPress={tuck} style={StyleSheet.absoluteFill} />
      <Animated.View
        pointerEvents="none"
        style={[{ position: 'absolute', left: origin.x - 5, top: origin.y - 5, width: 10, height: 10, borderRadius: 5, backgroundColor: p.accentBright }, dot]}
      />
      {shown.map((o, i) => (
        <Option key={`${ring.n}:${o.key}`} o={o} at={ring.spots[i]} from={origin} progress={progress[i]} still={reduce} lit={i === lit} onPress={() => choose(o)} />
      ))}
    </View>
  );
}
