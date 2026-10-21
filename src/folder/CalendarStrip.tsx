/**
 * The schedule's calendar: ‹ title › over a Week | Month switch, the S M T W T F S row, and the grid. Days the folder
 * occurs on are filled with its urgency color and carry a dot; today is outlined. Display only.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import { RADIUS, SPACE } from '../design/space';
import { FONTS } from '../design/type';
import { localDateKey } from '../logic/services/time';
import { calendarModel, shift, type CalendarView } from '../logic/folder/calendar';
import type { ScheduleRow } from '../data/store';
import { Pressable, Text, useTheme } from '../ui';
import { S } from '../strings';

const NUM = { fontVariant: ['tabular-nums' as const] };

/** '#RRGGBB' at an alpha (the day fill is the urgency color at ~22%). */
function withAlpha(hex: string, a: number): string {
  const h = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#888888';
  return `${h}${Math.round(a * 255).toString(16).padStart(2, '0')}`;
}

export function CalendarStrip({ schedules, color }: { schedules: ScheduleRow[]; color: string | null }) {
  const { p } = useTheme();
  const cc = color ?? p.accentBright;
  const [view, setView] = useState<CalendarView>('week');
  const [anchor, setAnchor] = useState(() => localDateKey());
  const model = useMemo(() => calendarModel(view, anchor, schedules, localDateKey()), [view, anchor, schedules]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    AccessibilityInfo.announceForAccessibility(model.title);
  }, [model.title]);
  const rows = Array.from({ length: model.days.length / 7 }, (_, r) => model.days.slice(r * 7, r * 7 + 7));
  const nav = (by: -1 | 1, label: string, glyph: string) => (
    <Pressable
      accessibilityLabel={label}
      haptic="select"
      onPress={() => setAnchor((a) => shift(view, a, by))}
      // 34 pt drawn, 46 pt to touch (at least 44).
      hitSlop={6}
      style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: p.ground }}
    >
      <Text style={{ fontSize: 20, lineHeight: 24, color: p.ink }}>{glyph}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: SPACE.s, marginTop: SPACE.m }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        {nav(-1, S.card.cal.previous(view), '‹')}
        <Text variant="headline" accessibilityLiveRegion="polite" style={{ fontFamily: FONTS.uiBold, ...NUM }}>{model.title}</Text>
        {nav(1, S.card.cal.next(view), '›')}
      </View>
      <View accessibilityRole="tablist" accessibilityLabel={S.card.cal.view} style={{ flexDirection: 'row', alignSelf: 'flex-start', backgroundColor: p.ground, borderRadius: RADIUS.s, padding: 2 }}>
        {(['week', 'month'] as const).map((v) => (
          <Pressable
            key={v}
            accessibilityLabel={S.card.cal[v]}
            accessibilityState={{ selected: view === v }}
            haptic="select"
            onPress={() => setView(v)}
            style={{ minHeight: 32, paddingHorizontal: SPACE.m, borderRadius: RADIUS.s - 2, justifyContent: 'center', backgroundColor: view === v ? p.surface : 'transparent' }}
          >
            <Text variant="subhead" style={{ fontFamily: view === v ? FONTS.uiMedium : FONTS.ui, color: view === v ? p.ink : p.inkSoft }}>{S.card.cal[v]}</Text>
          </Pressable>
        ))}
      </View>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row' }}>
        {S.card.cal.weekdays.map((w, i) => (
          <View key={i} style={{ flex: 1, alignItems: 'center' }}>
            <Text variant="caption" color="inkFaint" style={{ fontFamily: FONTS.uiMedium }}>{w}</Text>
          </View>
        ))}
      </View>
      <View style={{ gap: 4 }}>
        {rows.map((row, r) => (
          <View key={r} style={{ flexDirection: 'row', gap: 4 }}>
            {row.map((d) => (
              <View
                key={d.date}
                accessible
                accessibilityLabel={d.on ? S.card.cal.dayOn(d.date) : d.today ? S.card.cal.dayToday(d.date) : d.date}
                style={{
                  flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: 10, opacity: d.inMonth ? 1 : 0.5,
                  backgroundColor: d.on ? withAlpha(cc, 0.22) : 'transparent',
                  borderWidth: d.today ? 1.5 : 0, borderColor: p.inkFaint,
                }}
              >
                <Text variant="subhead" color={d.inMonth ? 'ink' : 'inkFaint'} style={{ ...NUM, fontFamily: d.today ? FONTS.uiBold : d.on ? FONTS.uiMedium : FONTS.ui }}>{d.day}</Text>
                {d.on ? <View style={{ position: 'absolute', bottom: 3, width: 4, height: 4, borderRadius: 2, backgroundColor: cc }} /> : null}
              </View>
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}
