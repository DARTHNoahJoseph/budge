import type { ReactNode } from 'react';
import { ScrollView } from 'react-native';
import { PAGE_MARGIN, SPACE } from '../design/space';
import { useTheme } from './ThemeProvider';

export function Screen({ children }: { children: ReactNode }) {
  const { p } = useTheme();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: p.ground }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ paddingHorizontal: PAGE_MARGIN, paddingBottom: SPACE.xxxl * 3 }}
      keyboardDismissMode="interactive"
    >
      {children}
    </ScrollView>
  );
}
