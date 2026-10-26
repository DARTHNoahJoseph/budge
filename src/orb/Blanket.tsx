/**
 * The opening's teal blanket (src/logic/app/opening.ts): folds of Budge's teal, each edge a wave redrawn on the UI
 * thread every frame so the cloth ripples as if in the wind, with a faint sheen along each fold's top. Reduce
 * Motion: it holds still.
 */
import { useWindowDimensions } from 'react-native';
import { useEffect } from 'react';
import Animated, { Easing, useAnimatedProps, useAnimatedStyle, useFrameCallback, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Path, Rect } from 'react-native-svg';
import { BLANKET, blanketPath } from '../logic/app/opening';

const AnimatedPath = Animated.createAnimatedComponent(Path);

function Fold({ i, t, w, h }: { i: number; t: SharedValue<number>; w: number; h: number }) {
  const count = BLANKET.folds.length;
  const shape = useAnimatedProps(() => ({ d: blanketPath(i, count, t.value, w, h) }));
  return <AnimatedPath animatedProps={shape} fill={BLANKET.folds[i]} stroke="rgba(255,255,255,0.07)" strokeWidth={2} />;
}

export function Blanket({ still }: { still: boolean }) {
  const { width: w, height: h } = useWindowDimensions();
  const t = useSharedValue(0);
  useFrameCallback((f) => {
    t.value = (f.timeSinceFirstFrame ?? 0) / 1000;
  }, !still);
  // Rises out of the splash's plain ground rather than cutting to teal.
  const shown = useSharedValue(0);
  useEffect(() => {
    shown.value = withTiming(1, { duration: 280, easing: Easing.out(Easing.quad) });
  }, [shown]);
  const look = useAnimatedStyle(() => ({ opacity: shown.value }));
  return (
    <Animated.View pointerEvents="none" style={look}>
    <Svg width={w} height={h} pointerEvents="none">
      <Rect x={0} y={0} width={w} height={h} fill={BLANKET.ground} />
      {BLANKET.folds.map((_, i) => (
        <Fold key={i} i={i} t={t} w={w} h={h} />
      ))}
    </Svg>
    </Animated.View>
  );
}
