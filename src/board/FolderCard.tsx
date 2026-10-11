/**
 * A folder on the board: color edge, title, first line, when it's scheduled,
 * its Spaces. Tap zooms into it; hold for a live preview and its menu (native).
 * In select mode it's a plain toggle.
 */
import { memo } from 'react';
import { View } from 'react-native';
import { Link } from 'expo-router';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { SymbolView } from 'expo-symbols';
import type { Folder, Space } from '../data/store';
import { RADIUS, SPACE } from '../design/space';
import { Pressable, Sym, Text, useTheme } from '../ui';
import { justPinned } from '../logic/app/recent';
import { S } from '../strings';

export type CardActions = {
  onPin: () => void;
  onDone: () => void;
  onSpaces: () => void;
  onDelete: () => void;
  onMove?: (to: 'top' | 'up' | 'down') => void;
};

/** Where the finger is while dragging a card: how far it has moved, and where it is on screen. */
export type DragAt = { dx: number; dy: number; x: number; y: number };
/** Hold the handle (Select), then drag: Home pins it, moves the pin, or adds it to a Space, where it's dropped. */
export type CardDrag = { start: () => void; move: (at: DragAt) => void; end: (at: DragAt | null) => void };

function Body({ folder, firstLine, when, spaces, selectMode, selected }: {
  folder: Folder; firstLine: string | null; when: string | null; spaces: Space[]; selectMode: boolean; selected: boolean;
}) {
  const { p } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row', backgroundColor: p.surface, borderRadius: RADIUS.m, overflow: 'hidden',
        borderWidth: selected ? 2 : 0, borderColor: p.accentBright,
      }}
    >
      <View style={{ width: 4, backgroundColor: folder.color ?? 'transparent' }} />
      <View style={{ flex: 1, paddingHorizontal: SPACE.l, paddingVertical: SPACE.m, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s }}>
          {folder.pinned ? <Sym name="pin.fill" size={13} tintColor={p.inkFaint} playIf={() => justPinned.take(folder.id, Date.now())} /> : null}
          {folder.symbol ? <SymbolView name={folder.symbol as never} size={17} tintColor={folder.color ?? p.accentBright} /> : null}
          <Text variant="headline" numberOfLines={2} style={{ flex: 1 }}>{folder.title || S.untitled}</Text>
          {selectMode ? (
            <Sym name={selected ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={selected ? p.accentBright : p.inkFaint} playOn={selected} />
          ) : null}
        </View>
        {firstLine ? <Text variant="subhead" color="inkSoft" numberOfLines={2}>{firstLine}</Text> : null}
        {when || spaces.length ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s, marginTop: 2 }}>
            {when ? <Text variant="footnote" color="accentBright">{when}</Text> : null}
            {spaces.map((sp) => (
              <View key={sp.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: sp.color }} />
                <Text variant="footnote" color="inkFaint">{sp.name}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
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

/** Re-renders only when what it shows changes (handlers close over the same folder). */
export const FolderCard = memo(function FolderCard(props: CardProps) {
  const { folder, selectMode, onToggle, actions } = props;
  const label = [folder.title || S.untitled, props.when, props.firstLine].filter(Boolean).join(', ');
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
  return (
    <Link href={{ pathname: '/folder/[id]', params: { id: folder.id } }} asChild>
      <Link.Trigger withAppleZoom>
        <Pressable accessibilityLabel={label} accessibilityHint="Opens the folder. Hold for more.">
          <Body {...props} />
        </Pressable>
      </Link.Trigger>
      <Link.Preview />
      <Link.Menu>
        <Link.MenuAction title={folder.pinned ? S.unpin : S.pin} icon={folder.pinned ? 'pin.slash' : 'pin'} onPress={actions.onPin} />
        {folder.pinned && actions.onMove ? (
          <Link.Menu title={S.moveTop} icon="arrow.up.and.down" displayInline>
            <Link.MenuAction title={S.moveTop} subtitle={S.dragPinsHint} icon="arrow.up.to.line" onPress={() => actions.onMove!('top')} />
            <Link.MenuAction title={S.moveUp} icon="arrow.up" onPress={() => actions.onMove!('up')} />
            <Link.MenuAction title={S.moveDown} icon="arrow.down" onPress={() => actions.onMove!('down')} />
          </Link.Menu>
        ) : null}
        <Link.MenuAction title={S.spacesAction} icon="square.grid.2x2" onPress={actions.onSpaces} />
        <Link.MenuAction title={folder.completedAt === null ? S.markDone : S.notDoneYet} icon={folder.completedAt === null ? 'checkmark.circle' : 'arrow.uturn.backward'} onPress={actions.onDone} />
        <Link.MenuAction title={S.delete} icon="trash" destructive onPress={actions.onDelete} />
      </Link.Menu>
    </Link>
  );
}, (a, b) =>
  a.folder === b.folder && a.firstLine === b.firstLine && a.when === b.when && a.selectMode === b.selectMode &&
  a.selected === b.selected && a.spaces.length === b.spaces.length && a.spaces.every((s, i) => s === b.spaces[i]) &&
  !!a.actions.onMove === !!b.actions.onMove && !!a.onDrag === !!b.onDrag);
