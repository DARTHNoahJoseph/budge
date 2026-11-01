/**
 * Capture — the full idea logger (founder, 2026-11-01: holding the orb must open "the full menu", sturdy). The
 * keyboard is up at once on the title; every keystroke is kept as a draft (the notes too). Below it, everything an
 * idea can have, each set right here:
 *  - Urgency: Nudge … Judge in their colors (tap the chosen one again to clear).
 *  - When: what Budge understood from the title ("tomorrow 5pm", "every mon and wed") or a time picked here —
 *    Today, Tomorrow, or Pick a time (iOS's date and time picker); Clear drops it either way.
 *  - Spaces: tap to add or take off ("@Gym" in the title counts too; typing "@" offers your Spaces).
 *  - Habit or task.
 *  - Notes: one per line.
 * Save makes it all in one step (one Undo), clearing the drafts in the same write. Templates show while nothing
 * is typed.
 */
import { useMemo, useState } from 'react';
import { Alert, ScrollView, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useStore, useStoreState } from '../src/data/StoreProvider';
import type { FolderKind, ScheduleInput } from '../src/data/store';
import { parseCapture } from '../src/logic/capture/parse';
import { withoutMentions } from '../src/logic/capture/mentions';
import { describeSchedule } from '../src/logic/board/describe';
import { localDateKey } from '../src/logic/services/time';
import { URGENCY } from '../src/logic/folder/urgency';
import { SchedulePicker } from '../src/folder/SchedulePicker';
import { Chip, Pressable, Text, ToastHost, useTextStyle, useTheme } from '../src/ui';
import { PAGE_MARGIN, RADIUS, SPACE } from '../src/design/space';
import { S } from '../src/strings';
import { haptic } from '../src/design/haptics';
import { parseTemplates, templatesToOffer, withoutTemplate, type Template } from '../src/logic/folder/templates';

const KEY = 'capture';
const NOTES_KEY = 'capture.notes';
/** The sheet's choices (urgency, habit or task, a time picked here), kept as a draft like the words. */
const META_KEY = 'capture.meta';
type Meta = { gravity: number | null; kind: FolderKind; picked?: { value: ScheduleInput | null; against: string | null } };
function readMeta(raw: string | undefined): Meta {
  try {
    const v = raw ? JSON.parse(raw) : null;
    return {
      gravity: Number.isInteger(v?.gravity) && v.gravity >= 1 && v.gravity <= 5 ? v.gravity : null,
      kind: v?.kind === 'habit' || v?.kind === 'task' ? v.kind : null,
      picked: v?.picked && typeof v.picked === 'object' ? v.picked : undefined,
    };
  } catch {
    return { gravity: null, kind: null };
  }
}

const once = (date: string, startMinute: number | null): ScheduleInput => ({ recur: 'once', days: [], date, startMinute, durationMinutes: null });

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: SPACE.s }}>
      <Text variant="footnote" color="inkSoft">{title.toUpperCase()}</Text>
      {children}
    </View>
  );
}

