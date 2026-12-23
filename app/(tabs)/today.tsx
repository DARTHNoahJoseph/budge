/**
 * Today — the day as one agenda. What's on, in the order it happens, with the Updates that need you and a
 * computed word on the shape of the day. Every number is Budge's (the ported engines); every line is
 * rule-written. When nothing's left: "That's the day."
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { newSince, unseenIds, withSeen } from '../../src/logic/today/newUpdates';
import { retap } from '../../src/logic/app/retap';
import { localDateKey } from '../../src/logic/services/time';
import { WeekPeek } from '../../src/today/WeekPeek';
import { formatMinute } from '../../src/logic/services/time';
import { usePhoneEvents } from '../../src/calendar/usePhoneEvents';
import { blocksByDay } from '../../src/calendar/data';
import { Tip } from '../../src/ui';
import { orbDone } from '../../src/logic/orb/mood';
import { DAY_PART, legible, type DayPart } from '../../src/design/semantic';
import { SymbolView } from 'expo-symbols';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore, useStoreState } from '../../src/data/StoreProvider';
import { toEngine, profileFrom } from '../../src/logic/today/adapter';
import type { Follow } from '../../src/logic/sync/follow';
import { todayModel, why } from '../../src/logic/today/model';
import type { PlannerBlock } from '../../src/logic/today/week';
import { ORB_DEFAULT } from '../../src/logic/orb/geometry';
import { FanLayer } from '../../src/today/FanLayer';
import { PointRow } from '../../src/today/PointRow';
import { UpdateSheets } from '../../src/today/UpdateSheets';
import { useNow } from '../../src/today/useNow';
import { AskCard } from '../../src/touches/AskCard';
import { Pressable, Screen, Text, undoToast, useTheme } from '../../src/ui';
import { haptic } from '../../src/design/haptics';
import { RADIUS, SPACE } from '../../src/design/space';
import { S } from '../../src/strings';

/** A part of the day's heading: its own symbol and color (the same everywhere), then the name. */
function PartHeader({ part, label }: { part: DayPart; label: string }) {
  const { p } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.xs }} accessibilityRole="header" accessibilityLabel={label}>
      <SymbolView name={DAY_PART[part].symbol as never} size={13} tintColor={legible(DAY_PART[part].color, p.ground)} />
      <Text variant="footnote" color="inkSoft">{label.toUpperCase()}</Text>
    </View>
  );
}

/** How far down still counts as "at the top" (the Updates in view), in points. */
const TOP_SLACK = 80;

