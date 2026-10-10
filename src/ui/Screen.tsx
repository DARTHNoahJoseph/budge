import type { ReactNode } from 'react';
import { ScrollView } from 'react-native';
import { ORB_DEFAULT, ORB_MARGIN } from '../logic/orb/geometry';
import { PAGE_MARGIN, SPACE } from '../design/space';
import { useTheme } from './ThemeProvider';
import { firstScreenDrawn } from '../logic/app/ready';
import { Text } from './Text';

/** Room at the top for the orb at its default size and spot, so it never sits on a title. */
export const ORB_LANE = ORB_DEFAULT + ORB_MARGIN;

/** A page: ground color, the orb's lane, an optional large title, one scroll. */
export function Screen({ title, children }: { title?: string; children: ReactNode }) {
  const { p } = useTheme();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: p.ground }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ paddingHorizontal: PAGE_MARGIN, paddingTop: ORB_LANE, paddingBottom: SPACE.xxxl * 3 }}
      keyboardDismissMode="interactive"
      onLayout={firstScreenDrawn}
    >
      {title ? (
        <Text variant="largeTitle" accessibilityRole="header" style={{ marginBottom: SPACE.l }}>
          {title}
        </Text>
      ) : null}
      {children}
    </ScrollView>
  );
}
