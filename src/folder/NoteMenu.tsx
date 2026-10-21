/**
 * A note's small menu, under the note after a hold (≈ 0.5 s): Make it a subtask / Make it a note, Pin to top / Unpin,
 * Edit, Delete (undoable), Cancel. It fades in (a crossfade either way, so Reduce Motion needs nothing else).
 */
import { useEffect } from 'react';
import { AccessibilityInfo } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import type { Block } from '../data/store';
import { CROSSFADE_MS } from '../design/motion';
import { FONTS } from '../design/type';
import { RADIUS, SPACE } from '../design/space';
import { Pressable, Text, useTheme } from '../ui';
import { S } from '../strings';

type Props = {
  block: Block;
  onKind: () => void;
  onPin: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onCancel: () => void;
};

export function NoteMenu({ block, onKind, onPin, onEdit, onDelete, onCancel }: Props) {
  const { p } = useTheme();
  // VoiceOver hears that the menu is open (it's right after the note).
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(S.card.note.options);
  }, []);

  const option = (label: string, onPress: () => void, tone: 'plain' | 'stop' | 'soft' = 'plain') => (
    <Pressable
      key={label}
      accessibilityLabel={label}
      haptic="light"
      onPress={onPress}
      style={{ backgroundColor: p.ground, borderRadius: RADIUS.s, paddingHorizontal: SPACE.m, minHeight: 36 }}
    >
      <Text variant="subhead" color={tone === 'stop' ? 'stop' : tone === 'soft' ? 'inkSoft' : 'ink'} style={tone === 'soft' ? undefined : { fontFamily: FONTS.uiMedium }}>
        {label}
      </Text>
    </Pressable>
  );

  return (
    <Animated.View
      entering={FadeIn.duration(CROSSFADE_MS)}
      accessibilityLabel={S.card.note.options}
      style={{
        flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s, padding: SPACE.s, borderRadius: RADIUS.m,
        backgroundColor: p.surface, borderWidth: 1, borderColor: p.line,
        shadowColor: '#000', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.14, shadowRadius: 10,
      }}
    >
      {option(block.kind === 'check' ? S.card.note.makeNote : S.card.note.makeSubtask, onKind)}
      {option(block.pinned ? S.card.note.unpin : S.card.note.pin, onPin)}
      {option(S.card.note.edit, onEdit)}
      {option(S.card.note.delete, onDelete, 'stop')}
      {option(S.card.note.cancel, onCancel, 'soft')}
    </Animated.View>
  );
}
