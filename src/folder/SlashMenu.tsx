import { View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import type { BlockKind } from '../data/store';
import { RADIUS, SPACE } from '../design/space';
import { Pressable, Text, useTheme } from '../ui';
import { S } from '../strings';

/** Each kind, with what you can type at the start of a line instead (the menu teaches it, as Linear's do). */
const ITEMS: { kind: BlockKind; symbol: string; typed?: string }[] = [
  { kind: 'text', symbol: 'text.alignleft' },
  { kind: 'heading', symbol: 'textformat.size', typed: '#' },
  { kind: 'check', symbol: 'checklist', typed: '[]' },
];

/** What "/" offers: the three kinds of line, filtered by what's typed after the slash. */
export function SlashMenu({ query, onPick }: { query: string; onPick: (k: BlockKind) => void }) {
  const { p } = useTheme();
  const q = query.toLowerCase();
  const items = ITEMS.filter((i) => S.slash[i.kind].toLowerCase().startsWith(q));
  if (!items.length) return null;
  return (
    <View style={{ backgroundColor: p.surface, borderRadius: RADIUS.m, borderWidth: 0.5, borderColor: p.line, padding: SPACE.xs, marginLeft: SPACE.xxl }}>
      {items.map((i) => (
        <Pressable
          key={i.kind}
          accessibilityLabel={S.slash[i.kind]}
          haptic="select"
          onPress={() => onPick(i.kind)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.m, paddingHorizontal: SPACE.m }}
        >
          <SymbolView name={i.symbol as never} size={18} tintColor={p.inkSoft} />
          <Text variant="callout" style={{ flex: 1 }}>{S.slash[i.kind]}</Text>
          {i.typed ? <Text variant="footnote" color="inkSoft" importantForAccessibility="no">{i.typed}</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}
