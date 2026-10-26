/**
 * Tuck mode's dock: two boxes, Cancel on the left and Tuck on the right, that come up from below the screen as tuck
 * mode starts — like something jumping out of the water onto a dock (founder, 2026-10-26). Each leaps a little past
 * its place (DOCK.leap), drops onto it with a small squash from its bottom edge, and rises tilted outward, then
 * sways upright; the right box follows the left by DOCK.staggerMs, and a light tick lands with each. Leaving, they
 * sink back under. Reduce Motion: they fade in and out where they sit.
 *
 * It stays mounted while it sinks (`open` false), then takes itself away.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { haptic } from '../design/haptics';
import { CROSSFADE_MS, DOCK } from '../design/motion';
import { RADIUS, SPACE } from '../design/space';
import { useReduceMotion } from '../design/useMotion';
import { Pressable, Text, useTheme } from '../ui';
import { S } from '../strings';

const HEIGHT = 54;

type Motion = { y: SharedValue<number>; tilt: SharedValue<number>; squash: SharedValue<number>; shown: SharedValue<number> };

function useBox(): Motion {
  return { y: useSharedValue<number>(DOCK.from), tilt: useSharedValue(0), squash: useSharedValue(1), shown: useSharedValue(0) };
}

/** Up out of the water: leap past the place, land with a bounce and a squash, sway upright. */
function rise(m: Motion, side: -1 | 1, delay: number, reduce: boolean) {
  if (reduce) {
    m.y.value = 0;
    m.tilt.value = 0;
    m.squash.value = 1;
    m.shown.value = withDelay(delay, withTiming(1, { duration: CROSSFADE_MS }));
    return;
  }
  m.y.value = DOCK.from;
  m.tilt.value = side * DOCK.tilt;
  m.squash.value = 1;
  m.shown.value = withDelay(delay, withTiming(1, { duration: 120 }));
  m.y.value = withDelay(
    delay,
    withSequence(withTiming(-DOCK.leap, { duration: DOCK.leapMs, easing: Easing.out(Easing.cubic) }), withSpring(0, { ...DOCK.land })),
  );
  m.squash.value = withDelay(
    delay + DOCK.leapMs + 60,
    withSequence(withTiming(DOCK.squash, { duration: 70, easing: Easing.out(Easing.quad) }), withSpring(1, { ...DOCK.land })),
  );
  m.tilt.value = withDelay(delay + DOCK.leapMs * 0.6, withSpring(0, { ...DOCK.sway }));
}

/** Back under. */
function sink(m: Motion, reduce: boolean, done?: () => void) {
  const end = (finished?: boolean) => {
    'worklet';
    if (finished && done) runOnJS(done)();
  };
  if (reduce) {
    m.shown.value = withTiming(0, { duration: CROSSFADE_MS }, end);
    return;
  }
  m.y.value = withTiming(DOCK.from, { duration: DOCK.sinkMs, easing: Easing.in(Easing.cubic) }, end);
  m.shown.value = withTiming(0, { duration: DOCK.sinkMs });
}

function Box({ m, children }: { m: Motion; children: React.ReactNode }) {
  const style = useAnimatedStyle(() => ({
    opacity: m.shown.value,
    transform: [{ translateY: m.y.value }, { rotate: `${m.tilt.value}deg` }, { scaleY: m.squash.value }],
  }));
  return <Animated.View style={[{ flex: 1, transformOrigin: 'bottom' }, style]}>{children}</Animated.View>;
}

export function TuckDock({ open, count, bottom, onCancel, onTuck }: {
  open: boolean;
  /** How many ideas are marked. */
  count: number;
  /** Where the dock's bottom edge sits above the screen's. */
  bottom: number;
  onCancel: () => void;
  onTuck: () => void;
}) {
  const { p } = useTheme();
  const reduce = useReduceMotion();
  const left = useBox();
  const right = useBox();
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      rise(left, -1, 0, reduce);
      rise(right, 1, DOCK.staggerMs, reduce);
      if (!reduce) {
        const a = setTimeout(() => haptic('light'), DOCK.leapMs + 60);
        const b = setTimeout(() => haptic('light'), DOCK.leapMs + 60 + DOCK.staggerMs);
        return () => (clearTimeout(a), clearTimeout(b));
      }
      return;
    }
    sink(left, reduce);
    sink(right, reduce, () => setMounted(false));
    // The shared values are stable; this runs as the dock opens or closes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, reduce]);

  if (!mounted) return null;
  const ready = count > 0;
  return (
    <View
      pointerEvents={open ? 'box-none' : 'none'}
      style={{ position: 'absolute', left: SPACE.l, right: SPACE.l, bottom, flexDirection: 'row', gap: SPACE.m }}
    >
      <Box m={left}>
        <Pressable
          accessibilityLabel={S.cancel}
          haptic="light"
          onPress={onCancel}
          style={{ height: HEIGHT, borderRadius: RADIUS.l, alignItems: 'center', justifyContent: 'center', backgroundColor: p.surface, borderWidth: 0.5, borderColor: p.line }}
        >
          <Text variant="headline" color="inkSoft">{S.cancel}</Text>
        </Pressable>
      </Box>
      <Box m={right}>
        <Pressable
          accessibilityLabel={S.ideaFan.tuckN(count)}
          accessibilityState={{ disabled: !ready }}
          disabled={!ready}
          onPress={onTuck}
          style={{ height: HEIGHT, borderRadius: RADIUS.l, alignItems: 'center', justifyContent: 'center', backgroundColor: ready ? p.accent : p.surfaceSunken }}
        >
          <Text variant="headline" color={ready ? 'onAccent' : 'inkFaint'}>{S.ideaFan.tuckN(count)}</Text>
        </Pressable>
      </Box>
    </View>
  );
}
