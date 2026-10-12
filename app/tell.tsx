/**
 * Tell Budge (the mic at the top of Home): say or type what you want — "put my work schedule into my work space for
 * the next two weeks: Monday and Wednesday nine to five, Friday ten to two" — and Budge shows what it understood,
 * in plain words, before anything happens. "Do it" makes all of it in one step (one Undo). Understanding is rules on
 * the phone (src/logic/voice/understand.ts); nothing is sent anywhere.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming, cancelAnimation } from 'react-native-reanimated';
import { useStore, useStoreState } from '../src/data/StoreProvider';
import { understand } from '../src/logic/voice/understand';
import { orbDone } from '../src/logic/orb/mood';
import { canListen, listen } from '../src/voice/speech';
import { COLORS, Pressable, Sheet, Text, toast, undoToast, useTextStyle, useTheme } from '../src/ui';
import { haptic } from '../src/design/haptics';
import { useMotion } from '../src/design/useMotion';
import { RADIUS, SPACE } from '../src/design/space';
import { S } from '../src/strings';

const KEY = 'tell';

export default function Tell() {
  const store = useStore();
  const router = useRouter();
  const { p } = useTheme();
  const { reduceMotion } = useMotion();
  const body = useTextStyle('body');
  const text = useStoreState((s) => s.drafts[KEY] ?? '');
  const spaces = useStoreState((s) => s.spaces);
  const folders = useStoreState((s) => s.folders);
  const input = useRef<TextInput>(null);
  // From Siri / Shortcuts or any link: budge2://tell?say=… arrives already written (nothing happens until Do it).
  const { say } = useLocalSearchParams<{ say?: string }>();
  useEffect(() => {
    if (typeof say === 'string' && say.trim()) store.setDraft(KEY, say.trim().slice(0, 2000));
  }, [say, store]);
  const [hint, setHint] = useState(false);
  const [listening, setListening] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);
  const before = useRef('');
  const starting = useRef(false);

  const u = useMemo(
    () =>
      understand(text, {
        now: new Date(),
        spaces: Object.values(spaces).map((s) => ({ id: s.id, name: s.name })),
        folders: Object.values(folders).filter((f) => f.completedAt === null).map((f) => ({ id: f.id, title: f.title })),
      }),
    [text, spaces, folders],
  );

  // The mic breathes while it listens.
  const pulse = useSharedValue(0);
  useEffect(() => {
    if (listening && !reduceMotion) pulse.value = withRepeat(withTiming(1, { duration: 700 }), -1, true);
    else {
      cancelAnimation(pulse);
      pulse.value = withTiming(0, { duration: 180 });
    }
  }, [listening, reduceMotion, pulse]);
  const ring = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.12 * pulse.value }], opacity: 0.25 + 0.35 * pulse.value }));
  useEffect(() => () => stopRef.current?.(), []);

  async function mic() {
    haptic('light');
    if (listening) {
      stopRef.current?.();
      return;
    }
    if (!canListen) {
      // Expo Go: the keyboard's own mic does the listening.
      setHint(true);
      input.current?.focus();
      return;
    }
    if (starting.current) return;
    starting.current = true;
    before.current = text ? `${text.trim()} ` : '';
    const stop = await listen(
      (words) => store.setDraft(KEY, before.current + words),
      (error) => {
        setListening(false);
        stopRef.current = null;
        if (error === 'denied') toast(S.tell.micDenied);
      },
    );
    starting.current = false;
    if (stop) {
      stopRef.current = stop;
      setListening(true);
    }
  }

  function doIt() {
    if (u.kind === 'nothing') return;
    stopRef.current?.();
    const spaceCount = Object.keys(store.getState().spaces).length;
    const color = COLORS[spaceCount % COLORS.length].hex;
    if (u.kind === 'space') {
      if (!store.createSpace(u.name, color)) return;
      haptic('success');
      store.setDraft(KEY, '');
      router.back();
      return undoToast(store, S.tell.madeSpace(u.name));
    }
    if (u.kind === 'action') {
      const id = u.folderId;
      let ok = true;
      if (u.action === 'open') {
        store.setDraft(KEY, '');
        return router.replace({ pathname: '/folder/[id]', params: { id } });
      }
      if (u.action === 'pin' || u.action === 'unpin') store.setPinned(id, u.action === 'pin');
      else if (u.action === 'done') ok = store.setDone(id, true);
      else if (u.action === 'space') ok = store.addToSpace([id], u.spaceId);
      if (!ok) return toast(S.tell.nothingDone);
      haptic('success');
      if (u.action === 'done') orbDone.emit();
      store.setDraft(KEY, '');
      router.back();
      return undoToast(store, S.tell.done(u.summary[0]));
    }
    const plan = u.plan;
    const r = store.applyPlan(
      { ...plan, space: plan.space ? ('id' in plan.space ? plan.space : { name: plan.space.name, color }) : undefined },
      S.tell.undoLabel,
    );
    if (!r) return toast(S.tell.nothingDone);
    haptic('success');
    orbDone.emit();
    store.setDraft(KEY, '');
    store.setKv('tell.used', '1');
    router.replace({ pathname: '/folder/[id]', params: { id: r.folderId } });
    undoToast(store, S.tell.done(u.summary.length > 1 ? u.summary.slice(-1)[0] : u.summary[0] ?? ''));
  }

  return (
    <Sheet title={S.tell.title} onDone={() => router.back()}>
      <View style={{ alignItems: 'center', gap: SPACE.s, marginVertical: SPACE.s }}>
        <View style={{ width: 96, height: 96, alignItems: 'center', justifyContent: 'center' }}>
          <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: 96, height: 96, borderRadius: 48, backgroundColor: p.accentBright }, ring]} />
          <Pressable
            accessibilityLabel={listening ? S.tell.stop : S.tell.speak}
            accessibilityHint={canListen ? undefined : S.tell.keyboardHint}
            onPress={() => mic().catch(() => ((starting.current = false), setListening(false)))}
            style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: p.accent, alignItems: 'center', justifyContent: 'center' }}
          >
            <SymbolView name={listening ? 'stop.fill' : 'mic.fill'} size={30} tintColor={p.onAccent} />
          </Pressable>
        </View>
        <Text variant="footnote" color="inkSoft" style={{ textAlign: 'center' }}>
          {listening ? S.tell.listening : hint || !canListen ? S.tell.keyboardHint : S.tell.tapToSpeak}
        </Text>
      </View>

      <TextInput
        ref={input}
        multiline
        value={text}
        onChangeText={(t) => store.setDraft(KEY, t)}
        placeholder={S.tell.placeholder}
        placeholderTextColor={p.inkFaint}
        accessibilityLabel={S.tell.title}
        style={{ ...body, color: p.ink, minHeight: 110, backgroundColor: p.surface, borderRadius: RADIUS.m, padding: SPACE.m, textAlignVertical: 'top' }}
      />

      {!text.trim() ? (
        <View style={{ gap: SPACE.xs }}>
          <Text variant="footnote" color="inkSoft">{S.tell.tryTitle.toUpperCase()}</Text>
          {S.tell.examples.map((ex) => (
            <Pressable key={ex} accessibilityLabel={S.tell.useExample(ex)} haptic="select" onPress={() => store.setDraft(KEY, ex)}>
              <Text variant="callout" color="inkSoft">“{ex}”</Text>
            </Pressable>
          ))}
        </View>
      ) : u.kind === 'nothing' ? (
        <Text variant="callout" color="inkSoft">{S.tell.notYet}</Text>
      ) : (
        <View style={{ backgroundColor: p.surface, borderRadius: RADIUS.m, padding: SPACE.l, gap: SPACE.xs }} accessible accessibilityLabel={`${S.tell.willDo}. ${u.summary.join('. ')}`}>
          <Text variant="footnote" color="inkSoft">{S.tell.willDo.toUpperCase()}</Text>
          {u.summary.map((line, i) => (
            <Text key={i} variant={i === u.summary.length - 1 ? 'headline' : 'callout'}>{line}</Text>
          ))}
        </View>
      )}

      <Pressable
        accessibilityLabel={S.tell.doIt}
        accessibilityState={{ disabled: u.kind === 'nothing' }}
        disabled={u.kind === 'nothing'}
        haptic="light"
        onPress={doIt}
        style={{ backgroundColor: u.kind === 'nothing' ? p.surfaceSunken : p.accent, borderRadius: RADIUS.m, alignItems: 'center', minHeight: 50 }}
      >
        <Text variant="headline" color={u.kind === 'nothing' ? 'inkFaint' : 'onAccent'}>{S.tell.doIt}</Text>
      </Pressable>
    </Sheet>
  );
}
