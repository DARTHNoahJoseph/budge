/**
 * First run — three short screens, every one skippable, no account:
 * 1. What Budge 2 is and isn't. 2. Your first folder (or a sample). 3. Your day (wake, bedtime). Then the board.
 */
import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from '../src/data/StoreProvider';
import { parseCapture } from '../src/logic/capture/parse';
import { profileFrom } from '../src/logic/today/adapter';
import { formatMinute } from '../src/logic/services/time';
import { ParsedPreview } from '../src/capture/ParsedPreview';
import { Orb } from '../src/orb/Orb';
import { StepperRow, Group } from '../src/settings/parts';
import { APP_VERSION } from '../src/settings/whatsNew';
import { Pressable, Text, useTheme } from '../src/ui';
import { haptic } from '../src/design/haptics';
import { FONTS, TYPE } from '../src/design/type';
import { PAGE_MARGIN, RADIUS, SPACE } from '../src/design/space';

const SAMPLE = {
  title: 'Try Budge 2',
  lines: [
    'Tap the orb: your pages fan out around it.',
    'Hold the orb and let go to catch a thought. "lunch tomorrow 12:30pm" gets a time on its own.',
    'On Today, tap a point to check in — or double-tap for done.',
    'Pull down on Home to search. Delete this folder whenever you like.',
  ],
};

function Dots({ step }: { step: number }) {
  const { p } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 6, justifyContent: 'center' }} accessibilityLabel={`Step ${step + 1} of 3`}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ width: i === step ? 18 : 6, height: 6, borderRadius: 3, backgroundColor: i === step ? p.ink : p.line }} />
      ))}
    </View>
  );
}

export default function Onboarding() {
  const store = useStore();
  const router = useRouter();
  const { p } = useTheme();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState(0);
  const [text, setText] = useState('');
  const [profile, setProfile] = useState(() => profileFrom(store.getState().kv));
  const parsed = useMemo(() => parseCapture(text, new Date(), []), [text]);
  // Moving wake moves the morning brief with it (30 min after waking); wake stays an hour from bedtime.
  const setWake = (d: number) => {
    const wake = (profile.wakeMinute + d + 1440) % 1440;
    const gap = (profile.sleepStartMinute - wake + 1440) % 1440;
    if (gap < 60 || gap > 1380) return haptic('warning');
    setProfile({ ...profile, wakeMinute: wake, briefMinute: (wake + 30) % 1440 });
  };

  const finish = () => {
    store.setKv('profile.v1', JSON.stringify(profile));
    store.setKv('onboarded', '1');
    store.setKv('whatsnew.seen', APP_VERSION);
    haptic('success');
    router.replace('/');
  };
  const next = () => (step < 2 ? (haptic('light'), setStep(step + 1)) : finish());
  const makeIt = () => {
    const title = parsed.title || text.trim();
    if (title) store.captureFolder({ title, spaceIds: [], schedule: parsed.schedule });
    next();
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
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: p.ground, paddingTop: insets.top + SPACE.xl, paddingBottom: insets.bottom + SPACE.l, paddingHorizontal: PAGE_MARGIN }}>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
        <Pressable accessibilityLabel="Skip" onPress={finish}>
          <Text variant="headline" color="inkSoft">Skip</Text>
        </Pressable>
      </View>

      <View style={{ flex: 1, justifyContent: 'center', gap: SPACE.l }}>
        {step === 0 ? (
          <>
            <View style={{ alignItems: 'center', marginBottom: SPACE.xl }}>
              <Orb size={140} center={{ x: 0, y: 0 }} calm={false} interactive={false} />
            </View>
            <Text variant="largeTitle" accessibilityRole="header">Hi. I'm Budge.</Text>
            <Text variant="body">I keep your thoughts in folders and lay your day out, so the things you mean to do get done.</Text>
            <Text variant="body" color="inkSoft">No account. Nothing leaves this phone. No streaks, no scores — and I only speak up when there's something worth saying.</Text>
          </>
        ) : step === 1 ? (
          <>
            <Text variant="title" accessibilityRole="header">What's one thing on your mind?</Text>
            <TextInput
              autoFocus
              value={text}
              onChangeText={setText}
              placeholder="e.g. gym every mon and wed 7am"
              placeholderTextColor={p.inkFaint}
              multiline
              submitBehavior="submit"
              returnKeyType="done"
              onSubmitEditing={() => text.trim() && makeIt()}
              accessibilityLabel="Your first thought"
              style={{ fontFamily: FONTS.ui, fontSize: TYPE.title2.size, lineHeight: TYPE.title2.lineHeight, color: p.ink, minHeight: 64, backgroundColor: p.surface, borderRadius: RADIUS.m, padding: SPACE.m }}
            />
            <ParsedPreview schedule={parsed.schedule} spaces={[]} />
            <Pressable
              accessibilityLabel="Add an example folder instead"
              onPress={() => {
                const f = store.createFolder({ title: SAMPLE.title });
                if (f) {
                  let after: string | undefined;
                  for (const line of SAMPLE.lines) {
                    const b = store.addBlock(f.id, 'text', after);
                    if (b) {
                      store.updateBlock(b.id, { body: line });
                      after = b.id;
                    }
                  }
                }
                next();
              }}
            >
              <Text variant="callout" color="accentBright">Or add an example folder</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Text variant="title" accessibilityRole="header">Your day</Text>
            <Text color="inkSoft">So I never speak up before you're awake or after you're in bed.</Text>
            <Group title="Your day">
              <StepperRow first label="Wake" value={formatMinute(profile.wakeMinute)} onMinus={() => setWake(-30)} onPlus={() => setWake(30)} />
              <StepperRow label="Bedtime" value={formatMinute(profile.sleepStartMinute)} onMinus={() => setProfile({ ...profile, sleepStartMinute: (profile.sleepStartMinute + 1410) % 1440 })} onPlus={() => setProfile({ ...profile, sleepStartMinute: (profile.sleepStartMinute + 30) % 1440 })} />
            </Group>
          </>
        )}
      </View>

      <View style={{ gap: SPACE.l }}>
        <Dots step={step} />
        {step === 0
          ? primary('Start', next)
          : step === 1
            ? primary('Make it', makeIt, !text.trim())
            : primary('Done', finish)}
      </View>
    </KeyboardAvoidingView>
  );
}
