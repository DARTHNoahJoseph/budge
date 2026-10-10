/**
 * The orb's bar: tap the orb and the bottom bar slides out around its home spot — Home, Today, the orb,
 * Calendar, Settings — in Liquid Glass. Choose a page, or tap anywhere else, and it tucks away.
 */
import { Pressable as RNPressable, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { SymbolView } from 'expo-symbols';
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { MENU, currentMenu } from '../logic/orb/menu';
import { barFrame } from '../logic/orb/dock';
import type { Screen } from '../logic/orb/geometry';
import { haptic } from '../design/haptics';
import { RADIUS, SPACE } from '../design/space';
import { SPRINGS } from '../design/motion';
import { useReduceMotion } from '../design/useMotion';
import { Pressable, Text, useTheme } from '../ui';

const FILLED: Record<string, string> = { house: 'house.fill', 'sun.max': 'sun.max.fill', calendar: 'calendar', gearshape: 'gearshape.fill' };

export function OrbBar({ size, screen, onClose }: { size: number; screen: Screen; onClose: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const { p, name } = useTheme();
  const reduce = useReduceMotion();
  const current = currentMenu(pathname);
  const f = barFrame(size, screen);
  const glass = isLiquidGlassAvailable();
  const Panel = glass ? GlassView : View;
  const entering = reduce ? FadeIn : SlideInDown.springify().damping(SPRINGS.snappy.damping).stiffness(SPRINGS.snappy.stiffness);
  const exiting = reduce ? FadeOut : SlideOutDown.duration(180);
  const left = MENU.slice(0, 2);
  const right = MENU.slice(2);

  const item = (m: (typeof MENU)[number]) => {
    const on = m.id === current;
    return (
      <Pressable
        key={m.id}
        accessibilityLabel={m.label}
        accessibilityState={{ selected: on }}
        onPress={() => {
          haptic('select');
          onClose();
          if (!on) router.navigate(m.path);
        }}
        style={{ flex: 1, alignItems: 'center', gap: 2 }}
      >
        <SymbolView name={(on ? FILLED[m.symbol] ?? m.symbol : m.symbol) as never} size={22} tintColor={on ? p.accentBright : p.inkSoft} />
        <Text variant="caption" color={on ? 'ink' : 'inkSoft'} maxFontSizeMultiplier={1.4}>{m.label}</Text>
      </Pressable>
    );
  };

  return (
    <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
      <RNPressable accessibilityLabel="Close menu" style={{ flex: 1 }} onPress={onClose} />
      <Animated.View entering={entering} exiting={exiting} style={{ position: 'absolute', left: f.left, top: f.top, width: f.width, height: f.height }}>
        <Panel
          {...(glass ? { glassEffectStyle: 'regular', colorScheme: name === 'light' ? 'light' : 'dark' } : {})}
          style={{
            flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACE.s,
            borderRadius: RADIUS.l * 2, overflow: 'hidden',
            backgroundColor: glass ? undefined : p.surface, borderWidth: glass ? 0 : 0.5, borderColor: p.line,
          }}
        >
          {left.map(item)}
          {/* The orb's own place in the bar. */}
          <View style={{ width: size }} />
          {right.map(item)}
        </Panel>
      </Animated.View>
    </View>
  );
}
