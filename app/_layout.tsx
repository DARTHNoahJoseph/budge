const coldStart = performance.now();

import { useEffect, useRef, useState } from 'react';
import { Stack, usePathname, useRouter, type ErrorBoundaryProps } from 'expo-router';
import { Alert, Pressable, ScrollView, Share, Text, View } from 'react-native';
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

/** Why the app last went down (a JavaScript error), kept for the next launch. */
const CRASH_KEY = 'crash.last';
/** 'starting' until a launch has run this long without going down, then 'ok'. */
const LAUNCH_KEY = 'launch.state';
const STEADY_MS = 15_000;

/**
 * Anything that breaks while drawing: the error on screen (selectable, to send), and Try again — never a silent quit.
 * Plain React Native only, so it can't fail the way the app just did.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const text = `${error.message}\n\n${(error.stack ?? '').slice(0, 1500)}`;
  return (
    <View style={{ flex: 1, backgroundColor: '#0B1614', paddingTop: 80, paddingHorizontal: 20, gap: 16 }}>
      <Text style={{ color: '#EAEFEC', fontSize: 24, fontWeight: '700' }}>Budge hit a problem</Text>
      <Text style={{ color: '#A9BDB6', fontSize: 15 }}>Nothing you saved is lost. Send this to get it fixed, then try again.</Text>
      <ScrollView style={{ maxHeight: 360, backgroundColor: '#0F1E1A', borderRadius: 12, padding: 12 }}>
        <Text selectable style={{ color: '#EAEFEC', fontSize: 12, fontFamily: 'Menlo' }}>{text}</Text>
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Pressable accessibilityRole="button" onPress={() => void Share.share({ message: `Budge ${APP_VERSION}\n${text}` }).catch(() => {})} style={{ backgroundColor: '#1E8F76', borderRadius: 14, paddingHorizontal: 18, paddingVertical: 12 }}>
          <Text style={{ color: '#FFFFFF', fontSize: 17, fontWeight: '600' }}>Send</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={retry} style={{ borderRadius: 14, paddingHorizontal: 18, paddingVertical: 12, borderWidth: 1, borderColor: '#2A3C37' }}>
          <Text style={{ color: '#EAEFEC', fontSize: 17, fontWeight: '600' }}>Try again</Text>
        </Pressable>
      </View>
    </View>
  );
}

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

  // When Budge goes down, keep why (founder, 2026-11-01: the app quit on open and nothing said why): a JavaScript
  // error that would close the app is written down first, and shown on the next launch to send on.
  useEffect(() => {
    const EU = (globalThis as { ErrorUtils?: { getGlobalHandler: () => (e: unknown, fatal?: boolean) => void; setGlobalHandler: (h: (e: unknown, fatal?: boolean) => void) => void } }).ErrorUtils;
    if (!EU) return;
    const before = EU.getGlobalHandler();
    EU.setGlobalHandler((e, fatal) => {
      try {
        const err = e as { message?: string; stack?: string };
        store.setKv(CRASH_KEY, JSON.stringify({ message: String(err?.message ?? e), stack: String(err?.stack ?? '').slice(0, 1500), fatal: !!fatal, at: Date.now() }));
      } catch {
        // Writing it down must never be what fails.
      }
      before(e, fatal);
    });
    return () => EU.setGlobalHandler(before);
  }, [store]);

  // A launch that didn't get through its first seconds last time (it crashed): this time, don't reopen the folder
  // that was open — it may be what took the app down — and open on Home.
  const crashedLast = useRef(store.getState().kv[LAUNCH_KEY] === 'starting');
  useEffect(() => {
    store.setKv(LAUNCH_KEY, 'starting');
    const ok = setTimeout(() => store.setKv(LAUNCH_KEY, 'ok'), STEADY_MS);
    return () => clearTimeout(ok);
  }, [store]);

  // Reopen where you left it: the last tab, then the folder that was open.
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    if (!drawn || restored || locked) return;
    setRestored(true);
    // The tab comes back at once, under the opening's blanket, so nothing moves once it lifts.
    const t = restoreTarget(store.getState().kv, (id) => !!store.getState().folders[id]);
    if (t.tab !== '/' && !crashedLast.current) router.navigate(t.tab);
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
    // Why it went down last time, if it was a JavaScript error: shown once, to send on.
    const crash = s.kv[CRASH_KEY];
    if (crash) {
      store.setKv(CRASH_KEY, '');
      let report = crash;
      try {
        const c = JSON.parse(crash) as { message: string; stack: string };
        report = `${c.message}\n\n${c.stack}`;
      } catch {
        // Shown as it was saved.
      }
      setTimeout(() => {
        Alert.alert(S.crash.title, report.slice(0, 700), [
          { text: S.crash.send, onPress: () => void Share.share({ message: `Budge ${APP_VERSION}\n${report}` }).catch(() => {}) },
          { text: S.crash.ok, style: 'cancel' },
        ]);
      }, INTRO_FALL_DELAY_MS + INTRO_FALL_MS + 300);
    } else if (crashedLast.current) {
      setTimeout(() => toast(S.crash.openedHome), INTRO_FALL_DELAY_MS + INTRO_FALL_MS + 300);
    }
    if (crashedLast.current) return;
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
