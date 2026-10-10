/** Settings (Phase 1): the look. Phase 4 builds the rest. */
import { View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useStore, useStoreState } from '../src/data/StoreProvider';
import { ORB_KEY } from '../src/orb/OrbLayer';
import { parseOrbPrefs } from '../src/logic/orb/prefs';
import { Pressable, Screen, Text, ToastHost, useTheme, type ThemeChoice } from '../src/ui';
import { RADIUS, SPACE } from '../src/design/space';
import { S } from '../src/strings';

const CHOICES: ThemeChoice[] = ['system', 'light', 'dark', 'black'];

export default function Settings() {
  const store = useStore();
  const { p } = useTheme();
  const choice = (useStoreState((s) => s.kv['theme']) ?? 'system') as ThemeChoice;
  return (
    <>
    <Screen title={S.settingsTitle} noLane>
      <Text variant="footnote" color="inkSoft" style={{ marginBottom: SPACE.s }}>{S.themeTitle.toUpperCase()}</Text>
      <View style={{ backgroundColor: p.surface, borderRadius: RADIUS.m, overflow: 'hidden' }}>
        {CHOICES.map((c, i) => (
          <Pressable
            key={c}
            accessibilityLabel={S.themes[c]}
            accessibilityState={{ selected: c === choice }}
            haptic="select"
            onPress={() => store.setKv('theme', c)}
            style={{
              flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
              paddingHorizontal: SPACE.l, borderTopWidth: i ? 0.5 : 0, borderColor: p.line,
            }}
          >
            <Text>{S.themes[c]}</Text>
            {c === choice ? <SymbolView name="checkmark" size={17} tintColor={p.accentBright} /> : null}
          </Pressable>
        ))}
      </View>
      <Text variant="footnote" color="inkSoft" style={{ marginTop: SPACE.xxl, marginBottom: SPACE.s }}>{S.orbTitle.toUpperCase()}</Text>
      <View style={{ backgroundColor: p.surface, borderRadius: RADIUS.m, overflow: 'hidden' }}>
        <Pressable
          accessibilityLabel={S.resetOrb}
          haptic="success"
          onPress={() => {
            let prefs;
            try {
              prefs = parseOrbPrefs(JSON.parse(store.getState().kv[ORB_KEY] ?? 'null'));
            } catch {
              prefs = parseOrbPrefs(null);
            }
            store.setKv(ORB_KEY, JSON.stringify({ ...prefs, spot: null }));
          }}
          style={{ paddingHorizontal: SPACE.l }}
        >
          <Text color="accentBright">{S.resetOrb}</Text>
        </Pressable>
      </View>
      <Text variant="footnote" color="inkSoft" style={{ marginTop: SPACE.s }}>{S.orbHelp}</Text>
    </Screen>
    <ToastHost />
    </>
  );
}
