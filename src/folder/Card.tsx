/**
 * The folder card: the screen it came from dims (scrim) and the card rises from the bottom to 70% of the screen
 * (SPRINGS.calm; Reduce Motion: a crossfade). "SWIPE DOWN TO CLOSE" floats just above its top edge.
 *
 * Closing: swipe the card down — from its top (grab bar and title row), or from the page while the page is scrolled to
 * the top — past ≈ 90 pt or with a downward fling; else it springs back. Or tap the scrim. VoiceOver: the scrim is a
 * "Close folder" button, the grab bar is one too, and the escape gesture closes it. Scrolling the page (or dragging
 * anything inside it, which claims its own gesture) never closes it.
 *
 * The card is drawn here, not by the navigator: the route is a transparent modal with no animation of its own.
 *
 * Its layer: anything inside can show one thing over the whole screen — the card, its tabs, the scrim — with
 * `showLayer` (a note's options fan, src/folder/NoteFan.tsx), placed with `layerFrame`. Closing the card clears it.
 */
import { createContext, forwardRef, useCallback, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Pressable as RNPressable, StyleSheet, View, useWindowDimensions, type ScrollViewProps } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing, Extrapolation, interpolate, runOnJS, useAnimatedReaction, useAnimatedScrollHandler, useAnimatedStyle, useReducedMotion, useSharedValue,
  withSpring, withTiming, type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CROSSFADE_MS, SPRINGS } from '../design/motion';
import { FONTS } from '../design/type';
import { SPACE } from '../design/space';
import { Text, useTheme } from '../ui';
import { CARD_SHAPE } from '../logic/folder/shape';
import { FolderOutline } from './FolderOutline';
import { S } from '../strings';

/** The card's share of the screen's height. */
export const CARD_HEIGHT = 0.7;
/** Past this far down, letting go closes the card. */
const CLOSE_AT = 90;
/** A downward fling this fast (pt/s) closes it from anywhere. */
const FLING = 800;
/** The card runs this far below the screen, so the calm spring's small overshoot never shows a gap at the bottom. */
const BELOW = 80;
/** The card sits this far in from the screen's sides, so its folder outline and glow show all round. */
const INSET = 8;
/** The scrim (the mockup's): ink at 28% on light, black at 50% on dark. */
const SCRIM = { light: 'rgba(12,32,28,0.28)', dark: 'rgba(0,0,0,0.5)' } as const;

export type CardHandle = { close: () => void };

/** The layer's place in the window, and the card's box in the layer's coordinates (above the home indicator). */
export type LayerFrame = { origin: { x: number; y: number }; card: { x: number; y: number; width: number; height: number } };

type CardCtx = {
  close: () => void;
  scrollY: SharedValue<number>;
  pagePan: ReturnType<typeof Gesture.Pan> | null;
  /** Shows this over the whole screen (null takes it away). */
  showLayer: (node: ReactNode) => void;
  layerFrame: () => LayerFrame;
  /** Scrolls the card's page (to show a note just added, for one). */
  scrollPageTo: (y: number) => void;
  /** Where the page's scroll view registers itself. */
  page: { current: { scrollTo: (o: { y: number; animated?: boolean }) => void } | null };
};
const Ctx = createContext<CardCtx | null>(null);

/** The card's close (animates out, then the route goes back), for anything inside it. */
export function useCard(): CardCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useCard outside <Card>');
  return c;
}

type Props = {
  /** Called once the card has gone (the route goes back here). */
  onClosed: () => void;
  /** The title row: under the grab bar; swiping down on it closes the card. */
  top: ReactNode;
  /** The rail and the page. */
  children: ReactNode;
  /** Shown in Home's hold preview: just the card, filling the preview, no scrim, no motion. */
  preview?: boolean;
  /** The folder's outline color (its urgency); null: bright white, as a new idea is. */
  outline?: string | null;
};