function TodayPage() {
  const store = useStore();
  const router = useRouter();
  const { p } = useTheme();
  const insets = useSafeAreaInsets();
  const now = useNow();
  const folders = useStoreState((s) => s.folders);
  const schedules = useStoreState((s) => s.schedules);
  const occurrences = useStoreState((s) => s.occurrences);
  const blocks = useStoreState((s) => s.blocks);
  const kv = useStoreState((s) => s.kv);
  const dismissed = useMemo(() => {
    try {
      return JSON.parse(kv['updates.dismissed'] ?? '[]') as string[];
    } catch {
      return [];
    }
  }, [kv]);
  const me = useStoreState((s) => s.kv['sync.me'] ?? null);
  const engine = useMemo(() => toEngine({ folders, schedules, occurrences, blocks }, now, me), [folders, schedules, occurrences, blocks, now, me]);
  const m = useMemo(() => todayModel({ engine, profile: profileFrom(kv), now, dismissed }), [engine, kv, now, dismissed]);
  const todayKey = localDateKey(0, now);
  const phoneEvents = usePhoneEvents(todayKey, 1);
  const peekDays = useMemo(() => blocksByDay(engine, todayKey, 7), [engine, todayKey]);
  const travel = useMemo(() => Object.fromEntries(engine.goals.map((g) => [g.id, g.travelMinutes])), [engine]);
  // Updates that arrive while you're here: a quiet pill, never a jump in the page (X's "new posts").
  const seenRaw = kv['updates.seen'];
  const seen = useMemo(() => {
    try {
      return seenRaw ? (JSON.parse(seenRaw) as string[]) : null;
    } catch {
      return null;
    }
  }, [seenRaw]);
  const ids = useMemo(() => m.updates.map((u) => u.id), [m.updates]);
  // What had been seen when you came to Today (a quiet dot marks the rest until you've stepped past them), and whether
  // Today is the page in front — it stays mounted behind the others, and nothing is "seen" from behind.
  const [focused, setFocused] = useState(false);
  const [atOpen, setAtOpen] = useState<string[] | null | undefined>(undefined);
  const [looked, setLooked] = useState<Set<string>>(() => new Set());
  useFocusEffect(
    useCallback(() => {
      try {
        const raw = store.getState().kv['updates.seen'];
        setAtOpen(raw ? (JSON.parse(raw) as string[]) : null);
      } catch {
        setAtOpen(null);
      }
      setLooked(new Set());
      setFocused(true);
      return () => setFocused(false);
    }, [store]),
  );
  const unseen = useMemo(() => unseenIds(atOpen ?? null, ids, looked), [atOpen, ids, looked]);
  const lookedAt = useCallback((id: string) => setLooked((cur) => (cur.has(id) ? cur : new Set(cur).add(id))), []);
  // At the top, the Updates are in view: what's shown is seen. The pill is only for what arrives while scrolled down.
  const [atTop, setAtTop] = useState(true);
  const fresh = atTop ? 0 : newSince(seen, ids);
  useEffect(() => {
    if (!atTop || !focused || atOpen === undefined) return;
    const next = withSeen(seen, ids);
    if (next) store.setKv('updates.seen', JSON.stringify(next));
  }, [atTop, focused, atOpen, seen, ids, store]);
  // Measured as Screen measures it: at rest at the top, y + inset + safe area is 0.
  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => setAtTop(e.nativeEvent.contentOffset.y + e.nativeEvent.contentInset.top + insets.top <= TOP_SLACK),
    [insets.top],
  );
  const showNew = () => {
    haptic('light');
    retap.emit('/today');
    setAtTop(true);
  };
  const goalOf = useCallback((b: PlannerBlock) => m.view.find((v) => v.id === b.id), [m.view]);
  const points = useRef(m.view);
  points.current = m.view;

  const onPick = useCallback(
    // `since`: it was chosen a while after the point was touched.
    (b: PlannerBlock, id: string, since?: Follow) => {
      const point = since ? since.now(b.id) : b.id;
      const sb = points.current.find((v) => v.id === point);
      if (!sb) return;
      const at = new Date();
      let ok = false;
      let msg: string = S.checkedDone;
      if (id === 'done') {
        ok = store.checkIn(sb, 'done', at);
        if (ok) orbDone.emit();
      }
      else if (id === 'missed') {
        ok = store.checkIn(sb, 'missed', at);
        msg = S.notToday;
      } else if (id === 'postpone' && b.postpone) {
        ok = store.checkIn(sb, 'postpone', at, b.postpone, points.current);
        msg = S.movedTo(b.postpone);
      } else if (id.startsWith('recover:')) {
        const opt = id.slice('recover:'.length);
        ok = store.recover(sb, opt, at, points.current);
        msg = opt === 'tomorrow' || opt === 'this-week' ? S.movedTo(opt) : S.letGo;
      }
      if (ok) {
        haptic(id === 'done' ? 'success' : 'light');
        undoToast(store, msg);
      }
    },
    [store],
  );

  const dateLine = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

  return (
    <View style={{ flex: 1 }}>
      <Screen
        retapKey="/today"
        title={S.todayTitle}
        scrollEventThrottle={16}
        onScroll={onScroll}
      >
        <Text variant="subhead" color="inkSoft" style={{ marginTop: -SPACE.m, marginBottom: SPACE.m }}>{dateLine}</Text>
        <WeekPeek
          byDay={peekDays}
          today={todayKey}
          onOpen={(d) => {
            store.setKv('calendar.day', d);
            store.setKv('calendar.level', 'day');
            router.navigate('/calendar');
          }}
        />

        <View style={{ backgroundColor: p.surface, borderRadius: RADIUS.l, padding: SPACE.l, gap: SPACE.xs, marginBottom: SPACE.xl }}>
          {m.summary.facts ? <Text variant="headline">{m.summary.facts}</Text> : null}
          <Text variant="callout" color="inkSoft">{m.summary.note}</Text>
        </View>

        <AskCard />

        {m.updates.length ? (
          <View style={{ marginBottom: SPACE.xl, gap: SPACE.s }}>
            <Text variant="footnote" color="inkSoft">{S.updatesTitle.toUpperCase()}</Text>
            <UpdateSheets
              updates={m.updates}
              unseen={unseen}
              onLooked={lookedAt}
              onDismiss={(id) => store.setKv('updates.dismissed', JSON.stringify([...dismissed, id].slice(-200)))}
            />
          </View>
        ) : null}

        {(phoneEvents[todayKey] ?? []).length ? (
          <View style={{ marginBottom: SPACE.xl, gap: SPACE.xs }} accessible={false}>
            <Text variant="footnote" color="inkSoft" accessibilityRole="header">{S.fromCalendar.toUpperCase()}</Text>
            {phoneEvents[todayKey].map((e) => (
              <View key={e.id} accessible accessibilityLabel={`${e.title}, ${e.allDay ? S.allDay : `${formatMinute(e.startMinute)} to ${formatMinute(e.endMinute % 1440)}`}`} style={{ flexDirection: 'row', gap: SPACE.m, paddingVertical: 2 }}>
                <Text variant="subhead" color="inkFaint" style={{ width: 64 }}>{e.allDay ? S.allDay : formatMinute(e.startMinute)}</Text>
                <Text variant="subhead" color="inkSoft" style={{ flex: 1 }} numberOfLines={1}>{e.title}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {m.sections.map((sec, si) => (
          <View key={sec.id} style={{ marginBottom: SPACE.xl, gap: SPACE.s }}>
            <PartHeader part={sec.id} label={S.sections[sec.id]} />
            {si === m.sections.findIndex((x) => x.blocks.some((b) => b.status === 'pending' && b.actionable)) ? <Tip id="today-swipe" ready /> : null}
            {sec.blocks.map((b) => (
              <PointRow key={b.id} block={b} why={why(b, travel[goalOf(b)?.goalId ?? ''] ?? null)} onPick={onPick} />
            ))}
          </View>
        ))}

        {m.anytime.length ? (
          <View style={{ marginBottom: SPACE.xl, gap: SPACE.s }}>
            <PartHeader part="anytime" label={S.anytime} />
            {m.anytime.map((a) => (
              <Pressable
                key={a.folderId}
                accessibilityLabel={a.title}
                onPress={() => router.push({ pathname: '/folder/[id]', params: { id: a.folderId } })}
                style={{ backgroundColor: p.surface, borderRadius: RADIUS.m, paddingHorizontal: SPACE.l }}
              >
                <Text variant="headline">{a.title}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {m.ended ? (
          <View style={{ alignItems: 'center', paddingVertical: SPACE.xxxl, gap: SPACE.s }}>
            <Text variant="title" accessibilityRole="header">{S.thatsTheDay}</Text>
            <Text variant="callout" color="inkSoft">{S.tomorrowPeek(m.tomorrow.count, m.tomorrow.first)}</Text>
          </View>
        ) : null}
      </Screen>

      {fresh > 0 ? (
        <Pressable
          accessibilityLabel={S.newUpdates(fresh)}
          onPress={showNew}
          style={{ position: 'absolute', top: insets.top + SPACE.s, alignSelf: 'center', backgroundColor: p.accent, borderRadius: RADIUS.l, paddingHorizontal: SPACE.l, minHeight: 36 }}
        >
          <Text variant="subhead" color="onAccent">↑ {S.newUpdates(fresh)}</Text>
        </Pressable>
      ) : null}
      {m.nextUp ? (
        <View
          pointerEvents="none"
          accessible
          accessibilityLabel={`${S.nextUp}: ${m.nextUp.title}, ${m.nextUp.time}${m.nextUp.leaveBy ? `, leave by ${m.nextUp.leaveBy}` : ''}`}
          style={{
            position: 'absolute', left: SPACE.l, right: SPACE.l, bottom: insets.bottom + ORB_DEFAULT + SPACE.s,
            backgroundColor: p.ink, borderRadius: RADIUS.l, paddingHorizontal: SPACE.l, paddingVertical: SPACE.s,
            flexDirection: 'row', alignItems: 'center', gap: SPACE.s,
          }}
        >
          <Text variant="footnote" style={{ color: p.ground, opacity: 0.7 }}>{S.nextUp.toUpperCase()}</Text>
          <Text variant="subhead" numberOfLines={1} style={{ color: p.ground, flex: 1 }}>
            {m.nextUp.title} · {m.nextUp.time}
            {m.nextUp.leaveBy ? ` · leave ${m.nextUp.leaveBy}` : ''}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export default function Today() {
  return (
    <FanLayer>
      <TodayPage />
    </FanLayer>
  );
}
