import { forwardRef, memo } from 'react';
import { TextInput, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import type { Block } from '../data/store';
import { haptic } from '../design/haptics';
import { SPACE } from '../design/space';
import { Pressable, Text, useTextStyle, useTheme } from '../ui';
import { S } from '../strings';

type Props = {
  block: Block;
  onChange: (body: string) => void;
  onToggle: () => void;
  onReturn: () => void;
  onBackspaceEmpty: () => void;
  onFocus: () => void;
  /** Hold the handle, then drag: the screen moves the line where it's dropped. */
  onDrag?: { start: () => void; move: (dy: number) => void; end: (dy: number) => void };
  /** A heading: folded or not, how many lines it holds, and the toggle. */
  fold?: { folded: boolean; count: number; toggle: () => void };
};

/** One line of a folder: text, a heading, or a checklist item. Return makes the next line. */
export const BlockRow = memo(forwardRef<TextInput, Props>(function BlockRow({ block, onChange, onToggle, onReturn, onBackspaceEmpty, onFocus, onDrag, fold }, ref) {
  const { p } = useTheme();
  const t = useTextStyle(block.kind === 'heading' ? 'title2' : 'body');
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: SPACE.s }}>
      {onDrag ? (
        <GestureDetector
          gesture={Gesture.Pan()
            .activateAfterLongPress(200)
            .runOnJS(true)
            .onStart(() => onDrag.start())
            .onUpdate((e) => onDrag.move(e.translationY))
            .onEnd((e, ok) => onDrag.end(ok ? e.translationY : 0))}
        >
          <View accessibilityLabel={S.moveLine} style={{ width: 20, minHeight: 40, alignItems: 'center', justifyContent: 'center', marginLeft: -SPACE.xs }}>
            <SymbolView name="line.3.horizontal" size={13} tintColor={p.line} />
          </View>
        </GestureDetector>
      ) : null}
      {block.kind === 'check' ? (
        <Pressable
          accessibilityLabel={block.checked ? 'Checked' : 'Not checked'}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: block.checked }}
          onPress={() => {
            haptic('light');
            onToggle();
          }}
          style={{ width: 28, alignItems: 'center', minHeight: 40 }}
        >
          <SymbolView name={block.checked ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={block.checked ? p.done : p.inkFaint} />
        </Pressable>
      ) : null}
      <TextInput
        ref={ref}
        value={block.body}
        multiline
        submitBehavior="submit"
        inputAccessoryViewID="block-tools"
        onSubmitEditing={onReturn}
        onFocus={onFocus}
        onChangeText={onChange}
        onKeyPress={(e) => {
          if (e.nativeEvent.key === 'Backspace' && block.body === '') onBackspaceEmpty();
        }}
        placeholder={S.linePlaceholder}
        placeholderTextColor={p.inkFaint}
        accessibilityLabel={block.kind === 'heading' ? 'Heading' : block.kind === 'check' ? 'Checklist item' : 'Line'}
        style={{
          flex: 1, paddingVertical: SPACE.s, color: block.checked ? p.inkFaint : p.ink,
          textDecorationLine: block.checked ? 'line-through' : 'none',
          ...t,
        }}
      />
      {fold && (fold.count > 0 || fold.folded) ? (
        <Pressable
          accessibilityLabel={fold.folded ? S.unfold(fold.count) : S.fold}
          accessibilityState={{ expanded: !fold.folded }}
          haptic="select"
          onPress={fold.toggle}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 36, minHeight: 40, justifyContent: 'flex-end' }}
        >
          {fold.folded ? <Text variant="footnote" color="inkFaint">{fold.count}</Text> : null}
          <SymbolView name={fold.folded ? 'chevron.right' : 'chevron.down'} size={14} tintColor={p.inkFaint} />
        </Pressable>
      ) : null}
    </View>
  );
}), (a, b) => a.block === b.block && a.fold?.folded === b.fold?.folded && a.fold?.count === b.fold?.count);
