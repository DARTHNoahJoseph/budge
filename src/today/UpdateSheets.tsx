/** Updates that need you, as sheets: tap the right side for the next, the left for the one before; a segment per sheet shows where you are. */
import { useState } from 'react';
import { View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import type { TodayUpdate } from '../logic/today/payload';
import type { Grouped } from '../logic/updates/group';
import { RADIUS, SPACE } from '../design/space';
import { Pressable, Text, useTheme } from '../ui';
import { haptic } from '../design/haptics';
import { S } from '../strings';

export function UpdateSheets({ updates, onDismiss, unseen = [], onLooked }: {
  updates: Grouped<TodayUpdate>[]; onDismiss: (id: string) => void;
  /** New since Today was last opened: a teal segment and a quiet dot, until you step past it. */
  unseen?: string[]; onLooked?: (id: string) => void;
}) {
  const { p } = useTheme();
  const [i, setI] = useState(0);
  if (!updates.length) return null;
  const at = Math.min(i, updates.length - 1);
  const u = updates[at];
  const step = (d: number) => {
    const n = Math.max(0, Math.min(updates.length - 1, at + d));
    if (n !== at) {
      haptic('select');
      onLooked?.(u.id);
      setI(n);
    }
  };
  return (
    <View style={{ backgroundColor: p.surface, borderRadius: RADIUS.l, padding: SPACE.l, gap: SPACE.s }} accessible={false}>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {updates.map((x, k) => (
          <View key={x.id} style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: k === at ? p.ink : unseen.includes(x.id) ? p.accentBright : p.line }} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.xs }}>
          {unseen.includes(u.id) ? <View accessibilityLabel={S.newUpdate} style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: p.accentBright }} /> : null}
          <Text variant="footnote" color={u.urgency === 'today' ? 'accentBright' : 'inkSoft'}>{u.urgencyLabel.toUpperCase()}</Text>
        </View>
        <Pressable accessibilityLabel={S.dismiss} onPress={() => (onLooked?.(u.id), onDismiss(u.id))} style={{ paddingHorizontal: SPACE.xs }}>
          <SymbolView name="xmark" size={14} tintColor={p.inkFaint} />
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row' }}>
        <Pressable accessibilityLabel={S.a11y.prevUpdate} onPress={() => step(-1)} style={{ flex: 1 }}>
          <Text variant="headline">{u.title}</Text>
          <Text variant="callout" color="inkSoft" style={{ marginTop: 2 }}>{u.description}</Text>
        </Pressable>
        {updates.length > 1 ? (
          <Pressable accessibilityLabel={S.a11y.nextUpdate} onPress={() => step(1)} style={{ width: 56, alignItems: 'flex-end' }}>
            <SymbolView name="chevron.right" size={16} tintColor={p.inkFaint} />
          </Pressable>
        ) : null}
      </View>
      <Text variant="caption" color="inkFaint">{u.group ? S.groupFor(u.group.index + 1, u.group.count, u.group.title) : u.source.name}</Text>
    </View>
  );
}
