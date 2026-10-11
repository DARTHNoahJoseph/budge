import { View } from 'react-native';
import { CHARACTER } from '../design/palette';
import { haptic } from '../design/haptics';
import { SPACE } from '../design/space';
import { Pressable } from './Pressable';
import { useTheme } from './ThemeProvider';
import { S } from '../strings';

/** The wordmark's colors, by name (Spaces, folders, Home's color filter). */
export const COLORS: { name: string; hex: string }[] = [
  { name: 'Amber', hex: CHARACTER.nudge },
  { name: 'Green', hex: CHARACTER.mudge },
  { name: 'Teal', hex: CHARACTER.budge },
  { name: 'Cyan', hex: CHARACTER.hudge },
  { name: 'Red', hex: CHARACTER.judge },
  { name: 'Violet', hex: CHARACTER.workspace },
];

/** The wordmark's colors, plus none. */
export function ColorDots({ value, onChange, allowNone = true }: { value: string | null; onChange: (c: string | null) => void; allowNone?: boolean }) {
  const { p } = useTheme();
  const options = allowNone ? [{ name: S.noColor, hex: null as string | null }, ...COLORS] : COLORS;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.xs }}>
      {options.map((c) => {
        const on = c.hex === value;
        return (
          <Pressable
            key={c.name}
            accessibilityLabel={c.name}
            accessibilityState={{ selected: on }}
            onPress={() => {
              haptic('select');
              onChange(c.hex);
            }}
            style={{ width: 44, alignItems: 'center' }}
          >
            <View
              style={{
                width: 28, height: 28, borderRadius: 14, backgroundColor: c.hex ?? p.surface,
                borderWidth: on ? 3 : c.hex ? 0 : 1, borderColor: on ? p.ink : p.line,
              }}
            />
          </Pressable>
        );
      })}
    </View>
  );
}
