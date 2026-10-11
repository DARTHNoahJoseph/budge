/**
 * The check-in fan (Budge's, rebuilt natively). A point's choices fan out from the finger at 2, 3 and 4
 * o'clock (10, 9, 8 near the right edge). Tap: they stay out — tap one. Hold and slide: the one you point at
 * grows, with a tick; let go on it to choose, back in the middle to cancel. Geometry: src/logic/today/fan.ts.
 */
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable as RNPressable, View, useWindowDimensions } from 'react-native';
import Animated, { FadeOut, ZoomIn } from 'react-native-reanimated';
import { placeFan, pickChoice, type FanOption } from '../logic/today/fan';
import { haptic } from '../design/haptics';
import { RADIUS, SPACE } from '../design/space';
import { Text, useTheme } from '../ui';
import { S } from '../strings';

type Open = { x: number; y: number; options: FanOption[]; onPick: (id: string) => void; held: boolean };
type Fan = {
  open: (o: Omit<Open, 'held'>, held: boolean) => void;
  move: (x: number, y: number) => void;
  release: () => void;
  close: () => void;
};

const FanContext = createContext<Fan | null>(null);
export const useFan = () => useContext(FanContext)!;

/** Room for the label, and for its gesture hint beside it (smaller type). */
const sizeOf = (o: { label: string; hint?: string }) => ({ w: Math.max(88, o.label.length * 9 + 32 + (o.hint ? o.hint.length * 7 + SPACE.s : 0)), h: 40 });

export function FanLayer({ children }: { children: ReactNode }) {
  const { p } = useTheme();
  const screen = useWindowDimensions();
  const [state, setState] = useState<Open | null>(null);
  const [hot, setHot] = useState(-1);
  const hotRef = useRef(-1);
  const stateRef = useRef<Open | null>(null);

  const placement = useMemo(
    () => (state ? placeFan(state.x, state.y, state.options.map((o) => sizeOf(o)), { w: screen.width, h: screen.height }) : null),
    [state, screen.width, screen.height],
  );
  const placeRef = useRef(placement);
  placeRef.current = placement;

  const close = useCallback(() => {
    stateRef.current = null;
    hotRef.current = -1;
    setState(null);
    setHot(-1);
  }, []);

  const fan: Fan = useMemo(
    () => ({
      open: (o, held) => {
        if (!o.options.length) return;
        const next = { ...o, held };
        stateRef.current = next;
        setState(next);
        haptic('light');
      },
      move: (x, y) => {
        const s = stateRef.current;
        const pl = placeRef.current;
        if (!s || !pl || !s.held) return;
        const i = pickChoice({ x: s.x, y: s.y }, { x, y }, pl.items);
        if (i !== hotRef.current) {
          hotRef.current = i;
          setHot(i);
          if (i >= 0) haptic('select');
        }
      },
      release: () => {
        const s = stateRef.current;
        if (!s || !s.held) return;
        const i = hotRef.current;
        if (i >= 0) s.onPick(s.options[i].id);
        close();
      },
      close,
    }),
    [close],
  );

  return (
    <FanContext.Provider value={fan}>
      <View style={{ flex: 1 }}>
        {children}
        {state && placement ? (
          <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }} pointerEvents={state.held ? 'none' : 'auto'}>
            <RNPressable accessibilityLabel={S.a11y.close} style={{ flex: 1 }} onPress={close} />
            {state.options.map((o, i) => {
              const sz = sizeOf(o);
              const it = placement.items[i];
              const on = hot === i;
              return (
                <Animated.View
                  key={o.id}
                  entering={ZoomIn.springify().damping(36).stiffness(320).delay(i * 30)}
                  exiting={FadeOut.duration(120)}
                  style={{
                    position: 'absolute', left: it.x - sz.w / 2, top: it.y - sz.h / 2, width: sz.w, height: sz.h,
                    transform: [{ scale: on ? 1.12 : 1 }],
                  }}
                >
                  <RNPressable
                    accessibilityRole="button"
                    accessibilityLabel={o.label}
                    onPress={() => {
                      state.onPick(o.id);
                      close();
                    }}
                    style={{
                      flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: RADIUS.l,
                      backgroundColor: o.go ? p.accent : p.surface, borderWidth: o.go ? 0 : 0.5, borderColor: p.line,
                      shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 10, shadowOffset: { width: 0, height: 4 },
                      paddingHorizontal: SPACE.m,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: SPACE.s }}>
                      <Text variant="headline" color={o.go ? 'onAccent' : 'ink'} maxFontSizeMultiplier={1.3}>{o.label}</Text>
                      {o.hint ? (
                        <Text variant="caption" color={o.go ? 'onAccent' : 'inkSoft'} maxFontSizeMultiplier={1.3} importantForAccessibility="no">
                          {o.hint}
                        </Text>
                      ) : null}
                    </View>
                  </RNPressable>
                </Animated.View>
              );
            })}
          </View>
        ) : null}
      </View>
    </FanContext.Provider>
  );
}
