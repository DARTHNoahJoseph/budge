import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { Space } from '../data/store';
import { SPACE } from '../design/space';
import { Chip } from '../ui';
import { S } from '../strings';

/** All · each Space · +. Choosing one scopes Home; hold a Space to manage Spaces. */
export function SpaceBar({ spaces, current, onChange, hot = null, chipRef, color = null, onClearColor }: {
  spaces: Space[]; current: string | null; onChange: (id: string | null) => void;
  /** A color filter on top of the Space (composable): shown as its own chip; tap to clear. */
  color?: { hex: string; name: string } | null; onClearColor?: () => void;
  /** The Space a dragged card is over. */ hot?: string | null;
  /** Each Space chip's view, so Home can tell where a dragged card is. */ chipRef?: (id: string, v: View | null) => void;
}) {
  const router = useRouter();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginBottom: SPACE.l }} contentContainerStyle={{ paddingHorizontal: 20, gap: SPACE.s }}>
      {color ? <Chip label={`${color.name} ×`} color={color.hex} selected accessibilityLabel={S.clearColor(color.name)} onPress={onClearColor} /> : null}
      <Chip label={S.all} selected={current === null} onPress={() => onChange(null)} />
      {spaces.map((sp) => (
        <View key={sp.id} ref={(v) => chipRef?.(sp.id, v)} collapsable={false}>
          <Chip label={sp.name} color={sp.color} symbol={sp.symbol} selected={current === sp.id} hot={hot === sp.id} onPress={() => onChange(sp.id)} onLongPress={() => router.push('/spaces')} />
        </View>
      ))}
      <Chip label="+" accessibilityLabel={S.newSpace} onPress={() => router.push('/spaces')} />
    </ScrollView>
  );
}
