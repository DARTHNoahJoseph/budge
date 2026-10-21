/** Spaces: the folder's Spaces as chips (color dot + name), and "+ Space", which opens the folder's Spaces sheet. */
import { useMemo } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useStoreState } from '../data/StoreProvider';
import { FONTS } from '../design/type';
import { SPACE } from '../design/space';
import { Pressable, Text, useTheme } from '../ui';
import { PartHeading } from './PartHeading';
import { S } from '../strings';

const pill = { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 34, paddingHorizontal: SPACE.m, borderRadius: 999 } as const;

export function SpacesPart({ folderId }: { folderId: string }) {
  const router = useRouter();
  const { p } = useTheme();
  const mine = useStoreState((s) => s.folderSpaces[folderId]);
  const spaces = useStoreState((s) => s.spaces);
  const list = useMemo(
    () => Object.values(spaces).filter((sp) => (mine ?? []).includes(sp.id)).sort((a, b) => a.position - b.position),
    [spaces, mine],
  );
  return (
    <View style={{ gap: SPACE.m }}>
      <PartHeading>{S.card.tabs.spaces}</PartHeading>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s, alignItems: 'center' }}>
        {list.length === 0 ? <Text variant="footnote" color="inkFaint">{S.card.homeOnly}</Text> : null}
        {list.map((sp) => (
          <View key={sp.id} accessible accessibilityLabel={sp.name} style={{ ...pill, backgroundColor: p.ground }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: sp.color }} />
            <Text variant="subhead" style={{ fontFamily: FONTS.uiMedium }}>{sp.name}</Text>
          </View>
        ))}
        <Pressable
          accessibilityLabel={S.card.addSpaceLabel}
          haptic="light"
          onPress={() => router.push({ pathname: '/folder-spaces/[id]', params: { id: folderId } })}
          style={{ ...pill, minHeight: 34, backgroundColor: p.ground }}
        >
          <Text variant="subhead" color="accentBright" style={{ fontFamily: FONTS.uiMedium }}>{S.card.addSpace}</Text>
        </Pressable>
      </View>
    </View>
  );
}
