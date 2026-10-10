import { Pressable as RNPressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { haptic as buzz, type Haptic } from '../design/haptics';
import { useMotion } from '../design/useMotion';
import { CROSSFADE_MS } from '../design/motion';
import { TOUCH_MIN } from '../design/space';

type Props = Omit<PressableProps, 'style'> & { accessibilityLabel: string; haptic?: Haptic; style?: StyleProp<ViewStyle> };

/** Every touchable shows it was touched: a slight press-in on the snappy spring (a fade with Reduce Motion). */
export function Pressable({ haptic, onPress, onPressIn, onPressOut, style, children, hitSlop, ...rest }: Props) {
  const { reduceMotion, spring } = useMotion();
  const pressed = useSharedValue(0);
  const anim = useAnimatedStyle(() => ({
    opacity: 1 - 0.15 * pressed.value,
    transform: [{ scale: reduceMotion ? 1 : 1 - 0.03 * pressed.value }],
  }));
  const to = (v: number) => (reduceMotion ? withTiming(v, { duration: CROSSFADE_MS }) : withSpring(v, spring('snappy')));
  return (
    <RNPressable
      accessibilityRole="button"
      hitSlop={hitSlop ?? 6}
      onPressIn={(e) => {
        pressed.value = to(1);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        pressed.value = to(0);
        onPressOut?.(e);
      }}
      onPress={(e) => {
        if (haptic) buzz(haptic);
        onPress?.(e);
      }}
      {...rest}
    >
      <Animated.View style={[{ minHeight: TOUCH_MIN, justifyContent: 'center' }, style, anim]}>{children as React.ReactNode}</Animated.View>
    </RNPressable>
  );
}
