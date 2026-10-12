/**
 * "Ways to start" on Home while it's sparse (src/logic/board/starters.ts): each card does the thing when tapped.
 * Each goes once done; "Hide these" puts the section away for good.
 */
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useStore, useStoreState } from '../data/StoreProvider';
import { starterCards, type StarterId } from '../logic/board/starters';
import { parseTemplates } from '../logic/folder/templates';
import { CHARACTER } from '../design/palette';
import { legible } from '../design/semantic';
import { CROSSFADE_MS } from '../design/motion';
import { RADIUS, SPACE } from '../design/space';
import { Pressable, Text, toast, useTheme } from '../ui';
import { S } from '../strings';

const LOOK: Record<StarterId, { symbol: string; color: string }> = {
  tell: { symbol: 'mic.fill', color: CHARACTER.budge },
  orb: { symbol: 'hand.tap.fill', color: CHARACTER.hudge },
  space: { symbol: 'square.grid.2x2.fill', color: CHARACTER.workspace },
  template: { symbol: 'doc.on.doc.fill', color: CHARACTER.nudge },
  today: { symbol: 'sun.max.fill', color: CHARACTER.mudge },
  calendar: { symbol: 'calendar', color: CHARACTER.judge },
};

export function StartCards() {
  const store = useStore();
  const router = useRouter();
  const { p } = useTheme();
  const cards = useStoreState((s) => {
    let done: string[] = [];
    try {
      done = JSON.parse(s.kv['starters.done'] ?? '[]');
    } catch {
      done = [];
    }
    return starterCards({
      folders: Object.values(s.folders).filter((f) => f.completedAt === null).length,
      spaces: Object.keys(s.spaces).length,
      timed: Object.values(s.schedules).filter((x) => x.startMinute !== null).length,
      templates: parseTemplates(s.kv['templates.v1']).length,
      calendarOn: s.kv['calendar.events'] === 'on',
      toldBudge: s.kv['tell.used'] === '1',
      hidden: s.kv['starters.hidden'] === '1',
      done: Array.isArray(done) ? done : [],
    })
      .map((c) => c.id)
      .join(',');
  });
  const ids = cards ? (cards.split(',') as StarterId[]) : [];
  if (!ids.length) return null;

  const markDone = (id: StarterId) => {
    let done: string[] = [];
    try {
      done = JSON.parse(store.getState().kv['starters.done'] ?? '[]');
    } catch {
      done = [];
    }
    if (!done.includes(id)) store.setKv('starters.done', JSON.stringify([...done, id]));
  };
  const go: Record<StarterId, () => void> = {
    tell: () => router.push('/tell'),
    orb: () => {
      markDone('orb');
      toast(S.starters.orbToast);
      router.push('/capture');
    },
    space: () => router.push('/spaces'),
    template: () => router.push('/capture'),
    today: () => {
      markDone('today');
      router.navigate('/today');
    },
    calendar: () => router.push('/settings'),
  };

  return (
    <Animated.View entering={FadeIn.duration(CROSSFADE_MS)} exiting={FadeOut.duration(CROSSFADE_MS)} style={{ gap: SPACE.s }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text variant="footnote" color="inkSoft" accessibilityRole="header">{S.starters.title.toUpperCase()}</Text>
        <Pressable accessibilityLabel={S.starters.hide} haptic="light" onPress={() => store.setKv('starters.hidden', '1')}>
          <Text variant="footnote" color="accentBright">{S.starters.hide}</Text>
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s }}>
        {ids.map((id) => (
          <View key={id} style={{ width: '48.5%' }}>
            <Pressable
              accessibilityLabel={`${S.starters.cards[id].title}. ${S.starters.cards[id].body}`}
              haptic="light"
              onPress={go[id]}
              style={{ minHeight: 104, backgroundColor: p.surface, borderRadius: RADIUS.m, padding: SPACE.m, gap: SPACE.xs, justifyContent: 'flex-start' }}
            >
              <SymbolView name={LOOK[id].symbol as never} size={22} tintColor={legible(LOOK[id].color, p.surface)} />
              <Text variant="headline">{S.starters.cards[id].title}</Text>
              <Text variant="footnote" color="inkSoft">{S.starters.cards[id].body}</Text>
            </Pressable>
          </View>
        ))}
      </View>
    </Animated.View>
  );
}
