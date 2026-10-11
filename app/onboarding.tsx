/**
 * The introduction — learn Budge by doing it (founder, 2026-10-10). Six short steps, every one skippable,
 * and what you make is real: 1. Hello  2. Your first idea  3. Give it a home (Spaces)  4. Meet the orb
 * (tap, then slide to Today)  5. Check in (a practice point, not saved)  6. Your day (+ touches, only
 * when the first idea had a time). Then the board, your folder in its Space. Replayable from Settings.
 */
import { useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, TextInput, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { SymbolView } from 'expo-symbols';
import { useStore } from '../src/data/StoreProvider';
import { parseCapture } from '../src/logic/capture/parse';
import { profileFrom } from '../src/logic/today/adapter';
import { formatMinute } from '../src/logic/services/time';
import { introSteps, SPACE_SUGGESTIONS } from '../src/logic/app/intro';
import { MENU } from '../src/logic/orb/menu';
import { pageUnder, placeOrbFan } from '../src/logic/orb/fanMenu';
import type { PlannerBlock } from '../src/logic/today/week';
import { ParsedPreview } from '../src/capture/ParsedPreview';
import { Orb } from '../src/orb/Orb';
import { FanLayer } from '../src/today/FanLayer';
import { PointRow } from '../src/today/PointRow';
import { StepperRow, Group } from '../src/settings/parts';
import { APP_VERSION } from '../src/settings/whatsNew';
import { ask } from '../src/touches/scheduler';
import { Chip, Pressable, Text, useTextStyle, useTheme } from '../src/ui';
import { haptic } from '../src/design/haptics';
import { PAGE_MARGIN, RADIUS, SPACE } from '../src/design/space';
import { S } from '../src/strings';

const ORB = 120;

function Dots({ at, of }: { at: number; of: number }) {
  const { p } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 6, justifyContent: 'center' }} accessibilityLabel={S.a11y.step(at + 1, of)}>
      {Array.from({ length: of }, (_, i) => (
        <View key={i} style={{ width: i === at ? 18 : 6, height: 6, borderRadius: 3, backgroundColor: i === at ? p.ink : p.line }} />
      ))}
    </View>
  );
}

/** Step 4: the real orb's fan, in miniature. Tap the orb, then tap or slide to Today. */
function OrbLesson({ onDone }: { onDone: () => void }) {
  const { p } = useTheme();
  const { width } = useWindowDimensions();
  const box = { w: width - PAGE_MARGIN * 2, h: 320 };
  const centre = { x: box.w / 2, y: box.h - ORB / 2 - 10 };
  const spots = placeOrbFan(centre, ORB * 0.7, { w: box.w, h: box.h, insets: { top: 0, right: 0, bottom: 0, left: 0 } }, MENU.length);
  const [open, setOpen] = useState(false);
  const [lit, setLit] = useState(-1);
  const litRef = useRef(-1);
  const todayIndex = MENU.findIndex((m) => m.id === 'today');
  const landed = () => {
    haptic('success');
    onDone();
  };
  const slide = Gesture.Pan()
    .runOnJS(true)
    .onStart(() => {
      if (!open) haptic('light');
      setOpen(true);
    })
    .onUpdate((e) => {
      const i = pageUnder({ x: e.x, y: e.y }, spots);
      if (i !== litRef.current) {
        litRef.current = i;
        setLit(i);
        if (i >= 0) haptic('select');
      }
    })
    .onEnd(() => {
      if (litRef.current === todayIndex) landed();
      litRef.current = -1;
      setLit(-1);
    });
  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd(() => {
      haptic('light');
      setOpen((o) => !o);
    });

  return (
    <View style={{ gap: SPACE.m }}>
      <Text variant="title" accessibilityRole="header">Meet the orb</Text>
      <Text color="inkSoft">{open ? 'Your pages, around it. Now go to Today — tap it, or slide your finger onto it.' : 'It sits at the bottom of every screen. Tap it.'}</Text>
      <GestureDetector gesture={Gesture.Exclusive(slide, tap)}>
        <View style={{ width: box.w, height: box.h }} accessible accessibilityLabel={open ? 'The orb, with your pages around it' : 'The orb. Tap it.'}>
          {open
            ? MENU.map((m, i) => (
                <Pressable
                  key={m.id}
                  accessibilityLabel={m.label}
                  onPress={() => (i === todayIndex ? landed() : haptic('select'))}
                  style={{ position: 'absolute', left: spots[i].x - 34, top: spots[i].y - 24, width: 68, alignItems: 'center' }}
                >
                  <View
                    style={{
                      width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
                      backgroundColor: i === lit ? p.surfaceSunken : 'transparent',
                    }}
                  >
                    <SymbolView name={m.symbol as never} size={24} tintColor={i === todayIndex ? p.accentBright : p.ink} />
                  </View>
                  <Text variant="caption" color={i === todayIndex ? 'accentBright' : 'inkSoft'}>{m.label}</Text>
                </Pressable>
              ))
            : null}
          <View pointerEvents="none" style={{ position: 'absolute', left: centre.x - ORB / 2, top: centre.y - ORB / 2 }}>
            <Orb size={ORB} center={{ x: 0, y: 0 }} calm={false} interactive={false} />
          </View>
        </View>
      </GestureDetector>
      <Text variant="footnote" color="inkSoft">Hold the orb and let go anytime to catch a thought. Hold and move it to put it somewhere else.</Text>
    </View>
  );
}

