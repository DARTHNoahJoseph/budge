import { Text as RNText, type TextProps } from 'react-native';
import { FONTS, TYPE, type TypeVariant } from '../design/type';
import type { Palette } from '../design/palette';
import { parseTextPrefs, faceOf, scaleOf } from '../logic/theme/textPrefs';
import { useStoreState } from '../data/StoreProvider';
import { useTheme } from './ThemeProvider';

const HEADINGS = new Set<TypeVariant>(['largeTitle', 'title', 'title2']);
const WEIGHT: Record<keyof typeof FONTS, '400' | '500' | '600' | '700'> = {
  ui: '400', uiMedium: '500', uiBold: '700', display: '600',
};

/** Settings → Customize: Budge 2's own type by default; another face and a size scale when chosen. */
function useTextPrefs() {
  const raw = useStoreState((s) => s.kv['text.v1']);
  try {
    return parseTextPrefs(raw ? JSON.parse(raw) : null);
  } catch {
    return parseTextPrefs(null);
  }
}

/** Dynamic Type is always on and never capped: layouts must wrap, not clip. */
export function Text({ variant = 'body', color = 'ink', style, ...rest }: TextProps & { variant?: TypeVariant; color?: keyof Palette }) {
  const { p } = useTheme();
  const prefs = useTextPrefs();
  const t = TYPE[variant];
  const scale = scaleOf(prefs.size);
  let fontFamily: string | undefined = FONTS[t.font];
  let fontWeight: '400' | '500' | '600' | '700' | undefined;
  if (prefs.face !== 'budge') {
    const face = faceOf(prefs.face);
    fontFamily = HEADINGS.has(variant) ? face.nativeHeading : face.nativeBody;
    if (!fontFamily) fontWeight = WEIGHT[t.font];
  }
  return (
    <RNText
      allowFontScaling
      {...rest}
      style={[{ fontFamily, fontWeight, fontSize: t.size * scale, lineHeight: t.lineHeight * scale, color: p[color] }, style]}
    />
  );
}
