import { forwardRef, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewProps } from 'react-native';
import Animated, { FadeIn, FadeOut, interpolate, runOnJS, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withTiming, Extrapolation } from 'react-native-reanimated';
import { tintGround } from '../design/tint';
import { CROSSFADE_MS } from '../design/motion';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ORB_DEFAULT, ORB_MARGIN } from '../logic/orb/geometry';
import { PAGE_MARGIN, SPACE } from '../design/space';
import { TYPE } from '../design/type';
import { useTheme } from './ThemeProvider';
import { firstScreenDrawn } from '../logic/app/ready';
import { retap } from '../logic/app/retap';
import { Text } from './Text';
import { Pressable } from './Pressable';
import { SymbolView } from 'expo-symbols';

/** Room at the bottom for the orb at its home spot (bottom centre), so the last item can scroll clear of it. */
export const ORB_ROOM = ORB_DEFAULT + ORB_MARGIN * 4;
/** The compact title fades in over this stretch of scrolling (the large title's own height). */
const FADE_FROM = 30;
const FADE_TO = 60;

type Props = {
  title?: string;
  /** Beside the title (e.g. Select). */
  right?: ReactNode;
  /** The large title centered on the page (Home's "Ideas"), `right` staying at the right edge. */
  centerTitle?: boolean;
  /** Sheets don't need room for the orb — it's hidden behind them. */
  noLane?: boolean;
  /** This page's path: re-tapping it in the orb's fan scrolls back to the top. */
  retapKey?: string;
  /** A Space's color: washed softly into the ground (crossfades when it changes). */
  tint?: string | null;
  /** Once the large title has scrolled away, a pill in the compact bar (Airbnb's search collapses to a pill). */
  compactAction?: { label: string; symbol: string; onPress: () => void };
  children: ReactNode;
} & Omit<ScrollViewProps, 'children'>;

/**
 * A page: ground color, room for the orb, an optional large title, one scroll. As the large title scrolls
 * away, a compact one fades in at the top (Apple's large-title behaviour) — pages, not sheets.
 */
export const Screen = forwardRef<ScrollView, Props>(function Screen({ title, right, centerTitle = false, noLane, retapKey, tint, compactAction, children, onScroll, ...scroll }, ref) {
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
  // Whether the compact bar is showing (so its pill can be touched only then).
  const [compactOn, setCompactOn] = useState(false);
  const on = useSharedValue(false);
  const forward = onScroll as ((e: NativeSyntheticEvent<NativeScrollEvent>) => void) | undefined;
  const handler = useAnimatedScrollHandler({
    onScroll: (e) => {
      y.value = e.contentOffset.y + e.contentInset.top + safeTop;
      const now = y.value > FADE_TO;
      if (now !== on.value) {
        on.value = now;
        runOnJS(setCompactOn)(now);
      }
      if (forward) runOnJS(forward)({ nativeEvent: e } as unknown as NativeSyntheticEvent<NativeScrollEvent>);
    },
  });
  const compact = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [FADE_FROM, FADE_TO], [0, 1], Extrapolation.CLAMP) }));
  const showCompact = !!title && !noLane;
  // Centered: the title is padded by the width of what's at the right on both sides, so it sits truly centered.
  const [rightW, setRightW] = useState(0);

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
        {title && centerTitle ? (
          <View style={{ minHeight: TYPE.largeTitle.lineHeight, justifyContent: 'center', marginBottom: SPACE.l }}>
            <Text
              variant="largeTitle"
              accessibilityRole="header"
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
              style={{ textAlign: 'center', paddingHorizontal: rightW + SPACE.s }}
            >
              {title}
            </Text>
            <View
              onLayout={(e) => setRightW(Math.ceil(e.nativeEvent.layout.width))}
              style={{ position: 'absolute', right: 0, top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center' }}
            >
              {right}
            </View>
          </View>
        ) : title ? (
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
      {showCompact && compactAction && compactOn ? (
        <Animated.View entering={FadeIn.duration(CROSSFADE_MS)} exiting={FadeOut.duration(CROSSFADE_MS)} style={{ position: 'absolute', top: safeTop, right: PAGE_MARGIN, height: 44, justifyContent: 'center' }}>
          <Pressable
            accessibilityLabel={compactAction.label}
            haptic="light"
            onPress={compactAction.onPress}
            style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.xs, minHeight: 32, paddingHorizontal: SPACE.m, borderRadius: 16, backgroundColor: p.surface, borderWidth: 0.5, borderColor: p.line }}
          >
            <SymbolView name={compactAction.symbol as never} size={14} tintColor={p.inkSoft} />
            <Text variant="subhead" color="inkSoft">{compactAction.label}</Text>
          </Pressable>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
});
