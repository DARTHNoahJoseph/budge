/**
 * The inline date-and-time picker: iOS's own (Expo UI, SwiftUI), All day, Set, Clear (when something is set), Cancel.
 * Used under a note (a subtask's time) and in Capture (when a new idea is for). Without Expo UI in the build, only
 * Clear and Cancel show.
 */
import { useState } from 'react';
import { View } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { SymbolView } from 'expo-symbols';
import { FONTS } from '../design/type';
import { RADIUS } from '../design/space';
import { localDateKey } from '../logic/services/time';
import { Pressable, Text, useTheme } from '../ui';
import { S } from '../strings';

export type NoteWhen = { date: string; startMinute: number | null };

/** Expo UI (SwiftUI) is in the app's build; loaded only when it's there, so nothing breaks without it. */
type ExpoUI = typeof import('@expo/ui/swift-ui') & typeof import('@expo/ui/swift-ui/modifiers');
let expoUI: ExpoUI | null | undefined;
export function loadExpoUI(): ExpoUI | null {
  if (expoUI === undefined) {
    try {
      expoUI = requireOptionalNativeModule('ExpoUI')
        ? ({ ...require('@expo/ui/swift-ui'), ...require('@expo/ui/swift-ui/modifiers') } as ExpoUI)
        : null;
    } catch {
      expoUI = null;
    }
  }
  return expoUI;
}

const dateKey = (d: Date) => localDateKey(0, d);

/** The inline picker: iOS's date and time picker, All day, Set, Clear (when scheduled), Cancel. */
export function SchedulePicker({ scheduled, onSet, onClear, onCancel }: {
  scheduled: NoteWhen | null;
  onSet: (w: NoteWhen) => void;
  onClear: () => void;
  onCancel: () => void;
}) {
  const { p, name } = useTheme();
  const ui = loadExpoUI();
  const [value, setValue] = useState(() => {
    if (scheduled) {
      const [y, m, d] = scheduled.date.split('-').map(Number);
      const minute = scheduled.startMinute ?? 600;
      return new Date(y, m - 1, d, Math.floor(minute / 60), minute % 60);
    }
    // Tomorrow at 10:00.
    const t = new Date();
    return new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1, 10, 0);
  });
  const [allDay, setAllDay] = useState(scheduled !== null && scheduled.startMinute === null);

  const button = (label: string, onPress: () => void, kind: 'main' | 'ghost') => (
    <Pressable
      accessibilityLabel={label}
      haptic={kind === 'main' ? 'light' : undefined}
      onPress={onPress}
      style={{ paddingHorizontal: 12, borderRadius: RADIUS.s, backgroundColor: kind === 'main' ? p.accent : 'transparent' }}
    >
      <Text variant="subhead" style={{ fontFamily: FONTS.uiMedium, color: kind === 'main' ? p.onAccent : p.inkSoft }}>
        {label}
      </Text>
    </Pressable>
  );

  return (
    <View style={{ paddingHorizontal: 13, paddingBottom: 10, gap: 6 }}>
      {ui ? (
        <ui.Host matchContents colorScheme={name === 'light' ? 'light' : 'dark'} style={{ alignSelf: 'flex-start' }}>
          <ui.DatePicker
            title={S.card.note.when}
            selection={value}
            displayedComponents={allDay ? ['date'] : ['date', 'hourAndMinute']}
            onDateChange={setValue}
            modifiers={[ui.labelsHidden(), ui.tint(p.accentBright)]}
          />
        </ui.Host>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel={S.card.note.allDay}
          accessibilityState={{ checked: allDay }}
          haptic="select"
          onPress={() => setAllDay((v) => !v)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, borderRadius: RADIUS.s, backgroundColor: p.surface }}
        >
          <SymbolView name={allDay ? 'checkmark.square.fill' : 'square'} size={15} tintColor={allDay ? p.accentBright : p.inkSoft} />
          <Text variant="footnote" color={allDay ? 'accentBright' : 'inkSoft'}>{S.card.note.allDay}</Text>
        </Pressable>
        <View style={{ flex: 1 }} />
        {scheduled ? button(S.card.note.clear, onClear, 'ghost') : null}
        {button(S.card.note.cancelSchedule, onCancel, 'ghost')}
        {ui ? button(S.card.note.set, () => onSet({ date: dateKey(value), startMinute: allDay ? null : value.getHours() * 60 + value.getMinutes() }), 'main') : null}
      </View>
    </View>
  );
}

