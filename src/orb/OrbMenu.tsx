/** The orb's menu: a small glass panel beside the orb, on whichever side has room. Tap outside to close. */
import { Pressable as RNPressable, View, useWindowDimensions } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { SymbolView } from 'expo-symbols';
import Animated, { FadeIn, FadeOut, ZoomIn } from 'react-native-reanimated';
import { MENU, currentMenu } from '../logic/orb/menu';
import type { Point, Screen } from '../logic/orb/geometry';
import { haptic } from '../design/haptics';
import { RADIUS, SPACE } from '../design/space';
import { SPRINGS } from '../design/motion';
import { useReduceMotion } from '../design/useMotion';
import { Pressable, Text, useTheme } from '../ui';

const WIDTH = 200;

export function OrbMenu({ orb, size, screen, onClose }: { orb: Point; size: number; screen: Screen; onClose: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const { p, name } = useTheme();
  const reduce = useReduceMotion();
  const { height } = useWindowDimensions();
  const current = currentMenu(pathname);
  const rightOfOrb = orb.x < screen.w / 2;
  const left = rightOfOrb
    ? Math.min(orb.x + size / 2 + SPACE.s, screen.w - WIDTH - SPACE.s)
    : Math.max(orb.x - size / 2 - SPACE.s - WIDTH, SPACE.s);
  const top = Math.min(Math.max(orb.y - size / 2, screen.insets.top + SPACE.s), height - screen.insets.bottom - 260);
  const glass = isLiquidGlassAvailable();
  const Panel = glass ? GlassView : View;
  const entering = reduce ? FadeIn : ZoomIn.springify().damping(SPRINGS.snappy.damping).stiffness(SPRINGS.snappy.stiffness);

  return (
    <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
      <RNPressable accessibilityLabel="Close menu" style={{ flex: 1 }} onPress={onClose} />
      <Animated.View entering={entering} exiting={FadeOut} style={{ position: 'absolute', left, top, width: WIDTH }}>
        <Panel
          {...(glass ? { glassEffectStyle: 'regular', colorScheme: name === 'light' ? 'light' : 'dark' } : {})}
          style={{
            borderRadius: RADIUS.l,
            padding: SPACE.xs,
            overflow: 'hidden',
            backgroundColor: glass ? undefined : p.surface,
            borderWidth: glass ? 0 : 0.5,
            borderColor: p.line,
          }}
        >
          {MENU.map((m) => {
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
                style={{
                  flexDirection: 'row', alignItems: 'center', gap: SPACE.m,
                  paddingHorizontal: SPACE.m, borderRadius: RADIUS.m,
                  backgroundColor: on ? p.surfaceSunken : 'transparent',
                }}
              >
                <SymbolView name={m.symbol as never} size={20} tintColor={on ? p.accentBright : p.inkSoft} />
                <Text variant="headline" color={on ? 'ink' : 'inkSoft'}>{m.label}</Text>
              </Pressable>
            );
          })}
        </Panel>
      </Animated.View>
    </View>
  );
}
