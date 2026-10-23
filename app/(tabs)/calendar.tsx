/**
 * Calendar — Day · Week · Month over the same points. Pinch out to see more (day → week → month), in to
 * see closer. Swipe left/right for the next/previous. The chosen day is shared by all three.
 */
import { useEffect, useMemo } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useStore, useStoreState } from '../../src/data/StoreProvider';
import { toEngine } from '../../src/logic/today/adapter';
import { nextLevel, monthGrid, weekOf, type Level } from '../../src/logic/calendar/geometry';
import { addDays } from '../../src/logic/services/schedules';
import { formatMinute, localDateKey } from '../../src/logic/services/time';
import { blocksByDay, eventBlocks } from '../../src/calendar/data';
import { DayView } from '../../src/calendar/DayView';
import { WeekView } from '../../src/calendar/WeekView';
import { MonthView } from '../../src/calendar/MonthView';
import { useNow } from '../../src/today/useNow';
import { retap } from '../../src/logic/app/retap';
import { usePhoneEvents } from '../../src/calendar/usePhoneEvents';
import { Chip, Text, undoToast } from '../../src/ui';
import { haptic } from '../../src/design/haptics';
import { PAGE_MARGIN, SPACE } from '../../src/design/space';
import { S } from '../../src/strings';

const LEVELS: Level[] = ['day', 'week', 'month'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function shiftMonth(ymd: string, n: number): string {
  const [y, m] = ymd.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

export default function Calendar() {
  const store = useStore();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const now = useNow();
  const today = localDateKey(0, now);
  const nowMinute = now.getHours() * 60 + now.getMinutes();
  const folders = useStoreState((s) => s.folders);
  const schedules = useStoreState((s) => s.schedules);
  const occurrences = useStoreState((s) => s.occurrences);
  const blocks = useStoreState((s) => s.blocks);
  const level = (useStoreState((s) => s.kv['calendar.level']) || 'week') as Level;
  const day = useStoreState((s) => s.kv['calendar.day']) || today;
  const me = useStoreState((s) => s.kv['sync.me'] ?? null);
  const engine = useMemo(() => toEngine({ folders, schedules, occurrences, blocks }, now, me), [folders, schedules, occurrences, blocks, now, me]);

  const grid = useMemo(() => monthGrid(day), [day]);
  const week = useMemo(() => weekOf(day), [day]);
  const byDay = useMemo(() => blocksByDay(engine, grid[0][0], 42), [engine, grid]);
  const phoneEvents = usePhoneEvents(day, 1);

  const setLevel = (l: Level) => l !== level && (haptic('light'), store.setKv('calendar.level', l));
  const setDay = (d: string) => store.setKv('calendar.day', d);
  // Re-tapping Calendar in the orb's fan comes back to today (as iOS Calendar's Today does).
  useEffect(() => retap.on('/calendar', () => {
    if (store.getState().kv['calendar.day'] !== today) haptic('select');
    store.setKv('calendar.day', today);
  }), [store, today]);
  const step = (dir: 1 | -1) => {
    haptic('select');
    setDay(level === 'day' ? addDays(day, dir) : level === 'week' ? addDays(day, 7 * dir) : shiftMonth(day, dir));
  };

  const pinch = Gesture.Pinch()
    .runOnJS(true)
    .onEnd((e) => {
      if (e.scale > 1.2) setLevel(nextLevel(level, 'in'));
      else if (e.scale < 0.83) setLevel(nextLevel(level, 'out'));
    });
  const next = Gesture.Fling().direction(1).runOnJS(true).onEnd(() => step(-1));
  const prev = Gesture.Fling().direction(2).runOnJS(true).onEnd(() => step(1));
  const gestures = Gesture.Simultaneous(pinch, next, prev);

  const [y, m, d] = day.split('-').map(Number);
  const title =
    level === 'month'
      ? `${MONTHS[m - 1]} ${y}`
      : level === 'week'
        ? `${MONTHS[Number(week[0].slice(5, 7)) - 1]} ${Number(week[0].slice(8))} – ${MONTHS[Number(week[6].slice(5, 7)) - 1]} ${Number(week[6].slice(8))}`
        : new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

  const open = (folderId: string) => router.push({ pathname: '/folder/[id]', params: { id: folderId } });
  // The exact day and time travel as data, not as words for the parser to guess (no wrong years).
  const create = (start: number, end: number) => {
    router.push({ pathname: '/capture', params: { date: day, start: String(start), end: String(end) } });
  };
  const inner = width - PAGE_MARGIN * 2;
  // A point's new length is its folder's schedule (every time it comes round), with Undo.
  const resize = (folderId: string, minutes: number, scheduleId?: string) => {
    const all = store.getState().schedules;
    const sc = scheduleId ? all[scheduleId] : Object.values(all).find((x) => x.folderId === folderId);
    if (!sc || sc.startMinute === null) return;
    if (store.updateSchedule(folderId, { durationMinutes: minutes }, sc.id)) {
      haptic('medium');
      undoToast(store, `Now ${formatMinute(sc.startMinute)}–${formatMinute((sc.startMinute + minutes) % 1440)}`);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: PAGE_MARGIN, paddingTop: SPACE.xxxl + SPACE.xl, gap: SPACE.m }}>
        <Text variant="largeTitle" accessibilityRole="header">{S.calendarTitle}</Text>
        <View style={{ flexDirection: 'row', gap: SPACE.s }}>
          {LEVELS.map((l) => (
            <Chip key={l} label={S.calendarLevels[l]} selected={l === level} onPress={() => setLevel(l)} />
          ))}
          {day !== today ? <Chip label="Today" onPress={() => setDay(today)} /> : null}
        </View>
        <Text variant="headline" color="inkSoft">{title}</Text>
      </View>
      <GestureDetector gesture={gestures}>
        <View style={{ flex: 1, paddingHorizontal: PAGE_MARGIN, paddingTop: SPACE.m }}>
          {level === 'day' ? (
            <DayView allDay={(phoneEvents[day] ?? []).filter((e) => e.allDay).map((e) => e.title)} blocks={[...(byDay[day] ?? []), ...eventBlocks(phoneEvents[day] ?? [])]} isToday={day === today} nowMinute={nowMinute} width={inner} onOpen={open} onCreate={day >= today ? create : undefined} onResize={resize} />
          ) : level === 'week' ? (
            <WeekView days={week} byDay={byDay} today={today} selected={day} nowMinute={nowMinute} width={inner} onSelect={setDay} onOpen={open} />
          ) : (
            <MonthView month={day} byDay={byDay} today={today} selected={day} width={inner} onPick={(x) => (setDay(x), setLevel('day'))} />
          )}
        </View>
      </GestureDetector>
    </View>
  );
}
