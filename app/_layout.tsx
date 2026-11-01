const coldStart = performance.now();

import { useEffect, useRef, useState } from 'react';
import { Stack, usePathname, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useFonts, Rubik_400Regular, Rubik_500Medium, Rubik_700Bold, Rubik_900Black } from '@expo-google-fonts/rubik';
import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces';
import { StoreProvider } from '../src/data/StoreProvider';
import { ThemeProvider, ToastHost, toast, useTheme } from '../src/ui';
import { useReduceMotion } from '../src/design/useMotion';
import { INTRO_FALL_DELAY_MS, INTRO_FALL_MS, introEndsAt } from '../src/logic/app/opening';
import { S } from '../src/strings';
import { OrbLayer } from '../src/orb/OrbLayer';
import { firstScreenDrawn, onFirstScreen } from '../src/logic/app/ready';
import { restoreTarget, tabOf } from '../src/logic/app/restore';
import { useTouches } from '../src/touches/useTouches';
import { useShakeToUndo } from '../src/touches/useShakeToUndo';
import { useGlance } from '../src/widgets/useGlance';
import { useSharedIn } from '../src/widgets/useSharedIn';
import { launchSteps } from '../src/logic/app/firstRun';
import { APP_VERSION } from '../src/settings/whatsNew';
import { useStore } from '../src/data/StoreProvider';
import { LOCK_KEY, LockGate } from '../src/lock/LockGate';

SplashScreen.preventAutoHideAsync().catch(() => {});

function Shell() {
  const { p, name } = useTheme();
  const [drawn, setDrawn] = useState(false);
  const store = useStore();
  const router = useRouter();
  const pathname = usePathname();
  useTouches();
  useShakeToUndo();
  useGlance();
  useSharedIn();
  // Locked: nothing opens over the lock (restoring the last folder, What's new) until it's unlocked.
  const [locked, setLocked] = useState(() => store.getState().kv[LOCK_KEY] === '1');
  // A link opened while locked (budge2://capture) would put its sheet above the lock: send it away again.
  const lockedAt = useRef<string | null>(null);
  useEffect(() => {
    if (!locked) return void (lockedAt.current = null);
    if (lockedAt.current === null) lockedAt.current = pathname;
    else if (pathname !== lockedAt.current && router.canGoBack()) router.back();
  }, [locked, pathname, router]);

  // The opening (src/logic/app/opening.ts): it runs from launch for its length — never ending before the first
  // screen has drawn — or until a tap skips it. Nothing opens over it (the restored folder, onboarding, the update
  // note): those wait for it to end.
  const calm = useReduceMotion();
  const [timeUp, setTimeUp] = useState(false);
  const [skipped, setSkipped] = useState(false);
  useEffect(() => {
    if (!drawn) return;
    const wait = introEndsAt(coldStart, performance.now(), calm) - performance.now();
    const t = setTimeout(() => setTimeUp(true), Math.max(0, wait));
    return () => clearTimeout(t);
  }, [drawn, calm]);
  const introDone = drawn && (timeUp || skipped);

  // Reopen where you left it: the last tab, then the folder that was open.
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    if (!drawn || restored || locked) return;
    setRestored(true);
    // The tab comes back at once, under the opening's blanket, so nothing moves once it lifts.
    const t = restoreTarget(store.getState().kv, (id) => !!store.getState().folders[id]);
    if (t.tab !== '/') router.navigate(t.tab);
  }, [drawn, restored, locked, store, router]);
  // What opens over the page waits for the opening to end: onboarding, the folder that was open, the update note.
  // A ref, not state: setting it must not re-run this effect (its cleanup would cancel the update note).
  const launched = useRef(false);
  useEffect(() => {
    if (!introDone || !restored || launched.current || locked) return;
    launched.current = true;
    const s = store.getState();
    const steps = launchSteps({
      onboarded: s.kv['onboarded'] === '1',
      whatsNewSeen: s.kv['whatsnew.seen'] ?? null,
      folderCount: Object.keys(s.folders).length,
      version: APP_VERSION,
    });
    if (steps.onboard) return void router.replace('/onboarding');
    if (steps.markOnboarded) store.setKv('onboarded', '1');
    // Updated: a quiet note once the orb has landed (What's new lives in Settings), not a sheet over the page.
    // No cleanup: the shell never unmounts, and a re-run (the router changing as the folder opens) mustn't cancel it.
    if (steps.whatsNew) {
      store.setKv('whatsnew.seen', APP_VERSION);
      setTimeout(
        () => toast(S.updatedTo(APP_VERSION), { label: S.whatsNewAction, onPress: () => router.push('/settings') }),
        INTRO_FALL_DELAY_MS + INTRO_FALL_MS + 300,
      );
    }
    const t = restoreTarget(s.kv, (id) => !!s.folders[id]);
    if (t.folder) router.push({ pathname: '/folder/[id]', params: { id: t.folder } });
  }, [introDone, restored, locked, store, router]);
  useEffect(() => {
    const tab = tabOf(pathname);
    if (restored && tab && store.getState().kv['nav.tab'] !== tab) store.setKv('nav.tab', tab);
  }, [pathname, restored, store]);
  useEffect(() => {
    const off = onFirstScreen(() => {
      setDrawn(true);
      if (__DEV__) console.log('[b2] cold start ms', Math.round(performance.now() - coldStart));
    });
    // Whatever screen opens first (a link, a missing route), the first screen counts as drawn within 1.5 s.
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
        {/* A new idea is the folder card itself (app/capture.tsx), drawn the same way. */}
        <Stack.Screen
          name="capture"
          options={{ presentation: 'transparentModal', animation: 'none', gestureEnabled: false, contentStyle: { backgroundColor: 'transparent' } }}
        />
        <Stack.Screen name="settings" options={{ presentation: 'pageSheet' }} />
        <Stack.Screen name="search" options={{ presentation: 'pageSheet' }} />
        <Stack.Screen name="tell" options={{ presentation: 'pageSheet' }} />
        <Stack.Screen name="spaces" options={{ presentation: 'pageSheet' }} />
        <Stack.Screen
          name="folder-spaces/[id]"
          options={{ presentation: 'formSheet', sheetAllowedDetents: [0.4, 0.8], sheetGrabberVisible: true, sheetCornerRadius: 22 }}
        />
        {/* The folder card draws its own scrim and rise over whatever screen it came from. */}
        <Stack.Screen
          name="folder/[id]"
          options={{ presentation: 'transparentModal', animation: 'none', gestureEnabled: false, contentStyle: { backgroundColor: 'transparent' } }}
        />
        <Stack.Screen name="onboarding" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
      </Stack>
      <OrbLayer loading={!introDone} onSkip={() => setSkipped(true)} />
      <ToastHost />
      <LockGate onChange={setLocked} />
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
