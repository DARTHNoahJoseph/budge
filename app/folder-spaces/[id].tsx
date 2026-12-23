/** A folder's Spaces, from its menu on Home: tap to file it in or out. */
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFollowed, useStore, useStoreState } from '../../src/data/StoreProvider';
import { Chip, Sheet, Text } from '../../src/ui';
import { SPACE } from '../../src/design/space';
import { S } from '../../src/strings';

export default function FolderSpaces() {
  const { id } = useFollowed(useLocalSearchParams<{ id: string }>().id);
  const store = useStore();
  const router = useRouter();
  const folder = useStoreState((s) => s.folders[id]);
  const mine = useStoreState((s) => s.folderSpaces[id]);
  const spaces = useStoreState((s) => s.spaces);
  const list = Object.values(spaces).sort((a, b) => a.position - b.position);
  const have = mine ?? [];
  return (
    <Sheet title={folder?.title || S.untitled} onDone={() => router.back()}>
      <Text variant="footnote" color="inkSoft">{S.spacesTitle.toUpperCase()}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s }}>
        {list.map((sp) => (
          <Chip
            key={sp.id}
            label={sp.name}
            color={sp.color}
            selected={have.includes(sp.id)}
            onPress={() => store.setFolderSpaces(id, have.includes(sp.id) ? have.filter((x) => x !== sp.id) : [...have, sp.id])}
          />
        ))}
        <Chip label={`+ ${S.newSpace}`} onPress={() => router.push('/spaces')} />
      </View>
    </Sheet>
  );
}