export const Card = forwardRef<CardHandle, Props>(function Card({ onClosed, top, children, preview = false, outline = null }, ref) {
  const { p, name } = useTheme();
  const { height, width } = useWindowDimensions();
  const cardH = Math.round(height * CARD_HEIGHT);
  const OFF = cardH + BELOW + 40; // fully below the screen, shadow and lettering included
  // Reanimated's reading of Reduce Motion is there on the first frame (the arrival can't wait for an async answer).
  const reduce = useReducedMotion();

  /** How far the card sits below its resting place. */
  const y = useSharedValue(preview ? 0 : reduce ? 0 : OFF);
  /** Reduce Motion: the card and scrim crossfade instead of moving. */
  const fade = useSharedValue(preview || !reduce ? 1 : 0);
  const closing = useSharedValue(false);
  const scrollY = useSharedValue(0);
  const atTop = useSharedValue(false);
  /** The page drag's translation when it activated. */
  const startDy = useSharedValue(0);

  useEffect(() => {
    if (preview) return;
    if (reduce) fade.value = withTiming(1, { duration: CROSSFADE_MS });
    else y.value = withSpring(0, { ...SPRINGS.calm });
    // Arrives once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const gone = useRef(false);
  const finish = useCallback(() => {
    if (gone.current) return;
    gone.current = true;
    onClosed();
  }, [onClosed]);
  // Gone as soon as it's off screen (or faded out): no waiting for the spring to settle to the last decimal.
  useAnimatedReaction(
    () => closing.value && (y.value >= OFF - 2 || fade.value <= 0.02),
    (now, was) => {
      if (now && !was) runOnJS(finish)();
    },
  );

  const dismiss = (vy: number) => {
    'worklet';
    if (closing.value) return;
    closing.value = true;
    if (reduce) fade.value = withTiming(0, { duration: CROSSFADE_MS });
    else y.value = withSpring(OFF, { ...SPRINGS.snappy, velocity: Math.max(vy, 0) });
  };
  const settle = (vy: number) => {
    'worklet';
    y.value = withSpring(0, { ...SPRINGS.snappy, velocity: vy });
  };
  const release = (dy: number, vy: number) => {
    'worklet';
    // Past the line (unless flung back up), or flung down from anywhere.
    if ((dy > CLOSE_AT && vy > -FLING) || vy > FLING) dismiss(vy);
    else settle(vy);
  };
  const [layer, setLayer] = useState<ReactNode>(null);
  const close = useCallback(() => {
    setLayer(null);
    dismiss(0);
  }, [reduce, OFF]); // eslint-disable-line react-hooks/exhaustive-deps
  useImperativeHandle(ref, () => ({ close }), [close]);

  // The top: the card follows the finger down (never up past its place).
  const topPan = Gesture.Pan()
    .enabled(!preview)
    .activeOffsetY(8)
    .failOffsetY(-8)
    .onUpdate((e) => {
      'worklet';
      if (!closing.value) y.value = Math.max(0, e.translationY);
    })
    .onEnd((e) => {
      'worklet';
      if (!closing.value) release(e.translationY, e.velocityY);
    });

  // The page: only a downward drag that starts with the page at its top moves the card; any other drag is the scroll's.
  const pagePan = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!preview)
        .activeOffsetY(10)
        .failOffsetY(-6)
        .failOffsetX([-24, 24])
        // At touch down, not on activation: by the time the finger has gone 10 pt, a scroll back up may already
        // have reached the top, and that drag must stay a scroll.
        .onBegin(() => {
          'worklet';
          atTop.value = scrollY.value <= 0.5;
        })
        // Follow from where it activated, so the card doesn't jump by the first 10 pt.
        .onStart((e) => {
          'worklet';
          startDy.value = e.translationY;
        })
        .onUpdate((e) => {
          'worklet';
          if (atTop.value && !closing.value) y.value = Math.max(0, e.translationY - startDy.value);
        })
        .onEnd((e) => {
          'worklet';
          if (atTop.value && !closing.value) release(e.translationY - startDy.value, e.velocityY);
        })
        .onFinalize(() => {
          'worklet';
          atTop.value = false;
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [preview, reduce, OFF],
  );

  // Where the layer (the screen-filling root) sits in the window, and its size: measured as it's laid out.
  const root = useRef<View>(null);
  const frame = useRef({ x: 0, y: 0, width: 0, height: 0 });
  const insets = useSafeAreaInsets();
  const measure = useCallback(() => {
    root.current?.measureInWindow((x, y, width, height) => (frame.current = { x, y, width, height }));
  }, []);
  const layerFrame = useCallback((): LayerFrame => {
    const f = frame.current;
    const h = f.height || height;
    // The card's box stops above the home indicator, so nothing placed in it sits there.
    return { origin: { x: f.x, y: f.y }, card: { x: INSET, y: h - cardH + CARD_SHAPE.tab, width: (f.width || width) - INSET * 2, height: cardH - CARD_SHAPE.tab - insets.bottom } };
  }, [cardH, height, width, insets.bottom]);

  const page = useRef<CardCtx['page']['current']>(null);
  const scrollPageTo = useCallback((y: number) => page.current?.scrollTo({ y, animated: true }), []);
  const ctx = useMemo<CardCtx>(
    () => ({ close, scrollY, pagePan: preview ? null : pagePan, showLayer: preview ? () => {} : setLayer, layerFrame, scrollPageTo, page }),
    [close, scrollY, pagePan, preview, layerFrame, scrollPageTo],
  );

  // The keyboard: the card rises with it, as far as it can while its top stays clear of the status bar (what's still
  // under the keyboard scrolls into view — the page adjusts its own insets). Followed with React Native's own
  // keyboard events, on the keyboard's own timing (not Reanimated's deprecated useAnimatedKeyboard — 0.12.11 used it
  // and the app stopped opening).
  const keyboard = { height: useSharedValue(0) };
  useEffect(() => {
    const kb = keyboard.height;
    const show = Keyboard.addListener('keyboardWillShow', (e) => {
      kb.value = withTiming(e.endCoordinates.height, { duration: e.duration || 250, easing: Easing.bezier(0.17, 0.59, 0.4, 0.77) });
    });
    const hide = Keyboard.addListener('keyboardWillHide', (e) => {
      kb.value = withTiming(0, { duration: e.duration || 250, easing: Easing.bezier(0.17, 0.59, 0.4, 0.77) });
    });
    return () => (show.remove(), hide.remove());
    // The shared value is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const maxLift = Math.max(0, height - cardH - insets.top - SPACE.l - CARD_SHAPE.tab);
  const cardStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.value - Math.min(keyboard.height.value, maxLift) }], opacity: fade.value }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [0, cardH], [1, 0], Extrapolation.CLAMP) * fade.value }));
  // The lettering arrives with the card: it shows once the card is nearly in place, and leaves as it's pulled down.
  const letteringStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: y.value - Math.min(keyboard.height.value, maxLift) }],
    // Out of the way while the keyboard has lifted the card toward the top.
    opacity: 0.42 * interpolate(y.value, [0, 60], [1, 0], Extrapolation.CLAMP) * interpolate(keyboard.height.value, [0, 80], [1, 0], Extrapolation.CLAMP) * fade.value,
  }));

  const grab = (
    <View
      accessible
      accessibilityRole="button"
      accessibilityLabel={S.closeFolder}
      onAccessibilityTap={close}
      style={{ alignSelf: 'center', paddingTop: SPACE.s, paddingBottom: 2, paddingHorizontal: SPACE.l }}
    >
      <View style={{ width: 36, height: 5, borderRadius: 3, backgroundColor: p.inkFaint, opacity: 0.45 }} />
    </View>
  );

  if (preview) {
    return (
      <Ctx.Provider value={ctx}>
        <View style={{ flex: 1, backgroundColor: p.surface }}>
          {top}
          <View style={{ flex: 1 }}>{children}</View>
        </View>
      </Ctx.Provider>
    );
  }

  return (
    <Ctx.Provider value={ctx}>
      <View ref={root} onLayout={measure} style={StyleSheet.absoluteFill} onAccessibilityEscape={close} accessibilityViewIsModal>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: name === 'light' ? SCRIM.light : SCRIM.dark }, scrimStyle]}>
          <RNPressable accessibilityRole="button" accessibilityLabel={S.closeFolder} onPress={close} style={{ flex: 1 }} />
        </Animated.View>
        <Animated.View
          style={[
            {
              position: 'absolute', left: INSET, right: INSET, bottom: -BELOW, height: cardH + BELOW, paddingBottom: BELOW, paddingTop: CARD_SHAPE.tab,
              shadowColor: '#000', shadowOffset: { width: 0, height: -8 }, shadowOpacity: 0.18, shadowRadius: 15,
            },
            cardStyle,
          ]}
        >
          {/* The card is a folder: its outline (the urgency's color, or a new idea's glowing white) and lit lip. */}
          <FolderOutline
            id="card"
            width={width - INSET * 2}
            height={cardH + BELOW}
            shape={CARD_SHAPE}
            fill={p.surface}
            color={outline ?? '#FFFFFF'}
            stroke={outline ?? (name === 'light' ? p.inkFaint : '#FFFFFF')}
            lit={outline ?? (name === 'light' ? p.accentBright : '#FFFFFF')}
            glow
          />
          <GestureDetector gesture={topPan}>
            <View style={{ zIndex: 10 }}>
              {grab}
              {top}
            </View>
          </GestureDetector>
          {/* Room for the home indicator is the page's own (CardPage pads its content). */}
          <View style={{ flex: 1 }}>{children}</View>
        </Animated.View>
        {/* "SWIPE DOWN TO CLOSE", just above the card's top edge. Placed in points from the screen's bottom (the card's top
            is cardH up), not as a percentage inside the card, which didn't land there on the phone; it moves with the card. */}
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[{ position: 'absolute', left: 0, right: 0, bottom: cardH + 10, alignItems: 'center' }, letteringStyle]}
        >
          <Text
            maxFontSizeMultiplier={1.2}
            numberOfLines={1}
            style={{ fontFamily: FONTS.uiMedium, fontSize: 13, lineHeight: 15, letterSpacing: 2, color: p.ink }}
          >
            {S.card.swipeToClose.toUpperCase()}
          </Text>
        </Animated.View>
        {layer}
      </View>
    </Ctx.Provider>
  );
});

/**
 * The card's page: one scroll. Wired to the card so a downward drag that starts at the top of the page closes the
 * card; the page doesn't bounce (the card moves instead).
 */
export function CardPage({ children, contentContainerStyle, ...rest }: Omit<ScrollViewProps, 'onScroll'> & { children: ReactNode }) {
  const { scrollY, pagePan, page } = useCard();
  const insets = useSafeAreaInsets();
  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollY.value = e.contentOffset.y;
    },
  });
  const native = useMemo(() => Gesture.Native(), []);
  // A new page starts at its top (a part switch remounts it).
  useEffect(() => {
    scrollY.value = 0;
  }, [scrollY]);
  const scroll = (
    <Animated.ScrollView
      ref={page as never}
      bounces={false}
      scrollEventThrottle={16}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      automaticallyAdjustKeyboardInsets
      onScroll={onScroll}
      contentContainerStyle={[{ paddingBottom: insets.bottom + SPACE.xxl }, contentContainerStyle]}
      {...rest}
    >
      {children}
    </Animated.ScrollView>
  );
  if (!pagePan) return scroll;
  return <GestureDetector gesture={Gesture.Simultaneous(pagePan, native)}>{scroll}</GestureDetector>;
}
