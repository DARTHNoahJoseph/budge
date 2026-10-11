/** The week at a glance under Today's date: seven days, a dot per point (up to three); tap a day to open it in Calendar. */
import { View } from 'react-native';
import { weekPeek } from '../logic/calendar/peek';
import { RADIUS, SPACE } from '../design/space';
import { Pressable, Text, useTheme } from '../ui';
import { S } from '../strings';

export function WeekPeek({ byDay, today, onOpen }: { byDay: Record<string, { finished?: boolean }[]>; today: string; onOpen: (date: string) => void }) {
  const { p } = useTheme();
  const days = weekPeek(byDay, today);
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: SPACE.l }}>
      {days.map((d) => (
        <Pressable
          key={d.date}
          accessibilityLabel={S.a11y.peekDay(new Date(`${d.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long' }), d.count)}
          haptic="select"
          onPress={() => onOpen(d.date)}
          style={{ width: 40, alignItems: 'center', gap: 4, paddingVertical: SPACE.xs, borderRadius: RADIUS.s, backgroundColor: d.today ? p.surface : 'transparent' }}
        >
          <Text variant="caption" color={d.today ? 'accentBright' : 'inkSoft'}>{d.letter}</Text>
          <View style={{ flexDirection: 'row', gap: 2, height: 5 }}>
            {Array.from({ length: Math.min(3, d.count) }, (_, i) => (
              <View key={i} style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: p.accentBright }} />
            ))}
          </View>
        </Pressable>
      ))}
    </View>
  );
}
