/** Six weeks, Sunday first; a dot per point in its folder's color; today circled. Tap a day → its Day. Hold and slide → a tick per day. */
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { monthGrid } from '../logic/calendar/geometry';
import { haptic } from '../design/haptics';
import { SPACE } from '../design/space';
import { Pressable, Text, useTheme } from '../ui';
import type { CalBlock } from './data';
import { S } from '../strings';

const LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const ROW = 64;

export function MonthView({
  month, byDay, today, selected, width, onPick,
}: {
  month: string; byDay: Record<string, CalBlock[]>; today: string; selected: string; width: number; onPick: (ymd: string) => void;
}) {
  const { p } = useTheme();
  const grid = monthGrid(month);
  const col = width / 7;
  const [hot, setHot] = useState<string | null>(null);
  const last = useRef<string | null>(null);
  const at = (x: number, y: number) => grid[Math.max(0, Math.min(5, Math.floor(y / ROW)))][Math.max(0, Math.min(6, Math.floor(x / col)))];

  const scrub = Gesture.Pan()
    .activateAfterLongPress(250)
    .runOnJS(true)
    .onStart((e) => {
      last.current = at(e.x, e.y);
      setHot(last.current);
      haptic('select');
    })
    .onUpdate((e) => {
      const d = at(e.x, e.y);
      if (d !== last.current) {
        last.current = d;
        setHot(d);
        haptic('select');
      }
    })
    .onEnd(() => last.current && onPick(last.current))
    .onFinalize(() => setHot(null));

  return (
    <View>
      <View style={{ flexDirection: 'row', marginBottom: SPACE.s }}>
        {LETTERS.map((l, i) => (
          <Text key={i} variant="caption" color="inkSoft" style={{ width: col, textAlign: 'center' }}>{l}</Text>
        ))}
      </View>
      <GestureDetector gesture={scrub}>
        <View>
          {grid.map((week) => (
            <View key={week[0]} style={{ flexDirection: 'row', height: ROW }}>
              {week.map((d) => {
                const inMonth = d.slice(0, 7) === month.slice(0, 7);
                const dots = (byDay[d] ?? []).slice(0, 4);
                const on = d === selected;
                const isHot = d === hot;
                return (
                  <Pressable
                    key={d}
                    accessibilityLabel={`${new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}, ${S.a11y.things((byDay[d] ?? []).length)}`}
                    onPress={() => onPick(d)}
                    style={{ width: col, alignItems: 'center', justifyContent: 'flex-start', paddingTop: SPACE.xs }}
                  >
                    <View
                      style={{
                        width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
                        backgroundColor: isHot ? p.accentBright : on ? p.ink : 'transparent',
                        borderWidth: d === today && !on && !isHot ? 1.5 : 0, borderColor: p.accentBright,
                      }}
                    >
                      <Text variant="callout" style={{ color: isHot || on ? p.ground : inMonth ? p.ink : p.inkFaint }}>{Number(d.slice(8))}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 3, marginTop: 4 }}>
                      {dots.map((b) => (
                        <View key={b.id} style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: b.color, opacity: b.done ? 0.4 : 1 }} />
                      ))}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      </GestureDetector>
    </View>
  );
}
