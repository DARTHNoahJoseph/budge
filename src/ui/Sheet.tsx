import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { PAGE_MARGIN, SPACE } from '../design/space';
import { Pressable } from './Pressable';
import { Text } from './Text';
import { ToastHost } from './Toast';
import { useTheme } from './ThemeProvider';
import { S } from '../strings';

/**
 * A sheet's page: title + Done on one row, one scroll, its own toast host. The title row is the scroll's first
 * child, pinned (sticky): in a form sheet with detents, iOS lays the sheet's scroll view out from the top, so a
 * title row placed above it is drawn underneath the content.
 */
export function Sheet({ title, onDone, children }: { title: string; onDone: () => void; children: ReactNode }) {
  const { p } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: p.ground }}>
      <ScrollView stickyHeaderIndices={[0]} contentContainerStyle={{ paddingBottom: SPACE.xxxl * 3 }} keyboardShouldPersistTaps="handled">
        <View
          style={{
            flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: p.ground,
            paddingHorizontal: PAGE_MARGIN, paddingTop: SPACE.l, paddingBottom: SPACE.s,
          }}
        >
          <Text variant="title2" accessibilityRole="header" style={{ flexShrink: 1 }}>{title}</Text>
          <Pressable accessibilityLabel={S.done} haptic="light" onPress={onDone} style={{ paddingHorizontal: SPACE.s }}>
            <Text variant="headline" color="accentBright">{S.done}</Text>
          </Pressable>
        </View>
        <View style={{ paddingHorizontal: PAGE_MARGIN, paddingTop: SPACE.s, gap: SPACE.l }}>{children}</View>
      </ScrollView>
      <ToastHost />
    </View>
  );
}
