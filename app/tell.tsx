/**
 * Tell Budge (the mic at the top of Home): a conversation. Budge asks what it should do; you type it — or tap the mic
 * in the message box and say it — and send. Budge answers with what it understood, in plain words, before anything
 * happens: "Do it" makes all of it in one step (one Undo). Understanding is rules on the phone
 * (src/logic/voice/understand.ts); nothing is sent anywhere. The message box and the sent messages are drafts, so
 * closing the page (or the app) loses nothing.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, ScrollView, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';
import { useStore, useStoreState } from '../src/data/StoreProvider';
import { understand, type Understood } from '../src/logic/voice/understand';
import { orbDone } from '../src/logic/orb/mood';
import { canListen, listen } from '../src/voice/speech';
import { COLORS, Pressable, Text, ToastHost, toast, undoToast, useTextStyle, useTheme } from '../src/ui';
import { haptic } from '../src/design/haptics';
import { useMotion } from '../src/design/useMotion';
import { PAGE_MARGIN, RADIUS, SPACE } from '../src/design/space';
import { S } from '../src/strings';

const KEY = 'tell';
/** The messages already sent, oldest first (JSON). Cleared once Budge does it. */
const THREAD = 'tell.thread';

function readThread(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((m): m is string => typeof m === 'string') : [];
  } catch {
    return [];
  }
}

