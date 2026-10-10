import { View } from 'react-native';
import { CHARACTER } from '../design/palette';
import { haptic } from '../design/haptics';
import { RADIUS, SPACE } from '../design/space';
import { Pressable } from './Pressable';
import { Text } from './Text';
import { useTheme } from './ThemeProvider';
import { S } from '../strings';

const TONES = [CHARACTER.nudge, CHARACTER.mudge, CHARACTER.budge, CHARACTER.hudge, CHARACTER.judge];

/** Five named levels in their characters' colors. Never a number, never a bar, never inferred. Tap the chosen one again to clear. */
export function GravityPicker({ value, onChange }: { value: number | null; onChange: (g: number | null) => void }) {
  const { p } = useTheme();
  return (
    <View style={{ gap: SPACE.s }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.xs }}>
        {S.gravityNames.map((name, i) => {
          const g = i + 1;
          const on = value === g;
          return (
            <Pressable
              key={name}
              accessibilityLabel={name}
              accessibilityState={{ selected: on }}
              onPress={() => {
                haptic('select');
                onChange(on ? null : g);
              }}
              style={{
                paddingHorizontal: SPACE.m, borderRadius: RADIUS.l, minHeight: 36,
                backgroundColor: on ? TONES[i] : p.surface, borderWidth: on ? 0 : 0.5, borderColor: p.line,
              }}
            >
              <Text variant="subhead" style={{ color: on ? '#FFFFFF' : p.ink }}>{name}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text variant="footnote" color="inkSoft">{S.gravityHelp}</Text>
    </View>
  );
}
