const coldStart = performance.now();

import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useFonts, Rubik_400Regular, Rubik_500Medium, Rubik_700Bold, Rubik_900Black } from '@expo-google-fonts/rubik';
import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces';
import { StoreProvider } from '../src/data/StoreProvider';
import { ThemeProvider, ToastHost, useTheme } from '../src/ui';
import { OrbLayer } from '../src/orb/OrbLayer';
import { firstScreenDrawn, onFirstScreen } from '../src/logic/app/ready';

SplashScreen.preventAutoHideAsync().catch(() => {});

function Shell() {
  const { p, name } = useTheme();
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const off = onFirstScreen(() => {
      setDrawn(true);
      if (__DEV__) console.log('[b2] cold start ms', Math.round(performance.now() - coldStart));
    });
    // Whatever screen opens first (a link, a missing route), the loading orb never outstays 1.5 s.
    const fallback = setTimeout(firstScreenDrawn, 1500);
    return () => {
      off();
      clearTimeout(fallback);
    };
  }, []);
  return (
    <>
      <StatusBar style={name === 'light' ? 'dark' : 'light'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: p.ground } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="capture"
          options={{ presentation: 'formSheet', sheetAllowedDetents: [0.5, 1], sheetGrabberVisible: true, sheetCornerRadius: 22 }}
        />
        <Stack.Screen name="settings" options={{ presentation: 'pageSheet' }} />
        <Stack.Screen name="search" options={{ presentation: 'pageSheet' }} />
        <Stack.Screen name="spaces" options={{ presentation: 'pageSheet' }} />
        <Stack.Screen
          name="folder-spaces/[id]"
          options={{ presentation: 'formSheet', sheetAllowedDetents: [0.4, 0.8], sheetGrabberVisible: true, sheetCornerRadius: 22 }}
        />
        <Stack.Screen name="folder/[id]" />
      </Stack>
      <OrbLayer loading={!drawn} />
      <ToastHost />
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({ Rubik_400Regular, Rubik_500Medium, Rubik_700Bold, Rubik_900Black, Fraunces_600SemiBold });
  useEffect(() => {
    if (fontsLoaded) SplashScreen.hideAsync().catch(() => {});
  }, [fontsLoaded]);
  if (!fontsLoaded) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StoreProvider>
        <ThemeProvider>
          <Shell />
        </ThemeProvider>
      </StoreProvider>
    </GestureHandlerRootView>
  );
}
