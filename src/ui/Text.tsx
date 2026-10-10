import { Text as RNText, type TextProps } from 'react-native';
import type { TypeVariant } from '../design/type';
import type { Palette } from '../design/palette';
import { textStyle, useTheme } from './ThemeProvider';

/** Dynamic Type is always on and never capped: layouts must wrap, not clip. Typeface and size from Settings → Customize. */
export function Text({ variant = 'body', color = 'ink', style, ...rest }: TextProps & { variant?: TypeVariant; color?: keyof Palette }) {
  const { p, text } = useTheme();
  return <RNText allowFontScaling {...rest} style={[{ ...textStyle(variant, text), color: p[color] }, style]} />;
}
