/**
 * A note's options, fanned out from where it was touched — the orb's fan (src/orb/OrbFan.tsx): each option is its icon
 * and name, no circles, the orb's soft glow under the finger; they spring out on SPRINGS.snappy, 30 ms apart, from
 * 9 o'clock over the top to 3 o'clock, kept inside the card (src/logic/folder/notesView.ts noteFanSpots). Reduce
 * Motion: they fade in where they sit.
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
import { Text, useTheme } from '../ui';
import { S } from '../strings';

export type FanOption = { key: string; label: string; symbol: string; danger?: boolean };
type Point = { x: number; y: number };

const ICON = 24;
const GLOW = 80;
/** The most options a note has (Pin, Subtask, Schedule, Edit, Delete). */
const MAX = 5;

function Option({ o, at, from, progress, still, onPress }: {
  o: FanOption; at: Point; from: Point; progress: SharedValue<number>; still: boolean; onPress: () => void;
}) {
  const { p } = useTheme();
  const [pressed, setPressed] = useState(false);
  const glow = useSharedValue(0);
  useEffect(() => {
    glow.value = withTiming(pressed ? 1 : 0, { duration: pressed ? 90 : 220 });
  }, [pressed, glow]);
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
  const tint = o.danger ? p.stop : p.ink;
  return (
    <Animated.View style={[{ position: 'absolute', left: at.x - FAN.itemW / 2, top: at.y - FAN.itemH / 2, width: FAN.itemW, height: FAN.itemH }, style]}>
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
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        onPress={onPress}
        hitSlop={4}
        style={{ width: FAN.itemW, height: FAN.itemH, alignItems: 'center', justifyContent: 'center', gap: 2 }}
      >
        <SymbolView name={o.symbol as never} size={ICON} tintColor={tint} />
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.3}
          style={{
            fontFamily: FONTS.uiMedium, fontSize: 11, lineHeight: 14, color: tint,
            textShadowColor: p.surface, textShadowRadius: 6, textShadowOffset: { width: 0, height: 1 },
          }}
        >
          {o.label}
        </Text>
      </RNPressable>
    </Animated.View>
  );
}

export function NoteFan({ options, origin, spots, onChoose, onClose, announce = S.card.note.options }: {
  options: FanOption[];
  /** What VoiceOver says as it opens. */
  announce?: string;
  /** Where it was touched (kept inside the card), in the layer's coordinates. */
  origin: Point;
  spots: Point[];
  /** Runs the option (the fan tucks itself in). */
  onChoose: (key: string) => void;
  /** It has tucked in: take it away. */
  onClose: () => void;
}) {
  const { p } = useTheme();
  const reduce = useReduceMotion();
  const progress = [useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0)];
  const shown = options.slice(0, MAX);
  const closing = useRef(false);
  const backstop = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (backstop.current) clearTimeout(backstop.current); }, []);

  useEffect(() => {
    progress.forEach((v, i) => {
      v.value = reduce ? withTiming(1, { duration: CROSSFADE_MS }) : withDelay(i * 30, withSpring(1, { ...SPRINGS.snappy }));
    });
    AccessibilityInfo.announceForAccessibility(announce);
    // Fans out once, as it arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  const choose = (key: string) => {
    if (closing.current) return;
    haptic('select');
    onChoose(key);
    tuck();
  };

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
        <Option key={o.key} o={o} at={spots[i]} from={origin} progress={progress[i]} still={reduce} onPress={() => choose(o.key)} />
      ))}
    </View>
  );
}