/** Step 5: a practice point (not saved) — tap for the fan, or swipe right. */
function CheckinLesson({ title, onDone }: { title: string; onDone: () => void }) {
  const [status, setStatus] = useState<'pending' | 'done' | 'missed'>('pending');
  const block = useMemo<PlannerBlock>(
    () => ({
      id: 'practice', title, startMinute: 540, endMinute: 600, time: 'A practice point', leaveBy: null,
      status, color: 'budge', actionable: true, postpone: status === 'pending' ? 'tomorrow' : null, recovery: [],
    }),
    [title, status],
  );
  const onPick = useMemo(
    () => (_b: PlannerBlock, id: string) => {
      setStatus(id === 'done' ? 'done' : 'missed');
      haptic(id === 'done' ? 'success' : 'light');
    },
    [],
  );
  return (
    <View style={{ gap: SPACE.m }}>
      <Text variant="title" accessibilityRole="header">Check in</Text>
      <Text color="inkSoft">On Today, each thing you've planned is a point. Tap it to check in — or swipe it right for done.</Text>
      <PointRow block={block} why={null} onPick={onPick} />
      {status !== 'pending' ? (
        <>
          <Text>That's all Budge keeps: what happened. No scores, no streaks — and "Not today" is a decision, not a miss.</Text>
          <Pressable accessibilityLabel={S.a11y.next} onPress={onDone} style={{ alignSelf: 'flex-start' }}>
            <Text variant="headline" color="accentBright">Next</Text>
          </Pressable>
        </>
      ) : null}
    </View>
  );
}

