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
import { onFirstScreen } from '../src/ready';

SplashScreen.preventAutoHideAsync().catch(() => {});

function Shell() {
  const { p, name } = useTheme();
  const [drawn, setDrawn] = useState(false);
  useEffect(
    () =>
      onFirstScreen(() => {
        setDrawn(true);
        if (__DEV__) console.log('[b2] cold start ms', Math.round(performance.now() - coldStart));
      }),
    [],
  );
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
