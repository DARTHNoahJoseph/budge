import { Text as RNText, type TextProps } from 'react-native';
import { FONTS, TYPE, type TypeVariant } from '../design/type';
import type { Palette } from '../design/palette';
import { useTheme } from './ThemeProvider';

/** Dynamic Type is always on and never capped: layouts must wrap, not clip. */
export function Text({ variant = 'body', color = 'ink', style, ...rest }: TextProps & { variant?: TypeVariant; color?: keyof Palette }) {
  const { p } = useTheme();
  const t = TYPE[variant];
  return (
    <RNText
      allowFontScaling
      {...rest}
      style={[{ fontFamily: FONTS[t.font], fontSize: t.size, lineHeight: t.lineHeight, color: p[color] }, style]}
    />
  );
}
