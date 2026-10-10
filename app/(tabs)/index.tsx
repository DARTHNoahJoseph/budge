import { useMemo } from 'react';
import { View } from 'react-native';
import { useStoreState } from '../../src/data/StoreProvider';
import { Empty, Pressable, Screen, Text, useTheme } from '../../src/ui';
import { RADIUS, SPACE } from '../../src/design/space';
import { firstScreenDrawn } from '../../src/ready';
import { S } from '../../src/strings';

export default function Home() {
  const { p } = useTheme();
  const folders = useStoreState((s) => s.folders);
  const list = useMemo(() => Object.values(folders).sort((a, b) => b.touchedAt - a.touchedAt), [folders]);
  return (
    <Screen title={S.homeTitle} onFirstLayout={firstScreenDrawn}>
      {list.length === 0 ? (
        <Empty title={S.homeEmptyTitle} body={S.homeEmptyBody} />
      ) : (
        <View style={{ gap: SPACE.s }}>
          {list.map((f) => (
            <Pressable
              key={f.id}
              accessibilityLabel={f.title || S.untitled}
              style={{ backgroundColor: p.surface, borderRadius: RADIUS.m, paddingHorizontal: SPACE.l, paddingVertical: SPACE.m }}
            >
              <Text variant="headline">{f.title || S.untitled}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </Screen>
  );
}