function Intro() {
  const store = useStore();
  const router = useRouter();
  const { p } = useTheme();
  const insets = useSafeAreaInsets();
  const big = useTextStyle('title2');
  const [i, setI] = useState(0);
  const [text, setText] = useState('');
  const [folderId, setFolderId] = useState<string | null>(null);
  const [folderTitle, setFolderTitle] = useState('');
  const [hasTime, setHasTime] = useState(false);
  const [spaceId, setSpaceId] = useState<string | null>(null);
  const [spaceName, setSpaceName] = useState('');
  const [profile, setProfile] = useState(() => profileFrom(store.getState().kv));
  const parsed = useMemo(() => parseCapture(text, new Date(), []), [text]);
  const steps = introSteps({ firstHasTime: hasTime });
  const step = steps[Math.min(i, steps.length - 1)];

  const finish = () => {
    store.setKv('profile.v1', JSON.stringify(profile));
    store.setKv('onboarded', '1');
    store.setKv('whatsnew.seen', APP_VERSION);
    if (spaceId) store.setKv('home.space', spaceId);
    haptic('success');
    // First launch or a replay from Settings: either way, back to Home with nothing stacked behind it.
    router.dismissTo('/');
  };
  const next = () => (i < steps.length - 1 ? (haptic('light'), setI(i + 1)) : finish());

  const makeIdea = () => {
    const title = parsed.title || text.trim();
    if (!title) return;
    const f = store.captureFolder({ title, spaceIds: [], schedule: parsed.schedule });
    if (f) {
      setFolderId(f.id);
      setFolderTitle(title);
      setHasTime(parsed.schedule?.startMinute != null);
    }
    next();
  };
  const makeSpace = (name: string, color: string) => {
    const n = name.trim();
    if (!n) return;
    const existing = Object.values(store.getState().spaces).find((s) => s.name.toLowerCase() === n.toLowerCase());
    const sp = existing ?? store.createSpace(n, color);
    if (sp) {
      setSpaceId(sp.id);
      if (folderId) store.setFolderSpaces(folderId, [sp.id]);
    }
    next();
  };
  const shift = (field: 'wakeMinute' | 'sleepStartMinute', d: number) => {
    const v = (profile[field] + d + 1440) % 1440;
    const nextP = { ...profile, [field]: v };
    const gap = (nextP.sleepStartMinute - nextP.wakeMinute + 1440) % 1440;
    if (gap < 60 || gap > 1380) return haptic('warning');
    if (field === 'wakeMinute') nextP.briefMinute = (v + 30) % 1440;
    setProfile(nextP);
  };

  const primary = (label: string, onPress: () => void, disabled = false) => (
    <Pressable
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={{ backgroundColor: disabled ? p.surfaceSunken : p.accent, borderRadius: RADIUS.m, alignItems: 'center', minHeight: 52 }}
    >
      <Text variant="headline" color={disabled ? 'inkFaint' : 'onAccent'}>{label}</Text>
    </Pressable>
  );

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: p.ground, paddingTop: insets.top + SPACE.l, paddingBottom: insets.bottom + SPACE.l, paddingHorizontal: PAGE_MARGIN }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Dots at={i} of={steps.length} />
        <Pressable accessibilityLabel={step === 'hello' ? 'Skip the introduction' : 'Skip this step'} onPress={step === 'hello' ? finish : next}>
          <Text variant="headline" color="inkSoft">Skip</Text>
        </Pressable>
      </View>

      <View style={{ flex: 1, justifyContent: 'center', gap: SPACE.l }}>
        {step === 'hello' ? (
          <>
            <View style={{ alignItems: 'center', marginBottom: SPACE.l }}>
              <Orb size={140} center={{ x: 0, y: 0 }} calm={false} interactive={false} />
            </View>
            <Text variant="largeTitle" accessibilityRole="header">Hi. I'm Budge.</Text>
            <Text>I keep your ideas in folders and lay your day out, so the things you mean to do get done.</Text>
            <Text color="inkSoft">No account. Nothing leaves this phone. No streaks, no scores — and I only speak up when there's something worth saying. Let's set you up by doing it.</Text>
          </>
        ) : step === 'idea' ? (
          <>
            <Text variant="title" accessibilityRole="header">What's one thing on your mind?</Text>
            <Text color="inkSoft">Each idea gets a folder. Add a time and Budge plans it — try "gym mon 7am".</Text>
            <TextInput
              autoFocus
              value={text}
              onChangeText={setText}
              placeholder="e.g. gym every mon and wed 7am"
              placeholderTextColor={p.inkFaint}
              multiline
              submitBehavior="submit"
              returnKeyType="done"
              onSubmitEditing={makeIdea}
              accessibilityLabel={S.a11y.firstIdea}
              style={{ ...big, color: p.ink, minHeight: 64, backgroundColor: p.surface, borderRadius: RADIUS.m, padding: SPACE.m }}
            />
            <ParsedPreview schedule={parsed.schedule} spaces={[]} />
          </>
        ) : step === 'space' ? (
          <>
            <Text variant="title" accessibilityRole="header">Give it a home</Text>
            <Text color="inkSoft">Spaces are pages of their own — Work, Home, the gym. A folder can live in several. Home still shows everything.</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s }}>
              {SPACE_SUGGESTIONS.map((s) => (
                <Chip key={s.name} label={s.name} color={s.color} onPress={() => makeSpace(s.name, s.color)} />
              ))}
            </View>
            <TextInput
              value={spaceName}
              onChangeText={setSpaceName}
              placeholder="Or name your own"
              placeholderTextColor={p.inkFaint}
              returnKeyType="done"
              onSubmitEditing={() => makeSpace(spaceName, SPACE_SUGGESTIONS[0].color)}
              accessibilityLabel={S.a11y.nameSpace}
              style={{ ...big, color: p.ink, minHeight: 52, backgroundColor: p.surface, borderRadius: RADIUS.m, paddingHorizontal: SPACE.m }}
            />
          </>
        ) : step === 'orb' ? (
          <OrbLesson onDone={next} />
        ) : step === 'checkin' ? (
          <CheckinLesson title={folderTitle || 'Your first thing'} onDone={next} />
        ) : (
          <>
            <Text variant="title" accessibilityRole="header">Your day</Text>
            <Text color="inkSoft">So I never speak up before you're awake or after you're in bed.</Text>
            <Group title="Your day">
              <StepperRow first label="Wake" value={formatMinute(profile.wakeMinute)} onMinus={() => shift('wakeMinute', -30)} onPlus={() => shift('wakeMinute', 30)} />
              <StepperRow label="Bedtime" value={formatMinute(profile.sleepStartMinute)} onMinus={() => shift('sleepStartMinute', -30)} onPlus={() => shift('sleepStartMinute', 30)} />
            </Group>
            {step === 'day+touches' ? (
              <View style={{ gap: SPACE.s }}>
                <Text variant="headline">Want a heads-up for "{folderTitle}"?</Text>
                <Text color="inkSoft">A short brief on mornings with something on, and a nudge before you need to leave. Nothing on the other days.</Text>
                <View style={{ flexDirection: 'row', gap: SPACE.m }}>
                  <Pressable
                    accessibilityLabel={S.a11y.yesPlease}
                    onPress={async () => {
                      try {
                        store.setKv('touches.asked', (await ask()) ? 'granted' : 'denied');
                      } catch {
                        store.setKv('touches.asked', 'denied');
                      }
                    }}
                    style={{ backgroundColor: p.surface, borderRadius: RADIUS.m, paddingHorizontal: SPACE.l }}
                  >
                    <Text variant="headline" color="accentBright">Yes, please</Text>
                  </Pressable>
                  <Pressable accessibilityLabel={S.a11y.notNow} onPress={() => store.setKv('touches.asked', 'later')} style={{ paddingHorizontal: SPACE.m }}>
                    <Text variant="headline" color="inkSoft">Not now</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </>
        )}
      </View>

      <View style={{ gap: SPACE.l }}>
        {step === 'hello'
          ? primary('Start', next)
          : step === 'idea'
            ? primary('Make it', makeIdea, !text.trim())
            : step === 'day' || step === 'day+touches'
              ? primary('Done', finish)
              : null}
      </View>
    </KeyboardAvoidingView>
  );
}

export default function Onboarding() {
  return (
    <FanLayer>
      <Intro />
    </FanLayer>
  );
}
