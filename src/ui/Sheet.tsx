import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { PAGE_MARGIN, SPACE } from '../design/space';
import { Pressable } from './Pressable';
import { Text } from './Text';
import { ToastHost } from './Toast';
import { useTheme } from './ThemeProvider';
import { S } from '../strings';

/** A sheet's page: title + Done on one row, one scroll, its own toast host. */
export function Sheet({ title, onDone, children }: { title: string; onDone: () => void; children: ReactNode }) {
  const { p } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: p.ground }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: PAGE_MARGIN, paddingTop: SPACE.l }}>
        <Text variant="title2" accessibilityRole="header">{title}</Text>
        <Pressable accessibilityLabel={S.done} haptic="light" onPress={onDone} style={{ paddingHorizontal: SPACE.s }}>
          <Text variant="headline" color="accentBright">{S.done}</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ padding: PAGE_MARGIN, gap: SPACE.l, paddingBottom: SPACE.xxxl * 3 }} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
      <ToastHost />
    </View>
  );
}
