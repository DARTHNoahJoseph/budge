import { forwardRef, memo } from 'react';
import { TextInput, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import type { Block } from '../data/store';
import { haptic } from '../design/haptics';
import { FONTS, TYPE } from '../design/type';
import { SPACE } from '../design/space';
import { Pressable, useTheme } from '../ui';
import { S } from '../strings';

type Props = {
  block: Block;
  onChange: (body: string) => void;
  onToggle: () => void;
  onReturn: () => void;
  onBackspaceEmpty: () => void;
  onFocus: () => void;
};

/** One line of a folder: text, a heading, or a checklist item. Return makes the next line. */
export const BlockRow = memo(forwardRef<TextInput, Props>(function BlockRow({ block, onChange, onToggle, onReturn, onBackspaceEmpty, onFocus }, ref) {
  const { p } = useTheme();
  const t = block.kind === 'heading' ? TYPE.title2 : TYPE.body;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: SPACE.s }}>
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
          fontFamily: FONTS[t.font], fontSize: t.size, lineHeight: t.lineHeight,
        }}
      />
    </View>
  );
}), (a, b) => a.block === b.block);
