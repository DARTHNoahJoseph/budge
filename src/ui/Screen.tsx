import { forwardRef, useCallback, useEffect, useRef, type ReactNode } from 'react';
import { ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewProps } from 'react-native';
import Animated, { interpolate, runOnJS, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withTiming, Extrapolation } from 'react-native-reanimated';
import { tintGround } from '../design/tint';
import { CROSSFADE_MS } from '../design/motion';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ORB_DEFAULT, ORB_MARGIN } from '../logic/orb/geometry';
import { PAGE_MARGIN, SPACE } from '../design/space';
import { useTheme } from './ThemeProvider';
import { firstScreenDrawn } from '../logic/app/ready';
import { retap } from '../logic/app/retap';
import { Text } from './Text';

/** Room at the bottom for the orb at its home spot (bottom centre), so the last item can scroll clear of it. */
export const ORB_ROOM = ORB_DEFAULT + ORB_MARGIN * 4;
/** The compact title fades in over this stretch of scrolling (the large title's own height). */
const FADE_FROM = 30;
const FADE_TO = 60;

type Props = {
  title?: string;
  /** Beside the title (e.g. Select). */
  right?: ReactNode;
  /** Sheets don't need room for the orb — it's hidden behind them. */
  noLane?: boolean;
  /** This page's path: re-tapping it in the orb's fan scrolls back to the top. */
  retapKey?: string;
  /** A Space's color: washed softly into the ground (crossfades when it changes). */
  tint?: string | null;
  children: ReactNode;
} & Omit<ScrollViewProps, 'children'>;

/**
 * A page: ground color, room for the orb, an optional large title, one scroll. As the large title scrolls
 * away, a compact one fades in at the top (Apple's large-title behaviour) — pages, not sheets.
 */
export const Screen = forwardRef<ScrollView, Props>(function Screen({ title, right, noLane, retapKey, tint, children, onScroll, ...scroll }, ref) {
  const { p, name } = useTheme();
  const ground = tint ? tintGround(p.ground, tint, name) : p.ground;
  const bg = useSharedValue(ground);
  useEffect(() => {
    bg.value = withTiming(ground, { duration: CROSSFADE_MS });
  }, [ground, bg]);
  const bgStyle = useAnimatedStyle(() => ({ backgroundColor: bg.value }));
  const safeTop = useSafeAreaInsets().top;
  const inner = useRef<ScrollView | null>(null);
  const setRef = useCallback(
    (r: ScrollView | null) => {
      inner.current = r;
      if (typeof ref === 'function') ref(r);
      else if (ref) ref.current = r;
    },
    [ref],
  );
  // At rest at the top, the offset is minus the safe area (automatic insets).
  useEffect(() => (retapKey ? retap.on(retapKey, () => inner.current?.scrollTo({ y: -safeTop, animated: true })) : undefined), [retapKey, safeTop]);
  const y = useSharedValue(0);
  const forward = onScroll as ((e: NativeSyntheticEvent<NativeScrollEvent>) => void) | undefined;
  const handler = useAnimatedScrollHandler({
    onScroll: (e) => {
      y.value = e.contentOffset.y + e.contentInset.top + safeTop;
      if (forward) runOnJS(forward)({ nativeEvent: e } as unknown as NativeSyntheticEvent<NativeScrollEvent>);
    },
  });
  const compact = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [FADE_FROM, FADE_TO], [0, 1], Extrapolation.CLAMP) }));
  const showCompact = !!title && !noLane;

  return (
    <Animated.View style={[{ flex: 1 }, bgStyle]}>
      <Animated.ScrollView
        ref={setRef as never}
        style={{ flex: 1, backgroundColor: 'transparent' }}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingHorizontal: PAGE_MARGIN, paddingTop: SPACE.xl, paddingBottom: noLane ? SPACE.xxxl * 2 : ORB_ROOM + SPACE.xxxl }}
        keyboardDismissMode="interactive"
        onLayout={firstScreenDrawn}
        scrollEventThrottle={16}
        onScroll={handler}
        {...scroll}
      >
        {title ? (
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: SPACE.l, gap: SPACE.m }}>
            <Text variant="largeTitle" accessibilityRole="header" style={{ flexShrink: 1 }}>
              {title}
            </Text>
            {right}
          </View>
        ) : null}
        {children}
      </Animated.ScrollView>
      {showCompact ? (
        <Animated.View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          style={[
            {
              position: 'absolute', left: 0, right: 0, top: 0, paddingTop: safeTop, height: safeTop + 44,
              alignItems: 'center', justifyContent: 'center',
              borderBottomWidth: 0.5, borderColor: p.line,
            },
            bgStyle,
            compact,
          ]}
        >
          <Text variant="headline" numberOfLines={1}>{title}</Text>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
});
