/** Seven columns, Sunday first. Hold and slide on the day letters: a box glides from day to day with a tick; let go to pick it. */
import { useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { dayRange, layoutDay, minuteToY } from '../logic/calendar/geometry';
import { formatMinute } from '../logic/services/time';
import { haptic } from '../design/haptics';
import { RADIUS, SPACE } from '../design/space';
import { Pressable, Text, useTheme } from '../ui';
import type { CalBlock } from './data';

const LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const GUTTER = 40;

export function WeekView({
  days, byDay, today, selected, nowMinute, width, onSelect, onOpen,
}: {
  days: string[]; byDay: Record<string, CalBlock[]>; today: string; selected: string; nowMinute: number; width: number;
  onSelect: (ymd: string) => void; onOpen: (folderId: string) => void;
}) {
  const { p } = useTheme();
  const col = (width - GUTTER) / 7;
  const all = days.flatMap((d) => byDay[d] ?? []);
  const range = dayRange(all);
  const height = minuteToY(range.end, range);
  const [scrub, setScrub] = useState<number | null>(null);
  const last = useRef(-1);
  const indexAt = (x: number) => Math.max(0, Math.min(6, Math.floor((x - GUTTER) / col)));

  const scrubber = Gesture.Pan()
    .activateAfterLongPress(200)
    .runOnJS(true)
    .onStart((e) => {
      last.current = indexAt(e.x);
      setScrub(last.current);
      haptic('select');
    })
    .onUpdate((e) => {
      const i = indexAt(e.x);
      if (i !== last.current) {
        last.current = i;
        setScrub(i);
        haptic('select');
      }
    })
    .onEnd(() => onSelect(days[last.current]))
    .onFinalize(() => setScrub(null));

  const hours = [];
  for (let m = range.start; m <= range.end; m += 120) hours.push(m);

  return (
    <View style={{ flex: 1 }}>
      <GestureDetector gesture={scrubber}>
        <View style={{ flexDirection: 'row', paddingLeft: GUTTER, paddingBottom: SPACE.s }}>
          {days.map((d, i) => {
            const on = d === selected;
            const hot = scrub === i;
            const isToday = d === today;
            return (
              <Pressable
                key={d}
                accessibilityLabel={new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
                accessibilityState={{ selected: on }}
                haptic="select"
                onPress={() => onSelect(d)}
                style={{ width: col, alignItems: 'center' }}
              >
                <Text variant="caption" color="inkSoft">{LETTERS[i]}</Text>
                <View
                  style={{
                    width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', marginTop: 2,
                    backgroundColor: hot ? p.accentBright : on ? p.ink : 'transparent',
                    borderWidth: isToday && !on && !hot ? 1.5 : 0, borderColor: p.accentBright,
                  }}
                >
                  <Text variant="subhead" style={{ color: hot || on ? p.ground : p.ink }}>{Number(d.slice(8))}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      </GestureDetector>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 160 }}>
        <View style={{ height: height + SPACE.l }}>
          {hours.map((m) => (
            <View key={m} style={{ position: 'absolute', top: minuteToY(m, range), left: 0, right: 0, flexDirection: 'row', alignItems: 'center' }}>
              <Text variant="caption" color="inkFaint" style={{ width: GUTTER - 4, textAlign: 'right', marginTop: -14 }}>{m < 1440 ? formatMinute(m) : ''}</Text>
              <View style={{ flex: 1, height: 0.5, backgroundColor: p.line, marginLeft: 4 }} />
            </View>
          ))}
          {days.map((d, i) => {
            const laid = layoutDay(byDay[d] ?? [], range);
            const byId = new Map((byDay[d] ?? []).map((b) => [b.id, b]));
            return laid.map((o) => {
              const b = byId.get(o.id)!;
              const w = col / o.columns;
              return (
                <Pressable
                  key={o.id}
                  accessibilityLabel={`${b.title}, ${formatMinute(b.startMinute)}`}
                  onPress={() => onOpen(b.folderId)}
                  style={{ position: 'absolute', top: o.top, height: o.height, left: GUTTER + i * col + o.column * w, width: w - 2, minHeight: 0 }}
                >
                  <View style={{ flex: 1, borderRadius: 4, backgroundColor: b.color, opacity: b.done ? 0.45 : 0.9, padding: 2 }}>
                    <Text variant="caption" numberOfLines={2} maxFontSizeMultiplier={1.2} style={{ color: '#FFFFFF' }}>{b.title}</Text>
                  </View>
                </Pressable>
              );
            });
          })}
          {days.includes(today) && nowMinute >= range.start && nowMinute <= range.end ? (
            <View pointerEvents="none" style={{ position: 'absolute', top: minuteToY(nowMinute, range), left: GUTTER + days.indexOf(today) * col, width: col, height: 2, backgroundColor: p.stop }} />
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}
