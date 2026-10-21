/**
 * The folder card's tab rail, down the left edge: Urgency, Spaces, Schedule, Notes — icons only, rounded on the left,
 * square where they join the page. The open tab lights up over 1.15 s: its icon brightens to its color (the urgency's
 * on the Urgency tab, else accentBright) with a soft glow and grows 6%, its background becomes the page's, and it casts
 * a soft shadow; the others dim a little, shadowed along their right edge as if the open page lies over them.
 */
import { useEffect } from 'react';
import { View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { CROSSFADE_MS } from '../design/motion';
import { useReduceMotion } from '../design/useMotion';
import { mixHex } from '../design/tint';
import { SPACE } from '../design/space';
import { Pressable, useTheme } from '../ui';
import type { OverviewValues } from '../logic/folder/overview';
import { S } from '../strings';

export type FolderTab = 'urgency' | 'spaces' | 'schedule' | 'notes';

export const TABS: readonly { id: FolderTab; symbol: string }[] = [
  { id: 'urgency', symbol: 'flame' },
  { id: 'spaces', symbol: 'square.grid.2x2' },
  { id: 'schedule', symbol: 'clock' },
  { id: 'notes', symbol: 'note.text' },
];

/** The light-up's length (the founder's 1.15 s). */
export const LIGHT_MS = 1150;
export const RAIL_WIDTH = 62;
const R = 12;
const ICON = 24;

function Tab({ id, symbol, open, anyOpen, color, dot, label, onPress }: {
  id: FolderTab; symbol: string; open: boolean; anyOpen: boolean; color: string; dot: string | null; label: string; onPress: () => void;
}) {
  const { p, name } = useTheme();
  const reduce = useReduceMotion();
  const lit = useSharedValue(open ? 1 : 0);
  const shade = useSharedValue(anyOpen && !open ? 1 : 0);
  useEffect(() => {
    const duration = reduce ? CROSSFADE_MS : LIGHT_MS;
    lit.value = withTiming(open ? 1 : 0, { duration });
    shade.value = withTiming(anyOpen && !open ? 1 : 0, { duration });
  }, [open, anyOpen, reduce, lit, shade]);

  const sunken = p.surfaceSunken;
  const dim = mixHex(p.surfaceSunken, p.ink, 0.12);
  const surface = p.surface;
  const shadowMax = name === 'light' ? 0.16 : 0.45;
  const tabStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(lit.value, [0, 1], [interpolateColor(shade.value, [0, 1], [sunken, dim]), surface]),
    shadowOpacity: shadowMax * lit.value,
  }));
  const stripe = useAnimatedStyle(() => ({ opacity: lit.value }));
  const edge = useAnimatedStyle(() => ({ opacity: shade.value * (1 - lit.value) }));
  const glow = useAnimatedStyle(() => ({
    shadowOpacity: 0.55 * lit.value,
    transform: [{ scale: reduce ? 1 : 1 + 0.06 * lit.value }],
  }));
  const bright = useAnimatedStyle(() => ({ opacity: lit.value }));

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: open }}
      haptic="select"
      onPress={onPress}
      hitSlop={0}
      style={{ minHeight: 54, alignItems: 'center', justifyContent: 'center', zIndex: open ? 1 : 0 }}
    >
      {/* The tab's shape: its background and, when open, its shadow. */}
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderTopLeftRadius: R, borderBottomLeftRadius: R,
            shadowColor: '#000', shadowOffset: { width: -2, height: 2 }, shadowRadius: 5,
          },
          tabStyle,
        ]}
      />
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, overflow: 'hidden', borderTopLeftRadius: R, borderBottomLeftRadius: R }}>
        <Animated.View style={[{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, backgroundColor: color }, stripe]} />
        <Animated.View style={[{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 12 }, edge]}>
          <Svg width={12} height="100%">
            <Defs>
              <LinearGradient id={`edge-${id}`} x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor="#000000" stopOpacity="0" />
                <Stop offset="1" stopColor="#000000" stopOpacity={name === 'light' ? 0.14 : 0.4} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="12" height="100%" fill={`url(#edge-${id})`} />
          </Svg>
        </Animated.View>
      </View>
      <Animated.View style={[{ width: ICON, height: ICON, shadowColor: color, shadowOffset: { width: 0, height: 0 }, shadowRadius: 6 }, glow]}>
        <SymbolView name={symbol as never} size={ICON} tintColor={p.inkFaint} />
        <Animated.View style={[{ position: 'absolute', left: 0, top: 0 }, bright]}>
          <SymbolView name={symbol as never} size={ICON} tintColor={color} />
        </Animated.View>
      </Animated.View>
      {dot ? <View pointerEvents="none" style={{ position: 'absolute', top: 7, right: 7, width: 7, height: 7, borderRadius: 3.5, backgroundColor: dot }} /> : null}
    </Pressable>
  );
}

export function TabRail({ open, onSelect, urgencyColor, values }: {
  open: FolderTab | null;
  /** Tapping the open tab again closes it (back to the overview): the caller decides. */
  onSelect: (tab: FolderTab) => void;
  urgencyColor: string | null;
  values: OverviewValues;
}) {
  const { p } = useTheme();
  return (
    <View accessibilityRole="tablist" accessibilityLabel={S.card.railLabel} style={{ width: RAIL_WIDTH, paddingTop: SPACE.s, paddingBottom: SPACE.m, paddingLeft: SPACE.s, gap: 6 }}>
      {TABS.map((t) => (
        <Tab
          key={t.id}
          id={t.id}
          symbol={t.symbol}
          open={open === t.id}
          anyOpen={open !== null}
          color={t.id === 'urgency' && urgencyColor ? urgencyColor : p.accentBright}
          dot={t.id === 'urgency' ? urgencyColor : null}
          label={S.card.tabLabel(S.card.tabs[t.id], values[t.id])}
          onPress={() => onSelect(t.id)}
        />
      ))}
    </View>
  );
}
