/**
 * "+ Schedule" in the Schedule tab, opened in place: how often (One time · Every day · Certain days), which day or
 * days, all day or from–to (iOS's own time pickers; ± 15 min steppers without Expo UI), and for repeats how long
 * (Every week, or for 1, 2 or 4 weeks). It says what it will add before Add; Add puts the times on the folder in one
 * step (one Undo). The rules are src/logic/folder/addTime.ts.
 */
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useStore } from '../data/StoreProvider';
import { describeSchedule } from '../logic/board/describe';
import { localDateKey } from '../logic/services/time';
import { timesToAdd, type AddTimeChoice, type HowOften } from '../logic/folder/addTime';
import { FONTS } from '../design/type';
import { RADIUS, SPACE } from '../design/space';
import { Chip, Pressable, Text, toast, undoToast, useTheme } from '../ui';
import { loadExpoUI } from './SchedulePicker';
import { S } from '../strings';

/** Monday first, as a week reads. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const STEP = 15;
const LAST = 24 * 60 - 1;

const atMinute = (m: number) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(m / 60), m % 60);
};
const clock = (m: number) => `${m % 720 === 0 ? 12 : Math.floor(m / 60) % 12}:${String(m % 60).padStart(2, '0')} ${m < 720 ? 'AM' : 'PM'}`;

export function AddTime({ folderId, onClose }: { folderId: string; onClose: () => void }) {
  const store = useStore();
  const { p, name } = useTheme();
  const ui = loadExpoUI();
  const [c, setC] = useState<AddTimeChoice>(() => ({
    how: 'once', date: localDateKey(1), days: [], allDay: false, start: 9 * 60, end: 10 * 60, weeks: 0,
  }));
  const set = (patch: Partial<AddTimeChoice>) => setC((was) => ({ ...was, ...patch }));
  // Moving the start keeps the length, as dragging a block does.
  const setStart = (m: number) =>
    setC((was) => {
      const start = Math.max(0, Math.min(LAST - 5, m));
      return { ...was, start, end: Math.min(LAST, start + Math.max(5, was.end - was.start)) };
    });
  const setEnd = (m: number) => set({ end: Math.max(0, Math.min(LAST, m)) });

  const result = useMemo(() => timesToAdd(c, new Date()), [c]);
  const today = localDateKey();
  const preview = result.ok
    ? result.times.length === 1
      ? describeSchedule(result.times[0], today)
      : S.addTime.several(result.times.length, describeSchedule(result.times[0], today))
    : S.addTime.why[result.reason];

  const add = () => {
    if (!result.ok) return;
    const r = store.applyPlan({ folder: { id: folderId }, schedules: result.times, lines: [] }, S.addTime.undoLabel);
    if (!r) return toast(S.addTime.already);
    undoToast(store, S.addTime.added);
    onClose();
  };

  const howChip = (how: HowOften, label: string) => (
    <Chip key={how} label={label} selected={c.how === how} onPress={() => set({ how })} />
  );

  const timePicker = (label: string, value: number, onChange: (m: number) => void) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s }}>
      <Text variant="callout" color="inkSoft" style={{ width: 44 }}>{label}</Text>
      {ui ? (
        <ui.Host matchContents colorScheme={name === 'light' ? 'light' : 'dark'}>
          <ui.DatePicker
            title={label}
            selection={atMinute(value)}
            displayedComponents={['hourAndMinute']}
            onDateChange={(d: Date) => onChange(d.getHours() * 60 + d.getMinutes())}
            modifiers={[ui.labelsHidden(), ui.tint(p.accentBright)]}
          />
        </ui.Host>
      ) : (
        <>
          <Pressable accessibilityLabel={S.addTime.earlier(label)} haptic="select" onPress={() => onChange(value - STEP)} style={{ paddingHorizontal: SPACE.s }}>
            <SymbolView name="minus.circle" size={24} tintColor={p.accentBright} />
          </Pressable>
          <Text variant="headline" style={{ minWidth: 84, textAlign: 'center' }}>{clock(value)}</Text>
          <Pressable accessibilityLabel={S.addTime.later(label)} haptic="select" onPress={() => onChange(value + STEP)} style={{ paddingHorizontal: SPACE.s }}>
            <SymbolView name="plus.circle" size={24} tintColor={p.accentBright} />
          </Pressable>
        </>
      )}
    </View>
  );

  const section = (title: string) => <Text variant="footnote" color="inkSoft" style={{ marginTop: SPACE.xs }}>{title.toUpperCase()}</Text>;
  const row = { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s } as const;

  return (
    <View style={{ backgroundColor: p.surface, borderRadius: RADIUS.m, padding: SPACE.m, gap: SPACE.s }}>
      {section(S.addTime.howOften)}
      <View style={row}>
        {howChip('once', S.addTime.once)}
        {howChip('daily', S.addTime.daily)}
        {howChip('weekly', S.addTime.weekly)}
      </View>

      {c.how === 'once' ? (
        <>
          {section(S.addTime.day)}
          <View style={[row, { alignItems: 'center' }]}>
            <Chip label={S.addTime.today} selected={c.date === today} onPress={() => set({ date: today })} />
            <Chip label={S.addTime.tomorrow} selected={c.date === localDateKey(1)} onPress={() => set({ date: localDateKey(1) })} />
            {ui ? (
              <ui.Host matchContents colorScheme={name === 'light' ? 'light' : 'dark'}>
                <ui.DatePicker
                  title={S.addTime.day}
                  selection={(() => {
                    const [y, m, d] = c.date.split('-').map(Number);
                    return new Date(y, m - 1, d, 12);
                  })()}
                  displayedComponents={['date']}
                  onDateChange={(d: Date) => set({ date: localDateKey(0, d) })}
                  modifiers={[ui.labelsHidden(), ui.tint(p.accentBright)]}
                />
              </ui.Host>
            ) : null}
          </View>
        </>
      ) : null}

      {c.how === 'weekly' ? (
        <>
          {section(S.addTime.which)}
          <View style={[row, { gap: 6 }]}>
            {WEEK.map((d) => {
              const on = c.days.includes(d);
              return (
                <Pressable
                  key={d}
                  accessibilityRole="checkbox"
                  accessibilityLabel={S.addTime.dayNames[d]}
                  accessibilityState={{ checked: on }}
                  haptic="select"
                  onPress={() => set({ days: on ? c.days.filter((x) => x !== d) : [...c.days, d] })}
                  style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? p.accent : p.ground }}
                >
                  <Text variant="subhead" style={{ fontFamily: FONTS.uiMedium, color: on ? p.onAccent : p.inkSoft }}>{S.addTime.dayLetters[d]}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}

      {c.how !== 'once' ? (
        <>
          {section(S.addTime.forHowLong)}
          <View style={row}>
            {[0, 1, 2, 4].map((w) => (
              <Chip key={w} label={w === 0 ? S.addTime.always : S.addTime.forWeeks(w)} selected={c.weeks === w} onPress={() => set({ weeks: w })} />
            ))}
          </View>
        </>
      ) : null}

      {section(S.addTime.time)}
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel={S.card.note.allDay}
        accessibilityState={{ checked: c.allDay }}
        haptic="select"
        onPress={() => set({ allDay: !c.allDay })}
        style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s, alignSelf: 'flex-start' }}
      >
        <SymbolView name={c.allDay ? 'checkmark.square.fill' : 'square'} size={20} tintColor={c.allDay ? p.accentBright : p.inkSoft} />
        <Text variant="callout" color={c.allDay ? 'accentBright' : 'inkSoft'}>{S.card.note.allDay}</Text>
      </Pressable>
      {!c.allDay ? (
        <View style={{ gap: SPACE.xs }}>
          {timePicker(S.addTime.from, c.start, setStart)}
          {timePicker(S.addTime.to, c.end, setEnd)}
        </View>
      ) : null}

      <View accessible accessibilityLiveRegion="polite" style={{ marginTop: SPACE.s }}>
        <Text variant="callout" color={result.ok ? 'accentBright' : 'inkSoft'} style={{ fontFamily: result.ok ? FONTS.uiMedium : FONTS.ui }}>
          {result.ok ? `${S.addTime.willAdd} ${preview}` : preview}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: SPACE.s }}>
        <Pressable accessibilityLabel={S.cancel} onPress={onClose} style={{ paddingHorizontal: SPACE.m }}>
          <Text variant="headline" color="inkSoft">{S.cancel}</Text>
        </Pressable>
        <Pressable
          accessibilityLabel={result.ok ? `${S.addTime.add}: ${preview}` : S.addTime.add}
          accessibilityState={{ disabled: !result.ok }}
          disabled={!result.ok}
          haptic="light"
          onPress={add}
          style={{ paddingHorizontal: SPACE.l, borderRadius: RADIUS.m, backgroundColor: result.ok ? p.accent : p.surfaceSunken }}
        >
          <Text variant="headline" color={result.ok ? 'onAccent' : 'inkFaint'}>{S.addTime.add}</Text>
        </Pressable>
      </View>
    </View>
  );
}