export default function Tell() {
  const store = useStore();
  const router = useRouter();
  const { p } = useTheme();
  const { reduceMotion } = useMotion();
  const insets = useSafeAreaInsets();
  const body = useTextStyle('body');
  const text = useStoreState((s) => s.drafts[KEY] ?? '');
  const threadRaw = useStoreState((s) => s.drafts[THREAD]);
  const thread = useMemo(() => readThread(threadRaw), [threadRaw]);
  const spaces = useStoreState((s) => s.spaces);
  const folders = useStoreState((s) => s.folders);
  const input = useRef<TextInput>(null);
  const scroll = useRef<ScrollView>(null);
  // From Siri / Shortcuts or any link: budge2://tell?say=… arrives already written (nothing happens until it's sent).
  const { say } = useLocalSearchParams<{ say?: string }>();
  useEffect(() => {
    if (typeof say === 'string' && say.trim()) store.setDraft(KEY, say.trim().slice(0, 2000));
  }, [say, store]);
  const [hint, setHint] = useState(false);
  const [listening, setListening] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);
  const before = useRef('');
  const starting = useRef(false);

  // Each sent message gets Budge's answer; only the latest one can be done.
  const replies = useMemo(() => {
    const ctx = {
      now: new Date(),
      spaces: Object.values(spaces).map((s) => ({ id: s.id, name: s.name })),
      folders: Object.values(folders).filter((f) => f.completedAt === null).map((f) => ({ id: f.id, title: f.title })),
    };
    return thread.map((m) => understand(m, ctx));
  }, [thread, spaces, folders]);
  const latest: Understood | undefined = replies[replies.length - 1];

  // The message box sits on the keyboard. The page is a sheet (not the whole screen), so the lift is how far the
  // keyboard overlaps this page in the window, not the keyboard's height; it moves with the keyboard's own timing.
  const root = useRef<View>(null);
  const keyboard = useSharedValue(0);
  useEffect(() => {
    const move = (screenY: number, duration: number) =>
      root.current?.measureInWindow((_x, y, _w, h) => {
        keyboard.value = withTiming(Math.max(0, y + h - screenY), { duration: reduceMotion ? 0 : duration || 250 });
      });
    const change = Keyboard.addListener('keyboardWillChangeFrame', (e) => move(e.endCoordinates.screenY, e.duration));
    const hide = Keyboard.addListener('keyboardWillHide', (e) => {
      keyboard.value = withTiming(0, { duration: reduceMotion ? 0 : e.duration || 250 });
    });
    return () => (change.remove(), hide.remove());
  }, [keyboard, reduceMotion]);
  const lift = useAnimatedStyle(() => ({ paddingBottom: Math.max(keyboard.value, insets.bottom) + SPACE.s }));

  // The mic breathes while it listens.
  const pulse = useSharedValue(0);
  useEffect(() => {
    if (listening && !reduceMotion) pulse.value = withRepeat(withTiming(1, { duration: 700 }), -1, true);
    else {
      cancelAnimation(pulse);
      pulse.value = withTiming(0, { duration: 180 });
    }
  }, [listening, reduceMotion, pulse]);
  const ring = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.35 * pulse.value }], opacity: 0.35 * pulse.value }));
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

  function send(words = text) {
    const said = words.trim();
    if (!said) return;
    stopRef.current?.();
    setHint(false);
    store.setDraft(THREAD, JSON.stringify([...thread, said.slice(0, 2000)]));
    if (words === text) store.setDraft(KEY, '');
  }

  function startOver() {
    const was = threadRaw;
    if (!was) return;
    stopRef.current?.();
    store.clearDraft(THREAD);
    toast(S.tell.startedOver, { label: S.undo, onPress: () => store.setDraft(THREAD, was) });
  }

  function finish() {
    store.clearDraft(THREAD);
    store.setDraft(KEY, '');
  }

  function doIt(u: Understood) {
    if (u.kind === 'nothing') return;
    stopRef.current?.();
    const spaceCount = Object.keys(store.getState().spaces).length;
    const color = COLORS[spaceCount % COLORS.length].hex;
    if (u.kind === 'space') {
      if (!store.createSpace(u.name, color)) return;
      haptic('success');
      finish();
      router.back();
      return undoToast(store, S.tell.madeSpace(u.name));
    }
    if (u.kind === 'action') {
      const id = u.folderId;
      let ok = true;
      if (u.action === 'open') {
        finish();
        return router.replace({ pathname: '/folder/[id]', params: { id } });
      }
      if (u.action === 'pin' || u.action === 'unpin') store.setPinned(id, u.action === 'pin');
      else if (u.action === 'done') ok = store.setDone(id, true);
      else if (u.action === 'space') ok = store.addToSpace([id], u.spaceId);
      if (!ok) return toast(S.tell.nothingDone);
      haptic('success');
      if (u.action === 'done') orbDone.emit();
      finish();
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
    finish();
    store.setKv('tell.used', '1');
    router.replace({ pathname: '/folder/[id]', params: { id: r.folderId } });
    undoToast(store, S.tell.done(u.summary.length > 1 ? u.summary.slice(-1)[0] : u.summary[0] ?? ''));
  }

  const bubble = { borderRadius: RADIUS.l, paddingHorizontal: SPACE.l, paddingVertical: SPACE.m, maxWidth: '86%' } as const;
  const hasText = !!text.trim();

  function budgeSays(u: Understood, last: boolean) {
    if (u.kind === 'nothing') {
      return (
        <View style={[bubble, { alignSelf: 'flex-start', backgroundColor: p.surface }]}>
          <Text variant="body">{S.tell.notYet}</Text>
        </View>
      );
    }
    return (
      <View
        style={[bubble, { alignSelf: 'flex-start', backgroundColor: p.surface, gap: SPACE.xs, opacity: last ? 1 : 0.6 }]}
        accessible={!last}
        accessibilityLabel={`${S.tell.willDo}. ${u.summary.join('. ')}`}
      >
        <Text variant="footnote" color="inkSoft">{S.tell.willDo.toUpperCase()}</Text>
        {u.summary.map((line, i) => (
          <Text key={i} variant={i === u.summary.length - 1 ? 'headline' : 'callout'}>{line}</Text>
        ))}
        {last ? (
          <Pressable
            accessibilityLabel={`${S.tell.doIt}: ${u.summary.join('. ')}`}
            haptic="light"
            onPress={() => doIt(u)}
            style={{ marginTop: SPACE.s, backgroundColor: p.accent, borderRadius: RADIUS.m, alignItems: 'center', justifyContent: 'center', minHeight: 44 }}
          >
            <Text variant="headline" color="onAccent">{S.tell.doIt}</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <View ref={root} style={{ flex: 1, backgroundColor: p.ground }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: PAGE_MARGIN, paddingTop: SPACE.l, paddingBottom: SPACE.s }}>
        <Text variant="title2" accessibilityRole="header" style={{ flexShrink: 1 }}>{S.tell.title}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.m }}>
          {thread.length ? (
            <Pressable accessibilityLabel={S.tell.startOver} haptic="light" onPress={startOver} style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
              <SymbolView name="square.and.pencil" size={22} tintColor={p.accentBright} />
            </Pressable>
          ) : null}
          <Pressable accessibilityLabel={S.done} haptic="light" onPress={() => router.back()} style={{ paddingHorizontal: SPACE.s, minHeight: 44, justifyContent: 'center' }}>
            <Text variant="headline" color="accentBright">{S.done}</Text>
          </Pressable>
        </View>
      </View>

      <ScrollView
        ref={scroll}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: PAGE_MARGIN, paddingVertical: SPACE.m, gap: SPACE.m }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: !reduceMotion })}
      >
        <View style={[bubble, { alignSelf: 'flex-start', backgroundColor: p.surface }]}>
          <Text variant="body">{S.tell.greeting}</Text>
        </View>
        {!thread.length ? (
          <View style={{ gap: SPACE.xs, alignItems: 'flex-start' }}>
            <Text variant="footnote" color="inkSoft" style={{ marginTop: SPACE.s }}>{S.tell.tryTitle.toUpperCase()}</Text>
            {S.tell.examples.map((ex) => (
              <Pressable
                key={ex}
                accessibilityLabel={S.tell.useExample(ex)}
                haptic="select"
                onPress={() => send(ex)}
                style={{ borderWidth: 1, borderColor: p.surfaceSunken, borderRadius: RADIUS.l, paddingHorizontal: SPACE.m, paddingVertical: SPACE.s, maxWidth: '92%', minHeight: 44, justifyContent: 'center' }}
              >
                <Text variant="callout" color="inkSoft">{ex}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {thread.map((m, i) => (
          <View key={i} style={{ gap: SPACE.m }}>
            <View style={[bubble, { alignSelf: 'flex-end', backgroundColor: p.accent }]} accessible accessibilityLabel={S.tell.youSaid(m)}>
              <Text variant="body" color="onAccent">{m}</Text>
            </View>
            {budgeSays(replies[i], i === thread.length - 1)}
          </View>
        ))}
      </ScrollView>

      <Animated.View style={[{ paddingHorizontal: PAGE_MARGIN, paddingTop: SPACE.s, gap: SPACE.xs }, lift]}>
        {listening || hint ? (
          <Text variant="footnote" color="inkSoft" style={{ textAlign: 'center' }}>
            {listening ? S.tell.listening : S.tell.keyboardHint}
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: SPACE.xs, backgroundColor: p.surface, borderRadius: 24, paddingLeft: SPACE.l, paddingRight: SPACE.xs, paddingVertical: SPACE.xs }}>
          <TextInput
            ref={input}
            multiline
            value={text}
            onChangeText={(t) => store.setDraft(KEY, t)}
            placeholder={latest && latest.kind === 'nothing' ? S.tell.addMore : S.tell.placeholder}
            placeholderTextColor={p.inkFaint}
            accessibilityLabel={S.tell.message}
            style={{ ...body, flex: 1, color: p.ink, maxHeight: 140, paddingTop: SPACE.s, paddingBottom: SPACE.s }}
          />
          <View style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: 36, height: 36, borderRadius: 18, backgroundColor: p.accentBright }, ring]} />
            <Pressable
              accessibilityLabel={listening ? S.tell.stop : S.tell.speak}
              accessibilityHint={canListen ? undefined : S.tell.keyboardHint}
              onPress={() => mic().catch(() => ((starting.current = false), setListening(false)))}
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
            >
              <SymbolView name={listening ? 'stop.circle.fill' : 'mic'} size={listening ? 30 : 22} tintColor={listening ? p.accentBright : p.inkSoft} />
            </Pressable>
          </View>
          {hasText ? (
            <Pressable accessibilityLabel={S.tell.send} haptic="light" onPress={() => send()} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <SymbolView name="arrow.up.circle.fill" size={32} tintColor={p.accent} />
            </Pressable>
          ) : null}
        </View>
      </Animated.View>
      <ToastHost />
    </View>
  );
}