export default function Capture() {
  const store = useStore();
  const router = useRouter();
  const { p } = useTheme();
  const bodyStyle = useTextStyle('body');
  const text = useStoreState((s) => s.drafts[KEY] ?? '');
  const notes = useStoreState((s) => s.drafts[NOTES_KEY] ?? '');
  // From the calendar: the exact day and time, as a schedule of their own (the text can still override it).
  const params = useLocalSearchParams<{ date?: string; start?: string; end?: string; space?: string }>();
  const fromCalendar: ScheduleInput | null =
    params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) && params.start
      ? {
          recur: 'once', days: [], date: params.date, startMinute: Number(params.start),
          durationMinutes: params.end ? Math.max(15, Number(params.end) - Number(params.start)) : null,
        }
      : null;
  const spaces = useStoreState((s) => s.spaces);
  const homeSpace = useStoreState((s) => s.kv['home.space'] || null);
  // The Space it's for: the one the orb was dropped on, else the one Home is showing; then whatever's tapped here.
  const [preset, setPreset] = useState<string[]>(() => {
    const s = store.getState().spaces;
    if (params.space && s[params.space]) return [params.space];
    return homeSpace && s[homeSpace] ? [homeSpace] : [];
  });
  const meta = readMeta(useStoreState((s) => s.drafts[META_KEY]));
  const setMeta = (m: Partial<Meta>) => store.setDraft(META_KEY, JSON.stringify({ ...meta, ...m }));
  const { gravity, kind } = meta;
  const setGravity = (f: (g: number | null) => number | null) => setMeta({ gravity: f(gravity) });
  const setKind = (f: (k: FolderKind) => FolderKind) => setMeta({ kind: f(kind) });
  const list = useMemo(() => Object.values(spaces).sort((a, b) => a.position - b.position), [spaces]);
  const parsed = useMemo(() => parseCapture(text, new Date(), list), [text, list]);

  // When: picked here (Today / Tomorrow / Pick a time / Clear) wins — until a different date is typed in the title,
  // and then the title's wins again. Otherwise what the title says, or the calendar's.
  const [picking, setPicking] = useState(false);
  const today = localDateKey();
  const understood = parsed.schedule ?? fromCalendar;
  const textSaid = understood ? describeSchedule(understood, today) : null;
  const picked = meta.picked && meta.picked.against === textSaid ? meta.picked.value : undefined;
  const setPicked = (value: ScheduleInput | null) => setMeta({ picked: { value, against: textSaid } });
  const fromText = picked === undefined && !!parsed.schedule;
  const schedule = picked === undefined ? understood : picked;
  const said = schedule ? describeSchedule(schedule, today) : null;

  const spaceIds = [...new Set([...preset, ...parsed.spaceIds])];
  const toggleSpace = (id: string) => {
    haptic('select');
    if (parsed.spaceIds.includes(id)) {
      // It's in the title as "@Name": take it out of the words too.
      const name = spaces[id]?.name ?? '';
      store.setDraft(KEY, withoutMentions(text, [name]));
      setPreset((cur) => cur.filter((x) => x !== id));
    } else setPreset((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  // "@gy" at the end of the text → matching Spaces to tap in.
  const at = /(?:^|\s)@([^@\n]*)$/.exec(text);
  const suggestions = at ? list.filter((sp) => sp.name.toLowerCase().startsWith(at[1].toLowerCase()) && !parsed.spaceIds.includes(sp.id)) : [];

  const canSave = text.trim().length > 0;
  const save = () => {
    if (!canSave) return;
    const f = store.captureFolder({
      // "@Space" words always leave the title; the date words only when that's the schedule being saved.
      title: (fromText ? parsed.title : withoutMentions(text, parsed.spaceIds.map((id) => spaces[id]?.name ?? ''))) || text.trim(),
      spaceIds,
      schedule,
      gravity,
      kind,
      notes: notes.split('\n'),
      clearDraft: [KEY, NOTES_KEY, META_KEY],
    });
    // Only close when it held; if it didn't, everything stays and the message shows here.
    if (f) router.back();
  };

  // Templates: shown while nothing is typed; tap one for a fresh folder from it (in the Space it's for); hold to forget it.
  const templates = templatesToOffer(parseTemplates(useStoreState((s) => s.kv['templates.v1'])));
  const fromTemplate = (t: Template) => {
    const f = store.createFolderWith({ title: t.title, symbol: t.symbol, spaceIds: preset, lines: t.lines }, S.templates.made);
    if (!f) return;
    haptic('success');
    router.replace({ pathname: '/folder/[id]', params: { id: f.id } });
  };
  const forgetTemplate = (t: Template) =>
    Alert.alert(S.templates.forgetTitle(t.title || S.untitled), undefined, [
      { text: S.cancel, style: 'cancel' },
      { text: S.templates.forget, style: 'destructive', onPress: () => store.setKv('templates.v1', JSON.stringify(withoutTemplate(parseTemplates(store.getState().kv['templates.v1']), t.id))) },
    ]);

  const tomorrow = localDateKey(1);
  return (
    <View style={{ flex: 1, backgroundColor: p.surface }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: PAGE_MARGIN, paddingTop: PAGE_MARGIN, paddingBottom: SPACE.s }}>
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
      <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentContainerStyle={{ paddingHorizontal: PAGE_MARGIN, paddingBottom: SPACE.xxxl * 4, gap: SPACE.xl }}>
        <View style={{ gap: SPACE.s }}>
          <TextInput
            autoFocus
            multiline
            value={text}
            onChangeText={(t) => store.setDraft(KEY, t)}
            placeholder={S.capturePlaceholder}
            placeholderTextColor={p.inkFaint}
            accessibilityLabel={S.captureTitle}
            accessibilityHint={S.a11y.captureHint}
            style={{ ...bodyStyle, color: p.ink, minHeight: 72 }}
          />
          {suggestions.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s }}>
              {suggestions.map((sp) => (
                <Chip key={sp.id} label={`@${sp.name}`} color={sp.color} onPress={() => store.setDraft(KEY, text.replace(/@([^@\n]*)$/, `@${sp.name} `))} />
              ))}
            </View>
          ) : null}
        </View>

        {!text.trim() && templates.length ? (
          <Section title={S.templates.title}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s }}>
              {templates.map((t) => (
                <Chip
                  key={t.id}
                  label={t.title || S.untitled}
                  accessibilityLabel={S.templates.use(t.title || S.untitled)}
                  onPress={() => fromTemplate(t)}
                  onLongPress={t.id.startsWith('starter:') ? undefined : () => forgetTemplate(t)}
                />
              ))}
            </View>
          </Section>
        ) : null}

        <Section title={S.capture.urgency}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s }}>
            {URGENCY.map((u) => (
              <Chip
                key={u.key}
                label={S.gravityNames[u.gravity - 1]}
                color={u.color}
                selected={gravity === u.gravity}
                onPress={() => setGravity((g) => (g === u.gravity ? null : u.gravity))}
              />
            ))}
          </View>
        </Section>

        <Section title={S.capture.when}>
          {said ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s }}>
              <Text variant="callout" color="accentBright" style={{ flexShrink: 1 }}>{said}</Text>
              {fromText ? <Text variant="footnote" color="inkFaint">{S.capture.fromTitle}</Text> : null}
              <View style={{ flex: 1 }} />
              <Pressable accessibilityLabel={S.capture.clearWhen} haptic="light" onPress={() => (setPicked(null), setPicking(false))} style={{ paddingHorizontal: SPACE.s }}>
                <Text variant="subhead" color="inkSoft">{S.capture.clearWhen}</Text>
              </Pressable>
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s }}>
            <Chip label={S.capture.today} selected={!!schedule && schedule.recur === 'once' && schedule.date === today && !fromText} onPress={() => (setPicked(once(today, null)), setPicking(false))} />
            <Chip label={S.capture.tomorrow} selected={!!schedule && schedule.recur === 'once' && schedule.date === tomorrow && !fromText} onPress={() => (setPicked(once(tomorrow, null)), setPicking(false))} />
            <Chip label={S.capture.pickTime} selected={picking} onPress={() => setPicking((v) => !v)} />
          </View>
          {picking ? (
            <View style={{ backgroundColor: p.surfaceSunken, borderRadius: RADIUS.m, paddingTop: SPACE.s }}>
              <SchedulePicker
                scheduled={schedule && schedule.recur === 'once' && schedule.date ? { date: schedule.date, startMinute: schedule.startMinute } : null}
                onSet={(w) => {
                  setPicked(once(w.date, w.startMinute));
                  setPicking(false);
                }}
                onClear={() => {
                  setPicked(null);
                  setPicking(false);
                }}
                onCancel={() => setPicking(false)}
              />
            </View>
          ) : null}
        </Section>

        {list.length ? (
          <Section title={S.spacesTitle}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s }}>
              {list.map((sp) => (
                <Chip key={sp.id} label={sp.name} color={sp.color} symbol={sp.symbol} selected={spaceIds.includes(sp.id)} onPress={() => toggleSpace(sp.id)} />
              ))}
            </View>
          </Section>
        ) : null}

        <Section title={S.capture.kind}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s }}>
            <Chip label={S.habitFolder} symbol="arrow.triangle.2.circlepath" selected={kind === 'habit'} onPress={() => setKind((k) => (k === 'habit' ? null : 'habit'))} />
            <Chip label={S.taskFolder} symbol="checkmark.circle" selected={kind === 'task'} onPress={() => setKind((k) => (k === 'task' ? null : 'task'))} />
          </View>
        </Section>

        <Section title={S.capture.notes}>
          <TextInput
            multiline
            value={notes}
            onChangeText={(t) => store.setDraft(NOTES_KEY, t)}
            placeholder={S.capture.notesPlaceholder}
            placeholderTextColor={p.inkFaint}
            accessibilityLabel={S.capture.notes}
            style={{ ...bodyStyle, color: p.ink, minHeight: 88, backgroundColor: p.surfaceSunken, borderRadius: RADIUS.m, padding: SPACE.m, textAlignVertical: 'top' }}
          />
        </Section>
      </ScrollView>
      <ToastHost />
    </View>
  );
}
