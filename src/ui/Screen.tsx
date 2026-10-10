import { forwardRef, type ReactNode } from 'react';
import { ScrollView, View, type ScrollViewProps } from 'react-native';
import { ORB_DEFAULT, ORB_MARGIN } from '../logic/orb/geometry';
import { PAGE_MARGIN, SPACE } from '../design/space';
import { useTheme } from './ThemeProvider';
import { firstScreenDrawn } from '../logic/app/ready';
import { Text } from './Text';

/** Room at the bottom for the orb at its home spot (bottom centre), so the last item can scroll clear of it. */
export const ORB_ROOM = ORB_DEFAULT + ORB_MARGIN * 4;

type Props = {
  title?: string;
  /** Beside the title (e.g. Select). */
  right?: ReactNode;
  /** Sheets don't need room for the orb — it's hidden behind them. */
  noLane?: boolean;
  children: ReactNode;
} & Omit<ScrollViewProps, 'children'>;

/** A page: ground color, the orb's lane, an optional large title, one scroll. */
export const Screen = forwardRef<ScrollView, Props>(function Screen({ title, right, noLane, children, ...scroll }, ref) {
  const { p } = useTheme();
  return (
    <ScrollView
      ref={ref}
      style={{ flex: 1, backgroundColor: p.ground }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ paddingHorizontal: PAGE_MARGIN, paddingTop: SPACE.xl, paddingBottom: noLane ? SPACE.xxxl * 2 : ORB_ROOM + SPACE.xxxl }}
      keyboardDismissMode="interactive"
      onLayout={firstScreenDrawn}
      {...scroll}
    >
      {title ? (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: SPACE.l, gap: SPACE.m }}>
          <Text variant="largeTitle" accessibilityRole="header" style={{ flexShrink: 1 }}>
            {title}
          </Text>
          {right}
        </View>
      ) : null}
      {children}
    </ScrollView>
  );
});
