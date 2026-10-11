/**
 * Capture: the keyboard is up at once; every keystroke is kept as a draft. Under
 * the text, what Budge understood — "tomorrow 5pm", "every mon and wed", "@Gym" —
 * as chips. Typing "@" offers your Spaces. Save makes it all in one step (one Undo).
 */
import { useMemo, useState } from 'react';
import { TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useStore, useStoreState } from '../src/data/StoreProvider';
import { parseCapture } from '../src/logic/capture/parse';
import { describeSchedule } from '../src/logic/board/describe';
import { localDateKey } from '../src/logic/services/time';
import { ParsedPreview } from '../src/capture/ParsedPreview';
import { Chip, Pressable, Text, ToastHost, useTextStyle, useTheme } from '../src/ui';
import { FONTS, TYPE } from '../src/design/type';
import { PAGE_MARGIN, RADIUS, SPACE } from '../src/design/space';
import { S } from '../src/strings';

const KEY = 'capture';

export default function Capture() {
  const store = useStore();
  const router = useRouter();
  const { p } = useTheme();
  const bodyStyle = useTextStyle('body');
  const text = useStoreState((s) => s.drafts[KEY] ?? '');
  // From the calendar: the day and time are already written; the thought goes after them.
  // From the calendar: the exact day and time, as a schedule of their own (the text can still override it).
  const params = useLocalSearchParams<{ date?: string; start?: string; end?: string; space?: string }>();
  const fromCalendar =
    params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) && params.start
      ? {
          recur: 'once' as const, days: [], date: params.date, startMinute: Number(params.start),
          durationMinutes: params.end ? Math.max(15, Number(params.end) - Number(params.start)) : null,
        }
      : null;
  const spaces = useStoreState((s) => s.spaces);
  const homeSpace = useStoreState((s) => s.kv['home.space'] || null);
  // The Space it's for: the one the orb was dropped on, else the one Home is showing.
  const [preset, setPreset] = useState<string[]>(() => {
    const s = store.getState().spaces;
    if (params.space && s[params.space]) return [params.space];
    return homeSpace && s[homeSpace] ? [homeSpace] : [];
  });
  const list = useMemo(() => Object.values(spaces).sort((a, b) => a.position - b.position), [spaces]);
  const parsed = useMemo(() => parseCapture(text, new Date(), list), [text, list]);
  // Tap the date chip to ignore it: the words stay in the title and nothing is scheduled.
  const [ignored, setIgnored] = useState<string | null>(null);
  const understood = parsed.schedule ?? fromCalendar;
  const said = understood ? describeSchedule(understood, localDateKey()) : null;
  const ignoring = said !== null && said === ignored;
  const schedule = ignoring ? null : understood;
  const spaceIds = [...new Set([...preset, ...parsed.spaceIds])];

  // "@gy" at the end of the text → matching Spaces to tap in.
  const at = /(?:^|\s)@([^@\n]*)$/.exec(text);
  const suggestions = at ? list.filter((sp) => sp.name.toLowerCase().startsWith(at[1].toLowerCase()) && !parsed.spaceIds.includes(sp.id)) : [];

  const canSave = text.trim().length > 0;
  const save = () => {
    if (!canSave) return;
    const f = store.captureFolder({
      title: ignoring ? text.trim() : parsed.title || text.trim(),
      spaceIds,
      schedule,
      clearDraft: KEY,
    });
    // Only close when it held; if it didn't, the text stays and the message shows here.
    if (f) router.back();
  };

  return (
    <View style={{ flex: 1, backgroundColor: p.surface, padding: PAGE_MARGIN, gap: SPACE.l }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text variant="title2" accessibilityRole="header">{S.captureTitle}</Text>
        <Pressable
          accessibilityLabel={S.save}
          accessibilityState={{ disabled: !canSave }}
          disabled={!canSave}
          haptic="success"
          onPress={save}
          style={{ backgroundColor: canSave ? p.accent : p.surfaceSunken, borderRadius: RADIUS.m, paddingHorizontal: SPACE.l }}
        >
          <Text variant="headline" color={canSave ? 'onAccent' : 'inkFaint'}>{S.save}</Text>
        </Pressable>
      </View>
      <TextInput
        autoFocus
        multiline
        value={text}
        onChangeText={(t) => store.setDraft(KEY, t)}
        placeholder={S.capturePlaceholder}
        placeholderTextColor={p.inkFaint}
        accessibilityLabel={S.captureTitle}
        accessibilityHint={S.a11y.captureHint}
        style={{ ...bodyStyle, color: p.ink, minHeight: 96 }}
      />
      {suggestions.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s }}>
          {suggestions.map((sp) => (
            <Chip
              key={sp.id}
              label={`@${sp.name}`}
              color={sp.color}
              onPress={() => store.setDraft(KEY, text.replace(/@([^@\n]*)$/, `@${sp.name} `))}
            />
          ))}
        </View>
      ) : null}
      <ParsedPreview
        schedule={schedule}
        spaces={spaceIds.map((id) => spaces[id]).filter(Boolean)}
        removable={preset.filter((id) => !parsed.spaceIds.includes(id))}
        onRemoveSpace={(id) => setPreset((cur) => cur.filter((x) => x !== id))}
        onIgnoreSchedule={() => setIgnored(said)}
      />
      <ToastHost />
    </View>
  );
}
