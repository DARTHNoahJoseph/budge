/** A gesture taught in place: one quiet line, shown once where it's first useful; tap it and it's gone for good. */
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { SymbolView } from 'expo-symbols';
import { View } from 'react-native';
import { useStore, useStoreState } from '../data/StoreProvider';
import { TIPS, parseTips, showTip, withTip, type TipId } from '../logic/app/tips';
import { CROSSFADE_MS } from '../design/motion';
import { RADIUS, SPACE } from '../design/space';
import { Pressable } from './Pressable';
import { Text } from './Text';
import { useTheme } from './ThemeProvider';
import { S } from '../strings';

export function Tip({ id, ready }: { id: TipId; ready: boolean }) {
  const store = useStore();
  const { p } = useTheme();
  const seen = parseTips(useStoreState((s) => s.kv['tips.seen']));
  if (!showTip(id, { seen, ready })) return null;
  return (
    <Animated.View entering={FadeIn.duration(CROSSFADE_MS)} exiting={FadeOut.duration(CROSSFADE_MS)}>
      <Pressable
        accessibilityLabel={`${TIPS[id]} ${S.tips.gotIt}`}
        haptic="light"
        onPress={() => store.setKv('tips.seen', JSON.stringify(withTip(parseTips(store.getState().kv['tips.seen']), id)))}
        style={{ backgroundColor: p.surfaceSunken, borderRadius: RADIUS.m, paddingHorizontal: SPACE.m, paddingVertical: SPACE.s }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s }}>
          <SymbolView name="hand.point.up.left" size={16} tintColor={p.accentBright} />
          <Text variant="footnote" color="inkSoft" style={{ flex: 1 }}>{TIPS[id]}</Text>
          <Text variant="footnote" color="accentBright">{S.tips.gotIt}</Text>
        </View>
      </Pressable>
    </Animated.View>
  );
}
