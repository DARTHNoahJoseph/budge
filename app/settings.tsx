/**
 * Settings — everything a person expects, plainly: the look, type and the orb; touches; your day; what
 * Budge knows; your data; what's new. Searchable. Nothing leaves the phone.
 */
import { useMemo, useState } from 'react';
import { Alert, Linking, TextInput, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { SymbolView } from 'expo-symbols';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { useStore, useStoreState } from '../src/data/StoreProvider';
import { ORB_KEY } from '../src/orb/OrbLayer';
import { Orb } from '../src/orb/Orb';
import { parseOrbPrefs } from '../src/logic/orb/prefs';
import { ORB_DEFAULT, ORB_MAX, ORB_MIN } from '../src/logic/orb/geometry';
import { FACES, SIZES, parseTextPrefs } from '../src/logic/theme/textPrefs';
import { parseTouchPrefs } from '../src/logic/touches/plan';
import { profileFrom } from '../src/logic/today/adapter';
import { formatMinute } from '../src/logic/services/time';
import { cancelAll } from '../src/touches/scheduler';
import { ActionRow, Group, Row, StepperRow, SwitchRow } from '../src/settings/parts';
import { WHATS_NEW } from '../src/settings/whatsNew';
import { Chip, Pressable, Screen, Text, ToastHost, toast, useTheme, type ThemeChoice } from '../src/ui';
import { haptic } from '../src/design/haptics';
import { FONTS, TYPE } from '../src/design/type';
import { RADIUS, SPACE } from '../src/design/space';
import { S } from '../src/strings';

const CHOICES: ThemeChoice[] = ['system', 'light', 'dark', 'black'];
const json = (raw: string | undefined) => {
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function Settings() {
  const store = useStore();
  const { p } = useTheme();
  const [q, setQ] = useState('');
  const kv = useStoreState((s) => s.kv);
  const counts = useStoreState(
    (s) => [Object.keys(s.folders).length, Object.keys(s.blocks).length, Object.keys(s.spaces).length, Object.keys(s.schedules).length, Object.keys(s.occurrences).length].join(','),
  );
  const [nF, nB, nS, nSc, nO] = counts.split(',').map(Number);
  const theme = (kv['theme'] ?? 'system') as ThemeChoice;
  const text = parseTextPrefs(json(kv['text.v1']));
  const orb = parseOrbPrefs(json(kv[ORB_KEY]));
  const touches = parseTouchPrefs(kv['touches.v1']);
  const profile = profileFrom(kv);
  const [orbSize, setOrbSize] = useState(orb.size);

  const setJson = (key: string, v: unknown) => store.setKv(key, JSON.stringify(v));
  const shift = (field: 'wakeMinute' | 'sleepStartMinute' | 'briefMinute', d: number) =>
    setJson('profile.v1', { ...profile, [field]: (profile[field] + d + 1440) % 1440 });

  const show = (...words: string[]) => !q.trim() || words.join(' ').toLowerCase().includes(q.trim().toLowerCase());

  async function exportNow() {
    const day = new Date().toISOString().slice(0, 10);
    const f = new File(Paths.cache, `budge-2-${day}.json`);
    f.write(JSON.stringify(store.exportAll(), null, 1));
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(f.uri, { mimeType: 'application/json', dialogTitle: 'Export Budge 2' });
  }

  async function importNow() {
    const pick = await DocumentPicker.getDocumentAsync({ type: 'application/json', copyToCacheDirectory: true });
    if (pick.canceled || !pick.assets?.[0]) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(await new File(pick.assets[0].uri).text());
    } catch {
      return toast("That file isn't a Budge 2 export.");
    }
    // A copy of what's here now, first — so an import can always be walked back.
    new File(Paths.cache, `budge-2-before-import-${Date.now()}.json`).write(JSON.stringify(store.exportAll()));
    const r = store.importAll(parsed);
    if (r.ok) {
      haptic('success');
      toast('Imported. Your earlier data is saved in a backup on this phone.');
    } else toast(r.reason);
  }

  function deleteNow() {
    Alert.alert(
      'Delete everything?',
      `${plural(nF, 'folder')}, ${plural(nB, 'line')}, ${plural(nS, 'space')}, ${plural(nSc, 'schedule')} and ${plural(nO, 'check-in')} will be gone from this phone. This can't be undone.`,
      [
        { text: S.cancel, style: 'cancel' },
        {
          text: 'Delete everything',
          style: 'destructive',
          onPress: () => {
            if (store.deleteEverything()) {
              cancelAll().catch(() => {});
              haptic('warning');
              toast('Everything is deleted.');
            }
          },
        },
      ],
    );
  }

  return (
    <>
      <Screen title={S.settingsTitle} noLane keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s, backgroundColor: p.surface, borderRadius: RADIUS.m, paddingHorizontal: SPACE.m, marginBottom: SPACE.xl }}>
          <SymbolView name="magnifyingglass" size={16} tintColor={p.inkFaint} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Search settings"
            placeholderTextColor={p.inkFaint}
            accessibilityLabel="Search settings"
            style={{ flex: 1, minHeight: 44, fontFamily: FONTS.ui, fontSize: TYPE.body.size, color: p.ink }}
          />
        </View>

        {show('look theme dark light black') ? (
          <Group title={S.themeTitle}>
            {CHOICES.map((c, i) => (
              <Row key={c} first={i === 0}>
                <Pressable accessibilityLabel={S.themes[c]} accessibilityState={{ selected: c === theme }} haptic="select" onPress={() => store.setKv('theme', c)}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text>{S.themes[c]}</Text>
                    {c === theme ? <SymbolView name="checkmark" size={17} tintColor={p.accentBright} /> : null}
                  </View>
                </Pressable>
              </Row>
            ))}
          </Group>
        ) : null}

        {show('customize typeface font text size') ? (
          <Group title="Typeface and text size" help={FACES.find((f) => f.id === text.face)?.about}>
            <Row first>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s }}>
                {FACES.map((f) => (
                  <Chip key={f.id} label={f.id === 'budge' ? 'Budge 2' : f.label} selected={f.id === text.face} onPress={() => setJson('text.v1', { ...text, face: f.id })} />
                ))}
              </View>
            </Row>
            <Row>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s }}>
                {SIZES.map((sz) => (
                  <Chip key={sz.id} label={sz.label} selected={sz.id === text.size} onPress={() => setJson('text.v1', { ...text, size: sz.id })} />
                ))}
              </View>
            </Row>
            <Row>
              <Text variant="title2">The quick note</Text>
              <Text color="inkSoft">This is how your folders and Today will read.</Text>
            </Row>
          </Group>
        ) : null}

        {show('orb size bottom position') ? (
          <Group title={S.orbTitle} help={S.orbHelp}>
            <Row first>
              <View style={{ alignItems: 'center', height: ORB_MAX + SPACE.s, justifyContent: 'center' }}>
                <Orb size={orbSize} center={{ x: 0, y: 0 }} calm interactive={false} />
              </View>
              <Slider
                minimumValue={ORB_MIN}
                maximumValue={ORB_MAX}
                step={4}
                value={orb.size}
                minimumTrackTintColor={p.accentBright}
                accessibilityLabel="Orb size"
                onValueChange={(v) => {
                  if ((orbSize < ORB_DEFAULT) !== (v < ORB_DEFAULT) || v === ORB_DEFAULT) haptic('select');
                  setOrbSize(v);
                }}
                onSlidingComplete={(v) => setJson(ORB_KEY, { ...orb, size: v })}
              />
              <Text variant="footnote" color="inkSoft">{orbSize <= 52 ? '¼ inch' : orbSize <= 92 ? 'About ½ inch' : orbSize <= 124 ? '¾ inch' : '1 inch'}</Text>
            </Row>
            <ActionRow label={S.resetOrb} onPress={() => setJson(ORB_KEY, { ...orb, spot: null })} />
          </Group>
        ) : null}

        {show('touches notifications brief heads-up leave') ? (
          <Group
            title="Touches"
            help={
              kv['touches.asked'] === 'denied'
                ? "Notifications are off for Budge 2 in iPhone Settings. Budge works fine without them."
                : 'Budge only speaks on days with something on. Nothing on the other days.'
            }
          >
            <SwitchRow first label="Morning brief" value={touches.brief} onChange={(v) => setJson('touches.v1', { ...touches, brief: v })} />
            <StepperRow label="Brief at" value={formatMinute(profile.briefMinute)} onMinus={() => shift('briefMinute', -15)} onPlus={() => shift('briefMinute', 15)} />
            <SwitchRow label="Heads-up before leaving" value={touches.departure} onChange={(v) => setJson('touches.v1', { ...touches, departure: v })} />
            {kv['touches.asked'] === 'denied' ? <ActionRow label="Open iPhone Settings" onPress={() => Linking.openSettings()} /> : null}
          </Group>
        ) : null}

        {show('your day wake sleep bed') ? (
          <Group title="Your day" help="Budge never touches you before you wake or after bedtime.">
            <StepperRow first label="Wake" value={formatMinute(profile.wakeMinute)} onMinus={() => shift('wakeMinute', -30)} onPlus={() => shift('wakeMinute', 30)} />
            <StepperRow label="Bedtime" value={formatMinute(profile.sleepStartMinute)} onMinus={() => shift('sleepStartMinute', -30)} onPlus={() => shift('sleepStartMinute', 30)} />
          </Group>
        ) : null}

        {show('what budge knows privacy data stored') ? (
          <Group title="What Budge knows" help="All of it stays on this phone. Nothing is sent anywhere — there's no account and no server.">
            <Row first>
              <Text>
                {plural(nF, 'folder')}, {plural(nB, 'line')}, {plural(nS, 'space')}, {plural(nSc, 'schedule')}, {plural(nO, 'check-in')}, and your settings.
              </Text>
            </Row>
          </Group>
        ) : null}

        {show('data export import delete backup') ? (
          <Group title="Your data">
            <ActionRow first label="Export everything" onPress={() => exportNow().catch(() => toast("That export didn't work. Nothing changed."))} />
            <ActionRow label="Import a Budge 2 export" onPress={() => importNow().catch(() => toast("That import didn't work. Nothing changed."))} />
            <ActionRow danger label="Delete everything" onPress={deleteNow} />
          </Group>
        ) : null}

        {show("what's new whats new update version") ? (
          <Group title={`What's new · ${WHATS_NEW.version}`}>
            {WHATS_NEW.lines.map((l, i) => (
              <Row key={i} first={i === 0}>
                <Text variant="callout">{l}</Text>
              </Row>
            ))}
          </Group>
        ) : null}
      </Screen>
      <ToastHost />
    </>
  );
}
