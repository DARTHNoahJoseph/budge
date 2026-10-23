/**
 * One note on the Notes tab, as a message block: a soft rounded block (pinned ones tinted a little with the accent)
 * with its text, a checkbox on the left when it's a subtask (ticks in place; done is struck through and faint), a pin
 * on the right when pinned, a chip when it's a scheduled subtask, and under everything when it was written.
 *
 * Tap it, or hold it still (0.4 s, a haptic): the parent fans its options out where it was touched. A pinned note
 * held and then moved lifts (a shadow) and follows the finger; letting go hands the distance to the parent, which
 * works out where it lands among the pinned. Until the hold, a moving finger is the page's scroll (the hold fails at
 * 10 pt), and once the hold has the touch, neither the page nor the card's close-drag can take it.
 *
 * Editing turns the text into a field that saves as it's typed (one Undo); Return or tapping away ends it.
 * Scheduling shows iOS's own date and time picker under it (Expo UI's SwiftUI DatePicker), with Set, Clear (when
 * scheduled) and Cancel.
 * VoiceOver: the note reads its text, Pinned / Subtask / Done, when it was written and when it's scheduled; double
 * tap or the Options action opens the options; pinned notes have Move up / Move down.
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, TextInput, View, type LayoutChangeEvent } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { SymbolView } from 'expo-symbols';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import type { Block } from '../data/store';
import { haptic } from '../design/haptics';
import { CROSSFADE_MS, SPRINGS } from '../design/motion';
import { mixHex } from '../design/tint';
import { FONTS } from '../design/type';
import { RADIUS } from '../design/space';
import { useReduceMotion } from '../design/useMotion';
import { scheduleLabel } from '../logic/folder/notesView';
import { localDateKey } from '../logic/services/time';
import { Pressable, Text, useTheme } from '../ui';
import { useCard } from './Card';
import { S } from '../strings';

/** How long a still hold takes. */
const HOLD_MS = 400;
/** After the hold, this far up or down and a pinned note lifts. */
const LIFT_AT = 6;

export type NoteWhen = { date: string; startMinute: number | null };

type Props = {
  block: Block;
  /** "Thu 22 Oct · 3:42 PM" or "Before notes were dated". */
  meta: string;
  /** Its time, when it's a scheduled subtask. */
  scheduled: NoteWhen | null;
  editing: boolean;
  scheduling: boolean;
  /** Just added: it glows briefly so the eye finds it. */
  fresh?: boolean;
  /** Pinned: it can be dragged among the pinned, and moved a step with VoiceOver. */
  draggable: boolean;
  canUp: boolean;
  canDown: boolean;
  /** Open its options where it was touched (window coordinates). */
  onOpen: (x: number, y: number) => void;
  onTick: () => void;
  /** The text as it's edited (saved as it's typed: closing the card mid-edit loses nothing). */
  onEdit: (body: string) => void;
  /** The field was left. */
  onEditEnd: () => void;
  /** Let go after dragging this far: true if it moved. */
  onDrop: (dy: number) => boolean;
  onStep: (dir: 'up' | 'down') => void;
  onLayout: (y: number, height: number) => void;
  /** Set (or null: clear) its time. */
  onSchedule: (when: NoteWhen | null) => void;
  onScheduleEnd: () => void;
};

