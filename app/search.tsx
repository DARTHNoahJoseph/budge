/** Search (pull down on Home): folders, the text inside them, Spaces and commands — local and instant. */
import { useMemo, useState } from 'react';
import { TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useStore, useStoreState } from '../src/data/StoreProvider';
import { search, type Hit } from '../src/logic/board/search';
import { pushRecent } from '../src/logic/search/recent';
import { Pressable, Text, ToastHost, useTheme } from '../src/ui';
import { haptic } from '../src/design/haptics';
import { FONTS, TYPE } from '../src/design/type';
import { PAGE_MARGIN, RADIUS, SPACE } from '../src/design/space';
import { S } from '../src/strings';

const ICON: Record<Hit['kind'], string> = { command: 'bolt', space: 'square.grid.2x2', folder: 'folder', block: 'text.alignleft' };
const ORDER: Hit['kind'][] = ['command', 'space', 'folder', 'block'];

export default function Search() {
  const store = useStore();
  const router = useRouter();
  const { p } = useTheme();
  const folders = useStoreState((s) => s.folders);
  const blocks = useStoreState((s) => s.blocks);
  const spaces = useStoreState((s) => s.spaces);
  const [q, setQ] = useState('');
  const recentRaw = useStoreState((s) => s.kv['search.recent']);
  const recent = useMemo(() => {
    try {
      const v = JSON.parse(recentRaw ?? '[]');
      return Array.isArray(v) ? (v.filter((x) => typeof x === 'string') as string[]) : [];
    } catch {
      return [];
    }
  }, [recentRaw]);
  const hits = useMemo(() => search(q, { folders, blocks, spaces }), [q, folders, blocks, spaces]);

  function open(h: Hit) {
    haptic('light');
    store.setKv('search.recent', JSON.stringify(pushRecent(recent, q)));
    if (h.kind === 'folder' || h.kind === 'block') {
      router.replace({ pathname: '/folder/[id]', params: { id: h.folderId ?? h.id } });
    } else if (h.kind === 'space') {
      store.setKv('home.space', h.id);
      router.back();
    } else if (h.id === 'new-folder') router.replace('/capture');
    else if (h.id === 'new-space') router.replace('/spaces');
    else if (h.id === 'settings') router.replace('/settings');
    else {
      router.back();
      router.navigate(h.id === 'today' ? '/today' : '/calendar');
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: p.ground }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s, padding: PAGE_MARGIN, paddingBottom: SPACE.m }}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACE.s, backgroundColor: p.surface, borderRadius: RADIUS.m, paddingHorizontal: SPACE.m }}>
          <SymbolView name="magnifyingglass" size={17} tintColor={p.inkFaint} />
          <TextInput
            autoFocus
            value={q}
            onChangeText={setQ}
            placeholder={S.searchPlaceholder}
            placeholderTextColor={p.inkFaint}
            returnKeyType="go"
            onSubmitEditing={() => hits[0] && open(hits[0])}
            accessibilityLabel="Search"
            style={{ flex: 1, minHeight: 44, fontFamily: FONTS.ui, fontSize: TYPE.body.size, color: p.ink }}
          />
        </View>
        <Pressable accessibilityLabel={S.cancel} onPress={() => router.back()} style={{ paddingHorizontal: SPACE.xs }}>
          <Text variant="headline" color="accentBright">{S.cancel}</Text>
        </Pressable>
      </View>
      <View style={{ paddingHorizontal: PAGE_MARGIN, gap: SPACE.l }}>
        {q.trim() && !hits.length ? <Text color="inkSoft">{S.searchEmpty}</Text> : null}
        {!q.trim() && recent.length ? (
          <View style={{ gap: 2 }}>
            <Text variant="footnote" color="inkSoft" style={{ marginBottom: SPACE.xs }}>{S.recentSearches.toUpperCase()}</Text>
            {recent.map((r) => (
              <Pressable key={r} accessibilityLabel={`Search ${r}`} onPress={() => setQ(r)} style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.m }}>
                <SymbolView name="clock.arrow.circlepath" size={16} tintColor={p.inkFaint} />
                <Text>{r}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {ORDER.map((kind) => {
          const group = hits.filter((h) => h.kind === kind);
          if (!group.length) return null;
          return (
            <View key={kind} style={{ gap: 2 }}>
              <Text variant="footnote" color="inkSoft" style={{ marginBottom: SPACE.xs }}>{S.searchGroups[kind].toUpperCase()}</Text>
              {group.map((h) => (
                <Pressable
                  key={`${h.kind}:${h.id}`}
                  accessibilityLabel={h.snippet ? `${h.title}: ${h.snippet}` : h.title}
                  onPress={() => open(h)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.m, paddingVertical: SPACE.xs }}
                >
                  <SymbolView name={ICON[h.kind] as never} size={18} tintColor={p.inkSoft} />
                  <View style={{ flex: 1 }}>
                    <Text variant="headline" numberOfLines={1}>{h.title || S.untitled}</Text>
                    {h.snippet ? <Text variant="subhead" color="inkSoft" numberOfLines={2}>{h.snippet}</Text> : null}
                  </View>
                </Pressable>
              ))}
            </View>
          );
        })}
      </View>
      <ToastHost />
    </View>
  );
}
