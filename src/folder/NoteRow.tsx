/**
 * One note on the Notes part: its text (a heading from before shows as a bold note), a checkbox when it's a subtask,
 * a pin when it's pinned, and its time under it while shown (a note from before notes were dated says so instead).
 * Tap → the time; hold ≈ 0.5 s → the menu (the parent's).
 * Editing turns the text into a field that saves as it's typed (one Undo); leaving it (or Return) ends editing.
 *
 * The ≡ handle on the right drags it within its group: the row lifts with a shadow and follows the finger; letting go
 * hands the distance to the parent, which works out where it lands. The handle's drag claims the touch before the
 * card's page can (it starts at once, and the page's close-the-card drag waits for it). VoiceOver: "Move up" and
 * "Move down" actions on the handle do the same without dragging.
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { TextInput, View, type LayoutChangeEvent } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import type { Block } from '../data/store';
import { haptic } from '../design/haptics';
import { CROSSFADE_MS, SPRINGS } from '../design/motion';
import { FONTS } from '../design/type';
import { RADIUS, SPACE } from '../design/space';
import { useReduceMotion } from '../design/useMotion';
import { Pressable, Text, useTextStyle, useTheme } from '../ui';
import { useCard } from './Card';
import { S } from '../strings';

/** How long a hold takes to open the menu. */
const HOLD_MS = 500;

type Props = {
  block: Block;
  /** "Tue 14 Oct · 3:42 PM" (null when undated). */
  time: string | null;
  showTime: boolean;
  editing: boolean;
  onTap: () => void;
  onHold: () => void;
  onTick: () => void;
  /** The text as it's edited (saved as it's typed: closing the card mid-edit loses nothing). */
  onEdit: (body: string) => void;
  /** The field was left. */
  onEditEnd: () => void;
  /** Let go after dragging this far: true if it moved. */
  onDrop: (dy: number) => boolean;
  /** One step without dragging; each is offered only when it can go that way. */
  onStep: (dir: 'up' | 'down') => void;
  canUp: boolean;
  canDown: boolean;
  onLayout: (y: number, height: number) => void;
};

