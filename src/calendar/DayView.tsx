/**
 * The hour planner for one day: hour lines, a now line, points in their folder's color (side by side when
 * they overlap). Tap a point → its folder. Hold an empty time and drag down → a ghost that snaps to 15 min
 * with a tick; let go → capture opens with that day and time already written.
 */
import { useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { HOUR_PT, dayRange, layoutDay, minuteToY, resizedDuration, yToMinute } from '../logic/calendar/geometry';
import { formatMinute } from '../logic/services/time';
import { haptic } from '../design/haptics';
import { RADIUS, SPACE } from '../design/space';
import { Pressable, Text, useTheme } from '../ui';
import type { CalBlock } from './data';
import { useStore } from '../data/StoreProvider';
import type { Follow } from '../logic/sync/follow';
import { S } from '../strings';

const GUTTER = 52;

export function DayView({
  blocks, isToday, nowMinute, width, onOpen, onCreate, onResize, allDay = [],
}: {
  /** All-day events from the phone's calendar: a quiet strip above the hours (read-only). */ allDay?: string[];
  blocks: CalBlock[]; isToday: boolean; nowMinute: number; width: number;
  onOpen: (folderId: string) => void; /** Absent on days already past: nothing new starts there. */ onCreate?: (start: number, end: number) => void;
  /** Drag a point's bottom edge to change how long it is (its own schedule). */ onResize?: (folderId: string, minutes: number, scheduleId?: string) => void;
}) {
  const store = useStore();
  const { p } = useTheme();
  const range = dayRange(blocks);
  const laid = layoutDay(blocks, range);
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const height = minuteToY(range.end, range);
  const lane = width - GUTTER - SPACE.s;
  const [ghost, setGhost] = useState<{ start: number; end: number } | null>(null);
  const startRef = useRef(0);
  const lastRef = useRef(0);
  const [resizing, setResizing] = useState<{ id: string; minutes: number } | null>(null);
  const lastLen = useRef(0);
  // Whose edge is held: that version of the idea, whatever ids a pull gives it meanwhile.
  const holding = useRef<Follow | null>(null);

  const create = Gesture.Pan()
    .enabled(!!onCreate)
    .activateAfterLongPress(300)
    .runOnJS(true)
    .onStart((e) => {
      const s = yToMinute(e.y, range);
      startRef.current = s;
      lastRef.current = s + 30;
      haptic('light');
      setGhost({ start: s, end: s + 30 });
    })
    .onUpdate((e) => {
      const end = Math.max(startRef.current + 15, yToMinute(e.y, range));
      if (end !== lastRef.current) {
        lastRef.current = end;
        haptic('select');
        setGhost({ start: startRef.current, end });
      }
    })
    .onEnd(() => {
      onCreate?.(startRef.current, lastRef.current);
    })
    .onFinalize(() => setGhost(null));

  const hours = [];
  for (let m = range.start; m <= range.end; m += 60) hours.push(m);

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 160 }}>
      {allDay.length ? (
        <View accessible accessibilityLabel={`${S.allDay}: ${allDay.join(', ')}, ${S.fromCalendar}`} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.xs, marginLeft: GUTTER, marginBottom: SPACE.s }}>
          {allDay.map((t, i) => (
            <View key={i} style={{ backgroundColor: p.surfaceSunken, borderLeftWidth: 3, borderLeftColor: p.inkFaint, borderRadius: RADIUS.s - 4, paddingHorizontal: SPACE.s, paddingVertical: 2 }}>
              <Text variant="footnote" color="inkSoft" numberOfLines={1}>{t}</Text>
            </View>
          ))}
        </View>
      ) : null}
      <GestureDetector gesture={create}>
        <View style={{ height: height + SPACE.l }} accessible={false}>
          {hours.map((m) => (
            <View key={m} style={{ position: 'absolute', top: minuteToY(m, range), left: 0, right: 0, flexDirection: 'row', alignItems: 'center' }}>
              <Text variant="caption" color="inkFaint" style={{ width: GUTTER - SPACE.s, textAlign: 'right', marginTop: -16 }}>
                {m < 1440 ? formatMinute(m) : ''}
              </Text>
              <View style={{ flex: 1, height: 0.5, backgroundColor: p.line, marginLeft: SPACE.s }} />
            </View>
          ))}
          {laid.map((o) => {
            const b = byId.get(o.id)!;
            const w = lane / o.columns;
            const len = resizing?.id === o.id ? resizing.minutes : b.endMinute - b.startMinute;
            const height = resizing?.id === o.id ? Math.max(22, minuteToY(b.startMinute + len, range) - o.top) : o.height;
            // Hold first (as every drag in Budge 2): a scroll or a swipe to the next day that starts on the edge never resizes.
            const edge = Gesture.Pan()
              .activateAfterLongPress(200)
              .runOnJS(true)
              .onStart(() => {
                lastLen.current = b.endMinute - b.startMinute;
                holding.current = store.follow();
                haptic('light');
              })
              .onUpdate((e) => {
                const m = resizedDuration(b.startMinute, b.endMinute - b.startMinute, e.translationY, range);
                if (m !== lastLen.current) {
                  lastLen.current = m;
                  haptic('select');
                }
                setResizing({ id: o.id, minutes: m });
              })
              .onEnd((_e, ok) => {
                setResizing(null);
                const [f, time] = [b.folderId, b.scheduleId].map((id) => id && holding.current?.now(id));
                if (ok && f && (time || !b.scheduleId) && lastLen.current !== b.endMinute - b.startMinute) onResize?.(f, lastLen.current, time || undefined);
              });
            return (
              <Pressable
                key={o.id}
                accessibilityLabel={`${b.title}, ${formatMinute(b.startMinute)} to ${formatMinute(b.endMinute % 1440)}${b.external ? `, ${S.fromCalendar}` : ''}`}
                disabled={b.external}
                onPress={() => !b.external && onOpen(b.folderId)}
                style={{
                  position: 'absolute', top: o.top, height, left: GUTTER + SPACE.s + o.column * w, width: w - 2,
                  minHeight: 0, justifyContent: 'flex-start',
                }}
              >
                <View
                  style={
                    b.external
                      ? { flex: 1, borderRadius: RADIUS.s - 4, backgroundColor: p.surfaceSunken, borderLeftWidth: 3, borderLeftColor: p.inkFaint, paddingHorizontal: SPACE.s, paddingVertical: 2 }
                      : { flex: 1, borderRadius: RADIUS.s - 4, backgroundColor: b.color, opacity: b.done ? 0.45 : 0.9, paddingHorizontal: SPACE.s, paddingVertical: 2 }
                  }
                >
                  <Text variant="footnote" numberOfLines={height > 40 ? 2 : 1} style={{ color: b.external ? p.inkSoft : '#FFFFFF' }}>{b.title}</Text>
                  {b.folderTitle && height > 40 ? <Text variant="caption" numberOfLines={1} style={{ color: '#FFFFFF', opacity: 0.85 }}>{b.folderTitle}</Text> : null}
                  {resizing?.id === o.id ? <Text variant="caption" style={{ color: '#FFFFFF' }}>{formatMinute(b.startMinute)}–{formatMinute((b.startMinute + len) % 1440)}</Text> : null}
                </View>
                {b.resizable && onResize ? (
                  <GestureDetector gesture={edge}>
                    <View accessibilityLabel={S.a11y.resize(b.title)} style={{ position: 'absolute', left: 0, right: 0, bottom: -6, height: 16, alignItems: 'center', justifyContent: 'center' }}>
                      <View style={{ width: 22, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.7)' }} />
                    </View>
                  </GestureDetector>
                ) : null}
              </Pressable>
            );
          })}
          {ghost ? (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute', top: minuteToY(ghost.start, range), height: minuteToY(ghost.end, range) - minuteToY(ghost.start, range),
                left: GUTTER + SPACE.s, right: 0, borderRadius: RADIUS.s - 4, borderWidth: 2, borderColor: p.accentBright,
                backgroundColor: p.surfaceSunken, paddingHorizontal: SPACE.s,
              }}
            >
              <Text variant="footnote" color="accentBright">{formatMinute(ghost.start)}–{formatMinute(ghost.end)}</Text>
            </View>
          ) : null}
          {isToday && nowMinute >= range.start && nowMinute <= range.end ? (
            <View pointerEvents="none" style={{ position: 'absolute', top: minuteToY(nowMinute, range), left: GUTTER, right: 0, height: 2, backgroundColor: p.stop }} />
          ) : null}
        </View>
      </GestureDetector>
    </ScrollView>
  );
}

export { HOUR_PT };
