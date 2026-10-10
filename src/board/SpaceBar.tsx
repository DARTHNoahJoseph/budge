import { ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import type { Space } from '../data/store';
import { SPACE } from '../design/space';
import { Chip } from '../ui';
import { S } from '../strings';

/** All · each Space · +. Choosing one scopes Home; hold a Space to manage Spaces. */
export function SpaceBar({ spaces, current, onChange }: { spaces: Space[]; current: string | null; onChange: (id: string | null) => void }) {
  const router = useRouter();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginBottom: SPACE.l }} contentContainerStyle={{ paddingHorizontal: 20, gap: SPACE.s }}>
      <Chip label={S.all} selected={current === null} onPress={() => onChange(null)} />
      {spaces.map((sp) => (
        <Chip key={sp.id} label={sp.name} color={sp.color} selected={current === sp.id} onPress={() => onChange(sp.id)} onLongPress={() => router.push('/spaces')} />
      ))}
      <Chip label="+" accessibilityLabel={S.newSpace} onPress={() => router.push('/spaces')} />
    </ScrollView>
  );
}
