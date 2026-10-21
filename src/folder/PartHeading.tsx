/** A folder-card part's heading: ≈ 15 pt, uppercase, faint. No close buttons — the tab closes it. */
import { Text } from '../ui';
import { FONTS } from '../design/type';

export function PartHeading({ children }: { children: string }) {
  return (
    <Text accessibilityRole="header" variant="subhead" color="inkFaint" style={{ fontFamily: FONTS.uiMedium, letterSpacing: 1.2 }}>
      {children.toUpperCase()}
    </Text>
  );
}