export function NoteRow({ block, time, showTime, editing, onTap, onHold, onTick, onEdit, onEditEnd, onDrop, onStep, canUp, canDown, onLayout }: Props) {
  const { p } = useTheme();
  const body = useTextStyle('body');
  const reduce = useReduceMotion();
  const { pagePan } = useCard();
  const [text, setText] = useState(block.body);
  // Editing starts from the note as it is now.
  useLayoutEffect(() => {
    if (editing) setText(block.body);
    // Only as editing starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  const dy = useSharedValue(0);
  const lifted = useSharedValue(0);
  /** Dropped somewhere new: the offset goes once the row is drawn in its new place, so it doesn't jump back first. */
  const settling = useRef(false);
  useLayoutEffect(() => {
    if (!settling.current) return;
    settling.current = false;
    dy.value = 0;
  }, [block, dy]);

  const dropRef = useRef(onDrop);
  dropRef.current = onDrop;
  const drop = useCallback(
    (distance: number) => {
      lifted.value = reduce ? withTiming(0, { duration: CROSSFADE_MS }) : withSpring(0, { ...SPRINGS.snappy });
      if (dropRef.current(distance)) {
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
  const lift = useCallback(() => haptic('select'), []);

  const pan = useMemo(() => {
    const g = Gesture.Pan()
      .enabled(!editing)
      .minDistance(0)
      .onBegin(() => {
        'worklet';
        lifted.value = reduce ? withTiming(1, { duration: CROSSFADE_MS }) : withSpring(1, { ...SPRINGS.snappy });
      })
      .onStart(() => {
        'worklet';
        runOnJS(lift)();
      })
      .onUpdate((e) => {
        'worklet';
        dy.value = e.translationY;
      })
      .onEnd((e, success) => {
        'worklet';
        if (success) runOnJS(drop)(e.translationY);
      })
      .onFinalize((_e, success) => {
        'worklet';
        // A touch that never became a drag (or was taken away): put it down where it was.
        if (!success) {
          lifted.value = withTiming(0, { duration: CROSSFADE_MS });
          dy.value = withTiming(0, { duration: CROSSFADE_MS });
        }
      });
    return pagePan ? g.blocksExternalGesture(pagePan) : g;
  }, [editing, reduce, pagePan, dy, lifted, drop, lift]);

  const rowStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: dy.value }],
    zIndex: lifted.value > 0.01 ? 10 : 0,
    shadowOpacity: 0.22 * lifted.value,
  }));

  const check = block.kind === 'check';
  // A note from before notes were dated says so (on tap, and to VoiceOver) rather than showing nothing.
  const when = time ?? S.card.note.undated;
  const label = S.card.note.label({ body: block.body, time: when, pinned: block.pinned, check, done: check && block.checked });
  const textStyle = {
    ...body,
    ...(block.kind === 'heading' ? { fontFamily: FONTS.uiBold } : null),
    color: check && block.checked ? p.inkFaint : p.ink,
    textDecorationLine: check && block.checked ? ('line-through' as const) : ('none' as const),
  };

  return (
    <Animated.View
      onLayout={(e: LayoutChangeEvent) => onLayout(e.nativeEvent.layout.y, e.nativeEvent.layout.height)}
      style={[
        {
          flexDirection: 'row', alignItems: 'stretch', gap: SPACE.xs, borderRadius: RADIUS.m, backgroundColor: p.surface,
          shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowRadius: 12,
        },
        rowStyle,
      ]}
    >
      <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', backgroundColor: p.ground, borderRadius: RADIUS.m }}>
        {check ? (
          <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel={S.card.note.tick(block.body)}
            accessibilityState={{ checked: block.checked }}
            onPress={onTick}
            style={{ width: 40, alignItems: 'center', paddingTop: 1 }}
          >
            <SymbolView name={block.checked ? 'checkmark.square.fill' : 'square'} size={20} tintColor={block.checked ? p.accentBright : p.inkFaint} />
          </Pressable>
        ) : null}
        {editing ? (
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
            style={{ flex: 1, paddingVertical: 10, paddingLeft: check ? 0 : SPACE.m, paddingRight: SPACE.m, ...textStyle }}
          />
        ) : (
          <Pressable
            accessibilityLabel={label}
            accessibilityHint={time ? S.card.note.tapHint : S.card.note.undatedHint}
            accessibilityActions={[{ name: 'longpress', label: S.card.note.options }]}
            onAccessibilityAction={(e) => {
              if (e.nativeEvent.actionName === 'longpress') onHold();
            }}
            onPress={onTap}
            onLongPress={() => {
              haptic('medium');
              onHold();
            }}
            delayLongPress={HOLD_MS}
            style={{ flex: 1, paddingVertical: 10, paddingLeft: check ? 0 : SPACE.m, paddingRight: SPACE.m, gap: SPACE.xs }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: SPACE.s }}>
              <Text style={[textStyle, { flex: 1 }]}>{block.body}</Text>
              {block.pinned ? <SymbolView name="pin.fill" size={13} tintColor={p.accentBright} style={{ marginTop: 4 }} /> : null}
            </View>
            {showTime ? (
              <Text variant="caption" color="inkFaint">
                {when}
              </Text>
            ) : null}
          </Pressable>
        )}
      </View>
      <GestureDetector gesture={pan}>
        <View
          accessible
          accessibilityLabel={S.card.note.move(block.body)}
          accessibilityHint={S.card.note.moveHint}
          accessibilityActions={[
            ...(canUp ? [{ name: 'moveUp', label: S.card.note.moveUp }] : []),
            ...(canDown ? [{ name: 'moveDown', label: S.card.note.moveDown }] : []),
          ]}
          onAccessibilityAction={(e) => {
            if (e.nativeEvent.actionName === 'moveUp') onStep('up');
            else if (e.nativeEvent.actionName === 'moveDown') onStep('down');
          }}
          style={{ width: 28, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
        >
          <SymbolView name="line.3.horizontal" size={16} tintColor={p.inkFaint} />
        </View>
      </GestureDetector>
    </Animated.View>
  );
}
