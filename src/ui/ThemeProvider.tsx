import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { Appearance, useColorScheme } from 'react-native';
import * as SystemUI from 'expo-system-ui';
import { PALETTES, type Palette, type ThemeName } from '../design/palette';
import { useStoreState } from '../data/StoreProvider';

export type ThemeChoice = 'system' | ThemeName;
type Theme = { name: ThemeName; p: Palette };

const ThemeContext = createContext<Theme>({ name: 'light', p: PALETTES.light });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const choice = (useStoreState((s) => s.kv['theme']) ?? 'system') as ThemeChoice;
  const scheme = useColorScheme();
  const name: ThemeName = choice === 'system' ? (scheme === 'dark' ? 'dark' : 'light') : choice;
  const theme = useMemo(() => ({ name, p: PALETTES[name] }), [name]);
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
