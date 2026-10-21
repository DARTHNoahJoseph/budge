/**
 * Urgency: five chips, Judge first (Judge · now … Nudge · whenever), each outlined in its color, the chosen one
 * filled. Tapping the chosen one again clears it. Urgency is the folder's only color (setUrgency writes both, one Undo).
 */
import { View } from 'react-native';
import { useStore, useStoreState } from '../data/StoreProvider';
import { FONTS } from '../design/type';
import { SPACE } from '../design/space';
import { URGENCY } from '../logic/folder/urgency';
import { Pressable, Text, useTheme } from '../ui';
import { PartHeading } from './PartHeading';
import { S } from '../strings';

export function UrgencyPart({ folderId }: { folderId: string }) {
  const store = useStore();
  const { p } = useTheme();
  const gravity = useStoreState((s) => s.folders[folderId]?.gravity ?? null);
  return (
    <View style={{ gap: SPACE.m }}>
      <PartHeading>{S.card.tabs.urgency}</PartHeading>
      <View style={{ gap: SPACE.s }}>
        {[...URGENCY].reverse().map((u) => {
          const on = gravity === u.gravity;
          const name = S.gravityNames[u.gravity - 1];
          const hint = S.card.urgencyHints[u.gravity - 1];
          return (
            <Pressable
              key={u.key}
              accessibilityLabel={`${name}, ${hint}`}
              accessibilityState={{ selected: on }}
              haptic="select"
              onPress={() => store.setUrgency(folderId, on ? null : u.gravity)}
              style={{
                flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: SPACE.m,
                paddingVertical: 10, paddingHorizontal: SPACE.m, borderRadius: 12, borderWidth: 2, borderColor: u.color,
                backgroundColor: on ? u.color : 'transparent',
              }}
            >
              <Text variant="callout" style={{ fontFamily: FONTS.uiMedium, color: on ? '#FFFFFF' : p.ink }}>{name}</Text>
              <Text variant="footnote" style={{ flexShrink: 1, textAlign: 'right', color: on ? 'rgba(255,255,255,0.85)' : p.inkFaint }}>{hint}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text variant="footnote" color="inkFaint">{S.card.urgencyHelp}</Text>
    </View>
  );
}
