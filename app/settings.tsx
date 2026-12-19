/**
 * Settings — everything a person expects, plainly: the look, type and the orb; touches; your day; what
 * Budge knows; your data; what's new. Searchable. Nothing leaves the phone unless the person turns on keeping a copy
 * on Budge's server (Your data), or shares a Space.
 */
import { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { ActionSheetIOS, Alert, AppState, Linking, TextInput, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { SymbolView } from 'expo-symbols';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import * as LocalAuthentication from 'expo-local-authentication';
import { File } from 'expo-file-system';
import { useSharedSpaceIds, useStore, useStoreState, useSync } from '../src/data/StoreProvider';
import { ORB_KEY } from '../src/orb/OrbLayer';
import { Orb } from '../src/orb/Orb';
import { parseOrbPrefs } from '../src/logic/orb/prefs';
import { ORB_DEFAULT, ORB_MAX, ORB_MIN } from '../src/logic/orb/geometry';
import { FACES, SIZES, parseTextPrefs } from '../src/logic/theme/textPrefs';
import { parseTouchPrefs } from '../src/logic/touches/plan';
import { profileFrom } from '../src/logic/today/adapter';
import { formatMinute } from '../src/logic/services/time';
import { ask, cancelAll, permission } from '../src/touches/scheduler';
import { checkImport } from '../src/data/transfer';
import { readBudge1 } from '../src/logic/budge1/read';
import { planBudge1 } from '../src/logic/budge1/plan';
import { deleteAllCopies, restoreChoices, writeBeforeImport, writeExport, writeMarkdown } from '../src/settings/files';
import type { CopyKind } from '../src/logic/app/copies';
import { toMarkdown } from '../src/logic/export/markdown';
import { localDateKey } from '../src/logic/services/time';
import { ActionRow, Group, Row, StepperRow, SwitchRow } from '../src/settings/parts';
import { WHATS_NEW } from '../src/settings/whatsNew';
import { LOCK_KEY, checkOwner } from '../src/lock/LockGate';
import { EVENTS_KEY, askForCalendar } from '../src/calendar/usePhoneEvents';
import * as Calendar from 'expo-calendar/legacy';
import { remindersToLines } from '../src/logic/folder/reminders';
import { LIVE_KEY } from '../src/widgets/useGlance';
import { requireOptionalNativeModule } from 'expo';

/** Live Activities exist only in the development build. */
const canGlance = !!requireOptionalNativeModule('ExpoWidgets');
import { lockMethod } from '../src/logic/app/lock';
import { Chip, Pressable, Screen, Text, ToastHost, toast, undoToast, useTheme, type ThemeChoice } from '../src/ui';
import { haptic } from '../src/design/haptics';
import { FONTS, TYPE } from '../src/design/type';
import { RADIUS, SPACE } from '../src/design/space';
import { S } from '../src/strings';
import { canSignIn, signOut } from '../src/sync/remote';
import { deleteEverything, replaceEverything, wholeOn } from '../src/sync/engine';
import { ensureSignedIn, turnOffWhole, turnOnWhole } from '../src/sync/flows';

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
  const sharedSpaceIds = useSharedSpaceIds();
  const sync = useSync();
  const router = useRouter();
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
  useEffect(() => setOrbSize(orb.size), [orb.size]);
  const [perm, setPerm] = useState<'granted' | 'denied' | 'undetermined'>('undetermined');
  useEffect(() => {
    permission().then(setPerm).catch(() => {});
  }, [kv]);
  // The copies Budge made to restore from: before the last import, and before the copy on Budge's server.
  const [restorable, setRestorable] = useState<CopyKind[]>([]);
  useEffect(() => {
    try {
      setRestorable(restoreChoices().map((c) => c.kind));
    } catch {
      setRestorable([]);
    }
  }, [kv]);
  const touchesOn = kv['touches.asked'] === 'granted' && perm === 'granted';

  // Keeping a copy on Budge's server needs Sign in with Apple (the Budge app itself, not Expo Go).
  const whole = wholeOn(kv);
  const [signable, setSignable] = useState(false);
  useEffect(() => {
    canSignIn().then(setSignable, () => setSignable(false));
  }, []);

  const calOn = kv[EVENTS_KEY] === 'on';
  const [calPerm, setCalPerm] = useState<'granted' | 'denied' | 'undetermined'>('undetermined');
  // Read again on coming back from iPhone Settings (access may have changed there).
  const [back, setBack] = useState(0);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => st === 'active' && setBack((n) => n + 1));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (calOn) Calendar.getCalendarPermissionsAsync().then((r) => setCalPerm(r.status === 'granted' ? 'granted' : r.canAskAgain ? 'undetermined' : 'denied')).catch(() => {});
  }, [calOn, kv, back]);
  async function setCalendar(on: boolean) {
    if (!on) return store.setKv(EVENTS_KEY, 'off');
    const r = await askForCalendar();
    setCalPerm(r);
    if (r === 'granted') {
      store.setKv(EVENTS_KEY, 'on');
      haptic('success');
    } else toast(S.calendarDenied);
  }

  // Read a Reminders list into a folder: its open reminders as checklist lines (Undo takes it back).
  async function importReminders() {
    const perm = await Calendar.requestRemindersPermissionsAsync();
    if (perm.status !== 'granted') return toast(S.reminders.denied);
    const lists = (await Calendar.getCalendarsAsync(Calendar.EntityTypes.REMINDER)).sort((a, b) => a.title.localeCompare(b.title));
    if (!lists.length) return toast(S.reminders.none);
    ActionSheetIOS.showActionSheetWithOptions({ title: S.reminders.pick, options: [...lists.map((l) => l.title), S.cancel], cancelButtonIndex: lists.length }, (i) => {
      const list = lists[i];
      if (!list) return;
      // Every reminder in the list (a status filter needs dates, which would drop undated ones); completed ones are skipped below.
      Calendar.getRemindersAsync([list.id], null, null, null)
        .then((rs) => {
          const lines = remindersToLines(rs);
          if (!lines.length) return toast(S.reminders.empty(list.title));
          const f = store.createFolderWith({ title: list.title, lines }, S.reminders.made);
          if (f) {
            haptic('success');
            undoToast(store, S.reminders.done(list.title, lines.filter((l) => l.kind === 'check').length));
          }
        })
        .catch(() => toast(S.reminders.failed));
    });
  }

  const lockOn = kv[LOCK_KEY] === '1';
  const [method, setMethod] = useState<'Face ID' | 'Touch ID' | 'passcode'>(S.settingsCopy.faceId);
  const [canLock, setCanLock] = useState(true);
  useEffect(() => {
    LocalAuthentication.supportedAuthenticationTypesAsync()
      .then((t) => setMethod(lockMethod({ face: t.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION), finger: t.includes(LocalAuthentication.AuthenticationType.FINGERPRINT) })))
      .catch(() => {});
    LocalAuthentication.getEnrolledLevelAsync()
      .then((l) => setCanLock(l !== LocalAuthentication.SecurityLevel.NONE))
      .catch(() => setCanLock(false));
  }, []);

  async function setLock(on: boolean) {
    if (on) {
      // Only turn on a lock the phone has just shown it can open.
      try {
        const r = await LocalAuthentication.authenticateAsync({ promptMessage: S.lock.turnOnPrompt(method), cancelLabel: S.cancel });
        if (!r.success) return;
      } catch {
        return toast(S.lock.noPasscode);
      }
      store.setKv(LOCK_KEY, '1');
      haptic('success');
    } else if (await checkOwner(S.lock.turnOffPrompt(method))) store.setKv(LOCK_KEY, '0');
  }

  async function turnOnTouches() {
    if (perm === 'denied') return Linking.openSettings();
    try {
      const ok = await ask();
      store.setKv('touches.asked', ok ? 'granted' : 'denied');
      if (ok) haptic('success');
    } catch {
      toast(S.toasts.askFailed);
    }
  }

  const setJson = (key: string, v: unknown) => store.setKv(key, JSON.stringify(v));
  const shift = (field: 'wakeMinute' | 'sleepStartMinute' | 'briefMinute', d: number) => {
    const next = { ...profile, [field]: (profile[field] + d + 1440) % 1440 };
    // Waking and bedtime stay at least an hour apart (equal would silence everything).
    const gap = (next.sleepStartMinute - next.wakeMinute + 1440) % 1440;
    if (gap < 60 || gap > 1380) return haptic('warning');
    // The brief comes after waking: moving wake past it moves the brief along.
    if (field === 'wakeMinute' && ((next.briefMinute - next.wakeMinute + 1440) % 1440) > 720) next.briefMinute = next.wakeMinute + 30;
    setJson('profile.v1', next);
  };

  const show = (...words: string[]) => !q.trim() || words.join(' ').toLowerCase().includes(q.trim().toLowerCase());

  async function exportNow() {
    const f = writeExport(store.exportAll());
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(f.uri, { mimeType: 'application/json', dialogTitle: S.settingsCopy.exportBudge });
  }

  async function exportMarkdownNow() {
    const f = writeMarkdown(toMarkdown(store.getState(), localDateKey()));
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(f.uri, { mimeType: 'text/markdown', UTI: 'net.daringfireball.markdown', dialogTitle: S.exportMarkdown });
  }

  async function importNow() {
    const pick = await DocumentPicker.getDocumentAsync({ type: 'application/json', copyToCacheDirectory: true });
    if (pick.canceled || !pick.assets?.[0]) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(await new File(pick.assets[0].uri).text());
    } catch {
      return toast(S.toasts.notAnExport);
    }
    const problem = checkImport(parsed);
    if (problem) return toast(problem);
    await replacing(() => {
      // A copy of what's here now, first — so an import can always be walked back (Your data → Restore).
      writeBeforeImport(store.exportAll());
      const r = store.importAll(parsed);
      if (r.ok) {
        haptic('success');
        toast(S.toasts.imported);
      } else toast(r.reason);
    });
  }

  /**
   * Replaces everything here. With a copy kept on Budge's server: signed in first (cancelled: nothing happens), then
   * that copy goes (no server: nothing changes here, and it says so), then the new Budge goes up in its place. Off:
   * just `replace`, as always.
   */
  async function replacing(replace: () => void) {
    if (wholeOn(store.getState().kv) && !(await ensureSignedIn(store))) return;
    let reached = false;
    try {
      await replaceEverything(
        store,
        sync,
        () => {
          reached = true;
          replace();
        },
        () => toast(S.whole.nowOff),
      );
    } catch (e) {
      if (reached) throw e;
      toast(S.whole.unreachable);
    }
  }

  function planFor(board: Parameters<typeof planBudge1>[0]['board']) {
    const st = store.getState();
    return planBudge1({
      board,
      today: localDateKey(),
      now: Date.now(),
      spaces: Object.values(st.spaces).map((s) => ({ id: s.id, name: s.name, position: s.position })),
      shared: sharedSpaceIds(),
      imported: store.budge1Imported(),
      existing: new Set(Object.keys(st.folders)),
    });
  }

  async function importBudge1Now() {
    const pick = await DocumentPicker.getDocumentAsync({ type: 'application/json', copyToCacheDirectory: true });
    if (pick.canceled || !pick.assets?.[0]) return;
    const read = readBudge1(await new File(pick.assets[0].uri).text());
    if (!read.ok) return toast(read.message);
    const first = planFor(read.board);
    if (!first.rows.length) return toast(S.budge1.nothingNew);
    Alert.alert(S.budge1.title, S.budge1.summary(first.summary), [
      { text: S.cancel, style: 'cancel' },
      {
        text: S.budge1.import,
        onPress: () => {
          try {
            // Re-plan: things may have changed while the sheet was open.
            const plan = planFor(read.board);
            if (!plan.rows.length) return toast(S.budge1.nothingNew);
            // A copy of what's here now, first — so the import can always be walked back (Your data → Restore).
            writeBeforeImport(store.exportAll());
            if (store.importBudge1(plan)) {
              haptic('success');
              undoToast(store, S.budge1.done(plan.summary));
            } else toast(S.toasts.importFailed);
          } catch {
            toast(S.toasts.importFailed);
          }
        },
      },
    ]);
  }

  function restoreNow(kind: CopyKind) {
    const latest = restoreChoices().find((c) => c.kind === kind)?.file;
    if (!latest) return;
    const ask = kind === 'whole' ? S.settingsCopy.restoreBeforeServerAsk : S.settingsCopy.restoreFromBeforeThe;
    const body = kind === 'whole' ? S.settingsCopy.restoreBeforeServerBody : S.settingsCopy.whatIsHereNow;
    Alert.alert(ask, body, [
      { text: S.cancel, style: 'cancel' },
      {
        text: S.settingsCopy.restore,
        onPress: async () => {
          try {
            const copy: unknown = JSON.parse(await latest.text());
            await replacing(() => {
              const r = store.importAll(copy);
              if (r.ok) {
                haptic('success');
                toast(S.toasts.restored);
              } else toast(r.reason);
            });
          } catch {
            toast(S.toasts.copyUnreadable);
          }
        },
      },
    ]);
  }

  function deleteNow() {
    Alert.alert(
      S.settingsCopy.deleteEverything,
      `${plural(nF, 'folder')}, ${plural(nB, 'line')}, ${plural(nS, 'space')}, ${plural(nSc, 'schedule')} and ${plural(nO, 'check-in')} will be gone from this phone, with every export and backup copy Budge made.${whole ? ` ${S.whole.deleteToo}` : ''} This can't be undone. (Files you saved elsewhere, like in Files, stay there.)`,
      [
        { text: S.cancel, style: 'cancel' },
        {
          text: S.settingsCopy.deleteEverything2,
          style: 'destructive',
          onPress: async () => {
            // With a copy on Budge's server: signed in first (cancelled: nothing happens), then that copy goes; if it
            // can't, nothing here is deleted.
            const wasOn = wholeOn(store.getState().kv);
            if (wasOn && !(await ensureSignedIn(store))) return;
            let ok: boolean;
            try {
              ok = await deleteEverything(store, sync);
            } catch {
              return toast(S.whole.unreachable);
            }
            if (!ok && wasOn) toast(S.whole.phoneNotDeleted);
            if (ok) {
              cancelAll().catch(() => {});
              // Shared Spaces end on this phone too (signed out, nothing comes back down); the others keep theirs.
              signOut().catch(() => {});
              try {
                deleteAllCopies();
              } catch {
                // the data itself is gone; leftover copies are best effort
              }
              haptic('warning');
              toast(S.toasts.deletedEverything);
            }
          },
        },
      ],
    );
  }

  return (
    <>
      <Screen title={S.settingsTitle} noLane keyboardShouldPersistTaps="handled">
        {/* A sheet closes by swiping down; say so (founder: no Done button — the note is enough). */}
        <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ alignItems: 'center', gap: SPACE.xs, marginTop: -SPACE.s, marginBottom: SPACE.m }}>
          <View style={{ width: 36, height: 5, borderRadius: 3, backgroundColor: p.inkFaint, opacity: 0.5 }} />
          <Text variant="caption" color="inkFaint">{S.settingsCopy.swipeToClose}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s, backgroundColor: p.surface, borderRadius: RADIUS.m, paddingHorizontal: SPACE.m, marginBottom: SPACE.xl }}>
          <SymbolView name="magnifyingglass" size={16} tintColor={p.inkFaint} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder={S.a11y.searchSettings}
            placeholderTextColor={p.inkFaint}
            accessibilityLabel={S.a11y.searchSettings}
            style={{ flex: 1, minHeight: 44, fontFamily: FONTS.ui, fontSize: TYPE.body.size, color: p.ink }}
          />
        </View>

        {show(S.settingsCopy.lookThemeDarkLight) ? (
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

        {show(S.settingsCopy.customizeTypefaceFontText) ? (
          <Group title={S.settingsCopy.typefaceAndTextSize} help={FACES.find((f) => f.id === text.face)?.about}>
            <Row first>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s }}>
                {FACES.map((f) => (
                  <Chip key={f.id} label={f.id === 'budge' ? S.settingsCopy.budge : f.label} selected={f.id === text.face} onPress={() => setJson('text.v1', { ...text, face: f.id })} />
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
              <Text variant="title2">{S.settingsCopy.theQuickNote}</Text>
              <Text color="inkSoft">{S.settingsCopy.thisIsHowYour}</Text>
            </Row>
          </Group>
        ) : null}

        {show(S.settingsCopy.orbSizeBottomPosition) ? (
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
                accessibilityLabel={S.a11y.orbSize}
                onValueChange={(v) => {
                  if ((orbSize < ORB_DEFAULT) !== (v < ORB_DEFAULT) || v === ORB_DEFAULT) haptic('select');
                  setOrbSize(v);
                }}
                onSlidingComplete={(v) => setJson(ORB_KEY, { ...orb, size: v })}
              />
              <Text variant="footnote" color="inkSoft">{orbSize <= 52 ? S.settingsCopy.inch : orbSize <= 92 ? S.settingsCopy.aboutInch : orbSize <= 124 ? S.settingsCopy.inch2 : S.settingsCopy.inch3}</Text>
            </Row>
            <ActionRow label={S.resetOrb} onPress={() => setJson(ORB_KEY, { ...orb, spot: null })} />
          </Group>
        ) : null}

        {show(S.settingsCopy.touchesNotificationsBriefHeads) ? (
          <Group
            title={S.settingsCopy.touches}
            help={
              perm === 'denied'
                ? S.settingsCopy.notificationsAreOffIn
                : S.settingsCopy.budgeOnlySpeaksOn
            }
          >
            {!touchesOn ? <ActionRow first label={perm === 'denied' ? S.settingsCopy.openIphoneSettings : S.settingsCopy.turnOnTouches} onPress={turnOnTouches} /> : null}
            <SwitchRow first={touchesOn} label={S.settingsCopy.morningBrief} value={touches.brief} onChange={(v) => setJson('touches.v1', { ...touches, brief: v })} />
            <StepperRow label={S.settingsCopy.briefAt} value={formatMinute(profile.briefMinute)} onMinus={() => shift('briefMinute', -15)} onPlus={() => shift('briefMinute', 15)} />
            <SwitchRow label={S.settingsCopy.headsUpBeforeLeaving} value={touches.departure} onChange={(v) => setJson('touches.v1', { ...touches, departure: v })} />
            <SwitchRow label={S.weeklyLook} value={touches.weekly} onChange={(v) => setJson('touches.v1', { ...touches, weekly: v })} />
            {canGlance ? <SwitchRow label={S.liveActivity} value={kv[LIVE_KEY] !== 'off'} onChange={(v) => store.setKv(LIVE_KEY, v ? 'on' : 'off')} /> : null}
          </Group>
        ) : null}

        {show(S.settingsCopy.yourDayWakeSleep) ? (
          <Group title={S.settingsCopy.yourDay} help={S.settingsCopy.budgeNeverTouchesYou}>
            <StepperRow first label={S.settingsCopy.wake} value={formatMinute(profile.wakeMinute)} onMinus={() => shift('wakeMinute', -30)} onPlus={() => shift('wakeMinute', 30)} />
            <StepperRow label={S.settingsCopy.bedtime} value={formatMinute(profile.sleepStartMinute)} onMinus={() => shift('sleepStartMinute', -30)} onPlus={() => shift('sleepStartMinute', 30)} />
          </Group>
        ) : null}

        {show(S.settingsCopy.whatBudgeKnowsPrivacy) ? (
          <Group title={S.settingsCopy.whatBudgeKnows} help={whole ? S.whole.knows : S.settingsCopy.allOfItStays}>
            <Row first>
              <Text>
                {plural(nF, 'folder')}, {plural(nB, 'line')}, {plural(nS, 'space')}, {plural(nSc, 'schedule')}, {plural(nO, 'check-in')}, and your settings.
              </Text>
            </Row>
          </Group>
        ) : null}

        {show(S.calendarKeywords) ? (
          <Group title={S.fromCalendar} help={calPerm === 'denied' && calOn ? S.calendarDenied : S.showCalendarHelp}>
            <SwitchRow first label={S.showCalendar} value={calOn} onChange={(v) => setCalendar(v).catch(() => {})} />
            {calPerm === 'denied' && calOn ? <ActionRow label={S.settingsCopy.openIphoneSettings} onPress={() => Linking.openSettings()} /> : null}
          </Group>
        ) : null}

        {show(S.settingsCopy.lockFaceIdTouch) ? (
          <Group title={S.settingsCopy.lock} help={canLock || lockOn ? S.lock.help(method) : S.lock.noPasscode}>
            {canLock || lockOn ? (
              <SwitchRow first label={S.lock.row(method)} value={lockOn} onChange={(v) => setLock(v).catch(() => {})} />
            ) : (
              <Row first>
                <Text color="inkSoft">{S.lock.row(method)}</Text>
              </Row>
            )}
          </Group>
        ) : null}

        {show(S.settingsCopy.dataExportImportDelete, S.whole.keywords) ? (
          <Group title={S.settingsCopy.yourData}>
            {signable || whole ? (
              <SwitchRow
                first
                label={S.whole.row}
                detail={whole ? S.whole.on : S.whole.off}
                value={whole}
                onChange={(v) => (v ? turnOnWhole(store, sync) : turnOffWhole(store, sync))}
              />
            ) : null}
            <ActionRow first={!(signable || whole)} label={S.settingsCopy.exportEverything} onPress={() => exportNow().catch(() => toast(S.toasts.exportFailed))} />
            <ActionRow label={S.exportMarkdown} onPress={() => exportMarkdownNow().catch(() => toast(S.toasts.exportFailed))} />
            <ActionRow label={S.settingsCopy.importABudgeExport} onPress={() => importNow().catch(() => toast(S.toasts.importFailed))} />
            <ActionRow label={S.reminders.action} onPress={() => importReminders().catch(() => toast(S.reminders.failed))} />
            <ActionRow label={S.budge1.action} onPress={() => importBudge1Now().catch(() => toast(S.toasts.importFailed))} />
            {restorable.map((kind) => (
              <ActionRow
                key={kind}
                label={kind === 'whole' ? S.settingsCopy.restoreBeforeServer : S.settingsCopy.restoreFromBeforeThe2}
                onPress={() => restoreNow(kind)}
              />
            ))}
            <ActionRow danger label={S.settingsCopy.deleteEverything2} onPress={deleteNow} />
          </Group>
        ) : null}

        {show(S.settingsCopy.whatSNewWhats) ? (
          <Group title={`What's new · ${WHATS_NEW.version}`}>
            <ActionRow first label={S.settingsCopy.showTheIntroductionAgain} onPress={() => router.push('/onboarding')} />
            {WHATS_NEW.lines.map((l, i) => (
              <Row key={i}>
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
