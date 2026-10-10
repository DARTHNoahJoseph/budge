/**
 * Asked once, in context: only after the first timed folder exists, and never again on its own once
 * answered (Settings → Touches has the switches, and one plain line if iOS said no).
 */
import { View } from 'react-native';
import { useStore, useStoreState } from '../data/StoreProvider';
import { RADIUS, SPACE } from '../design/space';
import { Pressable, Text, useTheme } from '../ui';
import { haptic } from '../design/haptics';
import { ask } from './scheduler';
import { S } from '../strings';

export function AskCard() {
  const store = useStore();
  const { p } = useTheme();
  const asked = useStoreState((s) => s.kv['touches.asked']);
  const timed = useStoreState((s) => Object.values(s.schedules).some((x) => x.startMinute !== null));
  if (asked || !timed) return null;
  return (
    <View style={{ backgroundColor: p.surface, borderRadius: RADIUS.l, padding: SPACE.l, gap: SPACE.s, marginBottom: SPACE.xl }}>
      <Text variant="headline">{S.askTitle}</Text>
      <Text variant="callout" color="inkSoft">{S.askBody}</Text>
      <View style={{ flexDirection: 'row', gap: SPACE.m, marginTop: SPACE.xs }}>
        <Pressable
          accessibilityLabel={S.askYes}
          haptic="light"
          onPress={async () => {
            try {
              const ok = await ask();
              store.setKv('touches.asked', ok ? 'granted' : 'denied');
              if (ok) haptic('success');
            } catch {
              store.setKv('touches.asked', 'denied');
            }
          }}
          style={{ backgroundColor: p.accent, borderRadius: RADIUS.m, paddingHorizontal: SPACE.l }}
        >
          <Text variant="headline" color="onAccent">{S.askYes}</Text>
        </Pressable>
        <Pressable accessibilityLabel={S.askLater} onPress={() => store.setKv('touches.asked', 'later')} style={{ paddingHorizontal: SPACE.m }}>
          <Text variant="headline" color="inkSoft">{S.askLater}</Text>
        </Pressable>
      </View>
    </View>
  );
}
