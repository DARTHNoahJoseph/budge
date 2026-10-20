/** budge2://join/<code> — an invite link: signs in if needed (one tap), joins, and opens Spaces to show it. */
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useStore, useSync } from '../../src/data/StoreProvider';
import { joinSpace } from '../../src/sync/flows';
import { Text, useTheme } from '../../src/ui';
import { S } from '../../src/strings';

export default function Join() {
  const store = useStore();
  const sync = useSync();
  const router = useRouter();
  const { p } = useTheme();
  const { code } = useLocalSearchParams<{ code?: string }>();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void joinSpace(store, sync, typeof code === 'string' ? code : '').finally(() => router.replace('/spaces'));
  }, [code, store, sync, router]);
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: p.ground }}>
      <Text variant="body" color="inkSoft">{S.joinTitle}</Text>
    </View>
  );
}
