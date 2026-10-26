/**
 * A folder on the board, drawn as a folder button in its urgency color: title, latest note's line, when it's
 * scheduled, its Spaces. Tap opens it as a card over Home; hold and its options fan out like the orb (Home draws the
 * fan: Open, Pin, Done, Urgency, Spaces, Delete) — lift and tap one, or slide onto it and let go.
 * In select mode it's a plain toggle.
 */
import { memo, useRef, useState } from 'react';
import { View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { CROSSFADE_MS } from '../design/motion';
import { useMotion } from '../design/useMotion';
import { SymbolView } from 'expo-symbols';
import Svg, { Path } from 'react-native-svg';
import type { Folder, Space } from '../data/store';
import { SPACE } from '../design/space';
import { mixHex } from '../design/tint';
import { folderPath } from '../logic/folder/shape';
import { URGENCY, colorForGravity } from '../logic/folder/urgency';
import { Pressable, Sym, Text, useTheme } from '../ui';
import { justPinned } from '../logic/app/recent';
import { S } from '../strings';

export type CardActions = {
  onPin: () => void;
  onDone: () => void;
  onSpaces: () => void;
  onDelete: () => void;
  onMove?: (to: 'top' | 'up' | 'down') => void;
  /** Tapped: open it (Home may refuse while a fan is up). */
  onOpen: () => void;
  /** Held: fan its options out from this point on screen. */
  onHold: (x: number, y: number) => void;
  /** The finger that held it slides (screen point), then lets go: slide onto an option and let go to choose it. */
  onHoldMove?: (x: number, y: number) => void;
  onHoldEnd?: () => void;
};

/** Where the finger is while dragging a card: how far it has moved, and where it is on screen. */
export type DragAt = { dx: number; dy: number; x: number; y: number };
/** Hold the handle (Select), then drag: Home pins it, moves the pin, or adds it to a Space, where it's dropped. */
export type CardDrag = { start: () => void; move: (at: DragAt) => void; end: (at: DragAt | null) => void };

/** How long a finger rests on a card before its fan opens. */
const HOLD_MS = 350;

/** Washed color behind the title: the urgency color at 12% over the card surface. */
export const FOLDER_FILL = 0.12;

function Body({ folder, firstLine, when, spaces, selectMode, selected }: {
  folder: Folder; firstLine: string | null; when: string | null; spaces: Space[]; selectMode: boolean; selected: boolean;
}) {
  const { p } = useTheme();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const edge = colorForGravity(folder.gravity) ?? p.inkFaint;
  // Marked in Select (or tuck mode): the card fills with the accent, so what you've tapped is plain at a glance.
  const fill = selected ? mixHex(p.surface, p.accentBright, 0.22) : mixHex(p.surface, edge, FOLDER_FILL);
  // The latest note's line; with no notes the schedule stands in, else "No notes yet". The when row only repeats under a note.
  const line = firstLine ?? when ?? S.noNotesYet;
  const showWhen = !!firstLine && !!when;
  return (
    <View
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
      }}
      style={{ paddingHorizontal: SPACE.l, paddingBottom: SPACE.m, paddingTop: SPACE.m + 10, gap: 2 }}
    >
      {size.w > 0 ? (
        <Svg width={size.w} height={size.h} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
          <Path d={folderPath(size.w, size.h, selected ? 3 : 1.8)} fill={fill} stroke={selected ? p.accentBright : edge} strokeWidth={selected ? 3 : 1.8} strokeLinejoin="round" />
        </Svg>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s }}>
        {folder.pinned ? <Sym name="pin.fill" size={13} tintColor={p.inkFaint} playIf={() => justPinned.take(folder.id, Date.now())} /> : null}
        {folder.kind ? (
          <SymbolView
            name={(folder.kind === 'habit' ? 'arrow.triangle.2.circlepath' : 'checkmark.circle') as never}
            size={17}
            tintColor={edge}
            accessibilityLabel={folder.kind === 'habit' ? S.habitFolder : S.taskFolder}
          />
        ) : null}
        <Text variant="headline" numberOfLines={2} style={{ flex: 1 }}>{folder.title || S.untitled}</Text>
        {selectMode ? (
          <Sym name={selected ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={selected ? p.accentBright : p.inkFaint} playOn={selected} />
        ) : null}
      </View>
      <Text variant="subhead" color="inkSoft" numberOfLines={1}>{line}</Text>
      {showWhen || spaces.length ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s, marginTop: 2 }}>
          {showWhen ? <Text variant="footnote" color="accentBright">{when}</Text> : null}
          {spaces.map((sp) => (
            <View key={sp.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: sp.color }} />
              <Text variant="footnote" color="inkFaint">{sp.name}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

type CardProps = {
  folder: Folder; firstLine: string | null; when: string | null; spaces: Space[];
  selectMode: boolean; selected: boolean; onToggle: () => void; actions: CardActions; onDrag?: CardDrag;
};

function Handle({ onDrag, onMove, onPin }: { onDrag: CardDrag; onMove?: CardActions['onMove']; onPin?: () => void }) {
  const { p } = useTheme();
  return (
    <GestureDetector
      gesture={Gesture.Pan()
        .activateAfterLongPress(200)
        .runOnJS(true)
        .onStart(() => onDrag.start())
        .onUpdate((e) => onDrag.move({ dx: e.translationX, dy: e.translationY, x: e.absoluteX, y: e.absoluteY }))
        .onEnd((e, ok) => onDrag.end(ok ? { dx: e.translationX, dy: e.translationY, x: e.absoluteX, y: e.absoluteY } : null))}
    >
      <View
        accessible
        accessibilityLabel={onMove ? S.movePin : S.dragCard}
        // VoiceOver can't drag: a pin moves up or down; anything else can be pinned (Spaces are in the Select bar).
        accessibilityActions={onMove ? [{ name: 'up', label: S.moveUp }, { name: 'down', label: S.moveDown }] : onPin ? [{ name: 'pin', label: S.pin }] : undefined}
        onAccessibilityAction={(e) => {
          const a = e.nativeEvent.actionName;
          if (a === 'pin') onPin?.();
          else onMove?.(a === 'up' ? 'up' : 'down');
        }}
        style={{ width: 36, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' }}
      >
        <SymbolView name="line.3.horizontal" size={17} tintColor={p.inkFaint} />
      </View>
    </GestureDetector>
  );
}

/**
 * Tap opens the folder; hold fans out its options, and the same finger can slide onto one and let go.
 *
 * One gesture system owns the card's touches (founder, 2026-10-26: holding to Tuck away opened the idea). Before,
 * a React Native Pressable opened it and a gesture-handler pan ran the hold, and whether a hold also counted as a
 * press came down to how iOS settled the two. Now both are gesture-handler gestures, `Exclusive(hold, tap)`: the
 * tap only counts if the hold never started (lifted before 350 ms, moved under 10 pt), so a hold can never open
 * the idea. The press-in look (slight scale and fade) is drawn here, like ui/Pressable's. Home also refuses to
 * open an idea while a fan is up (`actions.onOpen`). VoiceOver: activate opens; Done, Pin and "Idea options" are
 * actions.
 */
function Openable(props: CardProps & { label: string }) {
  const { folder, actions, label } = props;
  const { reduceMotion, spring } = useMotion();
  const box = useRef<View>(null);
  const holdAtCentre = () =>
    box.current?.measureInWindow((x, y, w, h) => actions.onHold(x + w / 2, y + h / 2));
  const pressed = useSharedValue(0);
  const to = (v: number) => (reduceMotion ? withTiming(v, { duration: CROSSFADE_MS }) : withSpring(v, spring('snappy')));
  const look = useAnimatedStyle(() => ({
    opacity: 1 - 0.15 * pressed.value,
    transform: [{ scale: reduceMotion ? 1 : 1 - 0.03 * pressed.value }],
  }));
  const hold = Gesture.Pan()
    .activateAfterLongPress(HOLD_MS)
    .runOnJS(true)
    .onStart((e) => {
      pressed.value = to(0);
      actions.onHold(e.absoluteX, e.absoluteY);
    })
    .onUpdate((e) => actions.onHoldMove?.(e.absoluteX, e.absoluteY))
    .onEnd(() => actions.onHoldEnd?.());
  const tap = Gesture.Tap()
    .maxDistance(10)
    .runOnJS(true)
    .onBegin(() => {
      pressed.value = to(1);
    })
    .onEnd((_e, ok) => {
      if (ok) actions.onOpen();
    })
    .onFinalize(() => {
      pressed.value = to(0);
    });
  return (
    <GestureDetector gesture={Gesture.Exclusive(hold, tap)}>
      <Animated.View
        accessible
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={S.a11y.openFolderHint}
        accessibilityActions={[
          { name: 'activate' },
          { name: 'done', label: folder.completedAt === null ? S.markDone : S.notDoneYet },
          { name: 'pin', label: folder.pinned ? S.unpin : S.pin },
          { name: 'longpress', label: S.ideaFan.options },
        ]}
        onAccessibilityAction={(e) => {
          const a = e.nativeEvent.actionName;
          if (a === 'activate') actions.onOpen();
          else if (a === 'done') actions.onDone();
          else if (a === 'pin') actions.onPin();
          else holdAtCentre();
        }}
        style={look}
      >
        <View ref={box} collapsable={false}>
          <Body {...props} />
        </View>
      </Animated.View>
    </GestureDetector>
  );
}

/** Re-renders only when what it shows changes (handlers close over the same folder). */
export const FolderCard = memo(function FolderCard(props: CardProps) {
  const { folder, selectMode, onToggle, actions } = props;
  const urgency = URGENCY.find((u) => u.gravity === folder.gravity)?.key;
  const kind = folder.kind === 'habit' ? S.habitFolder : folder.kind === 'task' ? S.taskFolder : null;
  const label = [folder.title || S.untitled, urgency ? urgency[0].toUpperCase() + urgency.slice(1) : null, kind, props.when, props.firstLine].filter(Boolean).join(', ');
  if (selectMode) {
    const toggle = (
      <Pressable accessibilityLabel={label} accessibilityState={{ selected: props.selected }} haptic="select" onPress={onToggle} style={props.onDrag ? { flex: 1 } : undefined}>
        <Body {...props} />
      </Pressable>
    );
    if (!props.onDrag) return toggle;
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', marginRight: -SPACE.s }}>
        {toggle}
        <Handle onDrag={props.onDrag} onMove={actions.onMove} onPin={folder.pinned ? undefined : actions.onPin} />
      </View>
    );
  }
  return <Openable {...props} label={label} />;
}, (a, b) =>
  a.folder === b.folder && a.firstLine === b.firstLine && a.when === b.when && a.selectMode === b.selectMode &&
  a.selected === b.selected && a.spaces.length === b.spaces.length && a.spaces.every((s, i) => s === b.spaces[i]) &&
  !!a.actions.onMove === !!b.actions.onMove && !!a.onDrag === !!b.onDrag);