export function NoteRow(props: Props) {
  const { block, meta, scheduled, editing, scheduling, draggable, canUp, canDown, onTick, onEdit, onEditEnd, onStep } = props;
  const { p } = useTheme();
  const reduce = useReduceMotion();
  const { pagePan } = useCard();
  const [text, setText] = useState(block.body);
  // Editing starts from the note as it is now.
  useLayoutEffect(() => {
    if (editing) setText(block.body);
    // Only as editing starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  // The latest callbacks, for the gesture (built once per shape, not per render).
  const latest = useRef(props);
  latest.current = props;
  const open = useCallback((x: number, y: number) => latest.current.onOpen(x, y), []);
  const held = useCallback(() => haptic('medium'), []);
  const lift = useCallback(() => haptic('select'), []);

  const dy = useSharedValue(0);
  const lifted = useSharedValue(0);
  const press = useSharedValue(0);
  const dragging = useSharedValue(false);
  /** Where the hold was, and the finger's travel when it took hold. */
  const holdX = useSharedValue(0);
  const holdY = useSharedValue(0);
  const startDy = useSharedValue(0);

  /** Dropped somewhere new: the offset goes once the row is drawn in its new place, so it doesn't jump back first. */
  const settling = useRef(false);
  useLayoutEffect(() => {
    if (!settling.current) return;
    settling.current = false;
    dy.value = 0;
  }, [block, dy]);

  const drop = useCallback(
    (distance: number) => {
      lifted.value = reduce ? withTiming(0, { duration: CROSSFADE_MS }) : withSpring(0, { ...SPRINGS.snappy });
      if (latest.current.onDrop(distance)) {
        settling.current = true;
        // In case the redraw doesn't reach this row (it always should): never leave it hanging off its place.
        setTimeout(() => {
          if (!settling.current) return;
          settling.current = false;
          dy.value = 0;
        }, 300);
      } else dy.value = reduce ? 0 : withSpring(0, { ...SPRINGS.snappy });
    },
    [dy, lifted, reduce],
  );

  const gesture = useMemo(() => {
    const tap = Gesture.Tap()
      .enabled(!editing)
      .maxDistance(10)
      .onEnd((e, success) => {
        'worklet';
        if (success) runOnJS(open)(e.absoluteX, e.absoluteY);
      });
    let hold = Gesture.Pan()
      .enabled(!editing)
      .activateAfterLongPress(HOLD_MS)
      .onStart((e) => {
        'worklet';
        holdX.value = e.absoluteX;
        holdY.value = e.absoluteY;
        startDy.value = e.translationY;
        dragging.value = false;
        press.value = withTiming(1, { duration: CROSSFADE_MS });
        runOnJS(held)();
        // Only a pinned note can be dragged, so any other opens its options now.
        if (!draggable) runOnJS(open)(e.absoluteX, e.absoluteY);
      })
      .onUpdate((e) => {
        'worklet';
        if (!draggable) return;
        const d = e.translationY - startDy.value;
        if (!dragging.value && Math.abs(d) > LIFT_AT) {
          dragging.value = true;
          lifted.value = reduce ? withTiming(1, { duration: CROSSFADE_MS }) : withSpring(1, { ...SPRINGS.snappy });
          runOnJS(lift)();
        }
        if (dragging.value) dy.value = d;
      })
      .onEnd((e, success) => {
        'worklet';
        // A hold taken away (cancelled) commits nothing: onFinalize puts it back.
        if (!draggable || !success) return;
        if (dragging.value) runOnJS(drop)(e.translationY - startDy.value);
        // Held still, then let go: its options.
        else runOnJS(open)(holdX.value, holdY.value);
      })
      .onFinalize((_e, success) => {
        'worklet';
        press.value = withTiming(0, { duration: CROSSFADE_MS });
        // Taken away mid-drag: put it back where it was.
        if (!success && dragging.value) {
          lifted.value = withTiming(0, { duration: CROSSFADE_MS });
          dy.value = withTiming(0, { duration: CROSSFADE_MS });
        }
        dragging.value = false;
      });
    // The card's close-drag waits for the hold to fail (a moving finger fails it at once).
    if (pagePan) hold = hold.blocksExternalGesture(pagePan);
    return Gesture.Race(hold, tap);
  }, [editing, draggable, reduce, pagePan, open, held, lift, drop, dy, lifted, press, dragging, holdX, holdY, startDy]);

  const rowStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: dy.value }, { scale: reduce ? 1 : 1 - 0.015 * press.value * (1 - lifted.value) }],
    zIndex: lifted.value > 0.01 ? 10 : 0,
    shadowOpacity: 0.22 * lifted.value,
  }));

  // VoiceOver: the options open from the note's middle.
  const body = useRef<View>(null);
  const openFromMiddle = () =>
    body.current?.measureInWindow((x, y, w, h) => latest.current.onOpen(x + w / 2, y + h / 2));

  const check = block.kind === 'check';
  const done = check && block.checked;
  const when = scheduled ? scheduleLabel(scheduled.date, scheduled.startMinute) : null;
  const bg = block.pinned ? mixHex(p.ground, p.accent, 0.09) : p.ground;
  const textStyle = {
    fontFamily: block.kind === 'heading' ? FONTS.uiBold : FONTS.ui,
    fontSize: 15,
    lineHeight: 21,
    color: done ? p.inkFaint : p.ink,
    textDecorationLine: done ? ('line-through' as const) : ('none' as const),
  };
  const padLeft = check ? 0 : 13;

  return (
    <Animated.View
      onLayout={(e: LayoutChangeEvent) => props.onLayout(e.nativeEvent.layout.y, e.nativeEvent.layout.height)}
      style={[
        { backgroundColor: bg, borderRadius: 16, shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowRadius: 13 },
        rowStyle,
      ]}
    >
      {props.fresh ? <FreshGlow color={p.accentBright} /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        {check ? (
          <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel={S.card.note.tick(block.body)}
            accessibilityState={{ checked: block.checked }}
            onPress={onTick}
            style={{ width: 43, minHeight: 44, justifyContent: 'flex-start', paddingTop: 11, paddingLeft: 13 }}
          >
            <SymbolView name={block.checked ? 'checkmark.square.fill' : 'square'} size={20} tintColor={block.checked ? p.accentBright : p.inkFaint} />
          </Pressable>
        ) : null}
        {editing ? (
          <View style={{ flex: 1, paddingTop: 6, paddingBottom: 8, paddingLeft: check ? 0 : 8, paddingRight: 8, gap: 6 }}>
            <TextInput
              value={text}
              onChangeText={(t) => {
                setText(t);
                onEdit(t);
              }}
              autoFocus
              multiline
              scrollEnabled={false}
              submitBehavior="blurAndSubmit"
              returnKeyType="done"
              onBlur={onEditEnd}
              placeholder={S.card.addNote}
              placeholderTextColor={p.inkFaint}
              accessibilityLabel={S.card.note.editLabel}
              style={{ ...textStyle, color: p.ink, textDecorationLine: 'none', backgroundColor: p.surface, borderRadius: 10, paddingHorizontal: 10, paddingTop: 7, paddingBottom: 7 }}
            />
            <Text style={{ fontSize: 11.5, lineHeight: 15, color: p.inkFaint, paddingLeft: 5, fontVariant: ['tabular-nums'] }}>{meta}</Text>
          </View>
        ) : (
          <GestureDetector gesture={gesture}>
            <View
              ref={body}
              accessible
              accessibilityRole="button"
              accessibilityLabel={S.card.note.label({ body: block.body, meta, pinned: block.pinned, check, done, scheduled: when })}
              accessibilityHint={S.card.note.optionsHint}
              accessibilityActions={[
                { name: 'activate' },
                { name: 'options', label: S.card.note.options },
                ...(draggable && canUp ? [{ name: 'moveUp', label: S.card.note.moveUp }] : []),
                ...(draggable && canDown ? [{ name: 'moveDown', label: S.card.note.moveDown }] : []),
              ]}
              onAccessibilityAction={(e) => {
                const a = e.nativeEvent.actionName;
                if (a === 'activate' || a === 'options') openFromMiddle();
                else if (a === 'moveUp') onStep('up');
                else if (a === 'moveDown') onStep('down');
              }}
              style={{ flex: 1, minHeight: 44, paddingTop: 11, paddingBottom: 8, paddingLeft: padLeft, paddingRight: 13, gap: 6 }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                <Text style={[textStyle, { flex: 1, minWidth: 0 }]}>{block.body}</Text>
                {block.pinned ? <SymbolView name="pin.fill" size={14} tintColor={p.accentBright} style={{ marginTop: 3 }} /> : null}
              </View>
              {when ? (
                <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 4, paddingHorizontal: 9, borderRadius: 999, backgroundColor: mixHex(bg, p.accentBright, 0.14) }}>
                  <SymbolView name="calendar" size={14} tintColor={p.accentBright} />
                  <Text style={{ fontFamily: FONTS.uiMedium, fontSize: 12.5, lineHeight: 16, color: p.accentBright }}>{when}</Text>
                </View>
              ) : null}
              <Text style={{ fontSize: 11.5, lineHeight: 15, color: p.inkFaint, fontVariant: ['tabular-nums'] }}>{meta}</Text>
            </View>
          </GestureDetector>
        )}
      </View>
      {scheduling && check ? (
        <SchedulePicker
          scheduled={scheduled}
          onSet={(w) => {
            props.onSchedule(w);
            AccessibilityInfo.announceForAccessibility(S.card.note.scheduledTo(scheduleLabel(w.date, w.startMinute)));
            props.onScheduleEnd();
          }}
          onClear={() => {
            props.onSchedule(null);
            AccessibilityInfo.announceForAccessibility(S.card.note.unscheduled);
            props.onScheduleEnd();
          }}
          onCancel={props.onScheduleEnd}
        />
      ) : null}
    </Animated.View>
  );
}

/** Expo UI (SwiftUI) is in the app's build; loaded only when it's there, so nothing breaks without it. */
type ExpoUI = typeof import('@expo/ui/swift-ui') & typeof import('@expo/ui/swift-ui/modifiers');
let expoUI: ExpoUI | null | undefined;
function loadExpoUI(): ExpoUI | null {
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
function SchedulePicker({ scheduled, onSet, onClear, onCancel }: {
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

/** The glow on a note just added: the accent at 18%, fading out over about a second (a quick fade with Reduce Motion). */
function FreshGlow({ color }: { color: string }) {
  const reduce = useReduceMotion();
  const o = useSharedValue(1);
  useLayoutEffect(() => {
    o.value = withTiming(0, { duration: reduce ? CROSSFADE_MS : 1200 });
  }, [o, reduce]);
  const style = useAnimatedStyle(() => ({ opacity: 0.18 * o.value }));
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 16, backgroundColor: color }, style]} />;
}
