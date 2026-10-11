import { View } from 'react-native';
import { RADIUS, SPACE } from '../design/space';
import { Pressable } from './Pressable';
import { Text } from './Text';
import { useTheme } from './ThemeProvider';

/** A pill. Selected = ink fill. An optional color dot says which Space or character it belongs to. */
export function Chip({
  label, selected = false, hot = false, color, onPress, onLongPress, accessibilityLabel,
}: {
  label: string; selected?: boolean; color?: string | null; onPress?: () => void; onLongPress?: () => void; accessibilityLabel?: string;
  /** Something dragged is over it (it would land here). */
  hot?: boolean;
}) {
  const { p } = useTheme();
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected }}
      haptic="select"
      onPress={onPress}
      onLongPress={onLongPress}
      style={{
        flexDirection: 'row', alignItems: 'center', gap: SPACE.s, minHeight: 36,
        paddingHorizontal: SPACE.m, borderRadius: RADIUS.l,
        backgroundColor: selected ? p.ink : p.surface, borderWidth: hot ? 2 : selected ? 0 : 0.5, borderColor: hot ? p.accentBright : p.line,
      }}
    >
      {color ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} /> : null}
      <Text variant="subhead" style={{ color: selected ? p.ground : p.ink }}>{label}</Text>
    </Pressable>
  );
}
