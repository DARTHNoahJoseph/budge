import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { Appearance, useColorScheme } from 'react-native';
import * as SystemUI from 'expo-system-ui';
import { PALETTES, type Palette, type ThemeName } from '../design/palette';
import { gravityShades, paletteFor, parseColorway, type ColorwayId, type Shade } from '../design/colorway';
import { FONTS, TYPE, type TypeVariant } from '../design/type';
import { faceOf, parseTextPrefs, scaleOf, type TextPrefs } from '../logic/theme/textPrefs';
import { useStoreState } from '../data/StoreProvider';

export type ThemeChoice = 'system' | ThemeName;
type Theme = { name: ThemeName; colorway: ColorwayId; p: Palette; gravity: Shade[]; text: TextPrefs };

const ThemeContext = createContext<Theme>({
  name: 'light', colorway: 'original', p: PALETTES.light, gravity: gravityShades('light', 'original'), text: parseTextPrefs(null),
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const choice = (useStoreState((s) => s.kv['theme']) ?? 'system') as ThemeChoice;
  const scheme = useColorScheme();
  const name: ThemeName = choice === 'system' ? (scheme === 'dark' ? 'dark' : 'light') : choice;
  const colorway = parseColorway(useStoreState((s) => s.kv['colorway']));
  const textRaw = useStoreState((s) => s.kv['text.v1']);
  const text = useMemo(() => {
    try {
      return parseTextPrefs(textRaw ? JSON.parse(textRaw) : null);
    } catch {
      return parseTextPrefs(null);
    }
  }, [textRaw]);
  const theme = useMemo(() => ({ name, colorway, p: paletteFor(name, colorway), gravity: gravityShades(name, colorway), text }), [name, colorway, text]);
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(theme.p.ground).catch(() => {});
  }, [theme]);
  // The keyboard, native sheets and the tab bar follow an in-app choice too.
  useEffect(() => {
    Appearance.setColorScheme(choice === 'system' ? 'unspecified' : choice === 'light' ? 'light' : 'dark');
  }, [choice]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export const useTheme = (): Theme => useContext(ThemeContext);

const HEADINGS = new Set<TypeVariant>(['largeTitle', 'title', 'title2']);
const WEIGHT: Record<keyof typeof FONTS, '400' | '500' | '600' | '700'> = { ui: '400', uiMedium: '500', uiBold: '700', display: '600' };

/** The font for a type variant under Settings → Customize — for Text and for editable text alike. */
export function textStyle(variant: TypeVariant, prefs: TextPrefs) {
  const t = TYPE[variant];
  const scale = scaleOf(prefs.size);
  let fontFamily: string | undefined = FONTS[t.font];
  let fontWeight: '400' | '500' | '600' | '700' | undefined;
  if (prefs.face !== 'budge') {
    const face = faceOf(prefs.face);
    fontFamily = HEADINGS.has(variant) ? face.nativeHeading : face.nativeBody;
    fontWeight = WEIGHT[t.font]; // a system or Georgia face still gets the variant's weight
  }
  return { fontFamily, fontWeight, fontSize: t.size * scale, lineHeight: t.lineHeight * scale };
}

export function useTextStyle(variant: TypeVariant) {
  return textStyle(variant, useTheme().text);
}
