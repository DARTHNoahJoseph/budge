import { View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import type { ParsedSchedule } from '../logic/capture/parse';
import type { Space } from '../data/store';
import { describeSchedule } from '../logic/board/describe';
import { localDateKey } from '../logic/services/time';
import { RADIUS, SPACE } from '../design/space';
import { Pressable, Text, useTheme } from '../ui';
import { S } from '../strings';

/** What Budge understood, as chips under the text. A pre-chosen Space can be removed. */
export function ParsedPreview({ schedule, spaces, removable = [], onRemoveSpace, onIgnoreSchedule }: {
  schedule: ParsedSchedule | null; spaces: Space[]; removable?: string[]; onRemoveSpace?: (id: string) => void; onIgnoreSchedule?: () => void;
}) {
  const { p } = useTheme();
  if (!schedule && !spaces.length) return null;
  return (
    <View style={{ gap: SPACE.s }} accessible accessibilityLabel={`${S.understood}: ${[schedule ? describeSchedule(schedule, localDateKey()) : null, ...spaces.map((s) => s.name)].filter(Boolean).join(', ')}`}>
      <Text variant="footnote" color="inkSoft">{S.understood.toUpperCase()}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s }}>
        {schedule ? (
          <Pressable
            accessibilityLabel={`${describeSchedule(schedule, localDateKey())}. ${S.ignore}`}
            accessibilityHint="Keeps your words as they are, with no date"
            onPress={onIgnoreSchedule}
            style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.xs, backgroundColor: p.surfaceSunken, borderRadius: RADIUS.l, paddingHorizontal: SPACE.m, minHeight: 32 }}
          >
            <SymbolView name={schedule.recur === 'weekly' ? 'repeat' : 'calendar'} size={14} tintColor={p.accentBright} />
            <Text variant="subhead" color="accentBright">{describeSchedule(schedule, localDateKey())}</Text>
            <SymbolView name="xmark.circle.fill" size={14} tintColor={p.inkFaint} />
          </Pressable>
        ) : null}
        {spaces.map((sp) => (
          <Pressable
            key={sp.id}
            accessibilityLabel={removable.includes(sp.id) ? `Remove ${sp.name}` : sp.name}
            disabled={!removable.includes(sp.id)}
            onPress={() => onRemoveSpace?.(sp.id)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.xs, backgroundColor: p.surfaceSunken, borderRadius: RADIUS.l, paddingHorizontal: SPACE.m, minHeight: 32 }}
          >
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: sp.color }} />
            <Text variant="subhead">{sp.name}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
