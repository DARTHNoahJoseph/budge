/**
 * Budge 2 — the orb above every screen. It's also the opening (src/logic/app/opening.ts): every fresh launch it
 * sits big in the middle of a teal blanket rippling in the wind (Blanket); when the opening ends, the blanket fades
 * and, partway in, the orb falls into its place. A tap anywhere skips the opening. Hidden while typing and on the
 * capture sheet.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Pressable as RNPressable, View, useWindowDimensions } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Blanket } from './Blanket';
import { INTRO_FADE_MS, INTRO_FALL_DELAY_MS } from '../logic/app/opening';
import { S } from '../strings';
import { Orb } from './Orb';
import { OrbFan } from './OrbFan';
import { fromFractions, toFractions, type Point, type Screen } from '../logic/orb/geometry';
import { dockCenter } from '../logic/orb/dock';
import { parseOrbPrefs, type OrbPrefs } from '../logic/orb/prefs';
import { useStore, useStoreState } from '../data/StoreProvider';
import { haptic } from '../design/haptics';
import { useReduceMotion } from '../design/useMotion';
import { CROSSFADE_MS } from '../design/motion';
import { useTheme } from '../ui/ThemeProvider';
import { orbDone } from '../logic/orb/mood';
import { orbTargets } from '../logic/orb/targets';

export const ORB_KEY = 'orb.v1';

function readPrefs(raw: string | undefined): OrbPrefs {
  try {
    return parseOrbPrefs(raw ? JSON.parse(raw) : null);
  } catch {
    return parseOrbPrefs(null);
  }
}

export function OrbLayer({ loading, onSkip }: { loading: boolean; /** A tap during the opening ends it. */ onSkip?: () => void }) {
  const store = useStore();
  const raw = useStoreState((s) => s.kv[ORB_KEY]);
  const prefs = useMemo(() => readPrefs(raw), [raw]);
  const { width: w, height: h } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const screen: Screen = useMemo(() => ({ w, h, insets }), [w, h, insets]);
  // Home is bottom centre, where the tab bar was; a spot the user dragged it to wins.
  const center: Point = prefs.spot ? fromFractions(prefs.spot, prefs.size, screen) : dockCenter(prefs.size, screen);
  const calm = useReduceMotion();
  const router = useRouter();
  const pathname = usePathname();
  const { p } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  // Sliding off the orb opens the fan under the finger; letting go picks the page it's on.
  const [finger, setFinger] = useState<Point | null>(null);
  const [release, setRelease] = useState(0);
  const openRef = useRef(false);
  openRef.current = menuOpen;
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    const a = Keyboard.addListener('keyboardWillShow', () => setTyping(true));
    const b = Keyboard.addListener('keyboardWillHide', () => setTyping(false));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);

  // Something marked done, anywhere: the orb answers, once.
  const [cheer, setCheer] = useState(0);
  const [sendHome, setSendHome] = useState(0);
  useEffect(() => orbDone.on(() => setCheer((n) => n + 1)), []);

  // The blanket behind the opening's orb fades out as the opening ends; the orb starts falling partway in.
  const cover = useSharedValue(1);
  const [hero, setHero] = useState(loading);
  const [blanket, setBlanket] = useState(loading);
  useEffect(() => {
    if (loading) return;
    cover.value = withTiming(0, { duration: calm ? CROSSFADE_MS : INTRO_FADE_MS, easing: Easing.inOut(Easing.quad) });
    const fall = setTimeout(() => setHero(false), calm ? 0 : INTRO_FALL_DELAY_MS);
    const gone = setTimeout(() => setBlanket(false), (calm ? CROSSFADE_MS : INTRO_FADE_MS) + 60);
    return () => (clearTimeout(fall), clearTimeout(gone));
  }, [loading, calm, cover]);
  const coverStyle = useAnimatedStyle(() => ({ opacity: cover.value }));

  const hidden = !loading && (typing || pathname === '/capture' || pathname === '/onboarding');

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
      {blanket ? (
        <Animated.View
          pointerEvents={loading ? 'auto' : 'none'}
          style={[{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: p.ground }, coverStyle]}
        >
          <Blanket still={calm} />
          <RNPressable accessibilityLabel={S.a11y.skipOpening} onPress={onSkip} style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }} />
        </Animated.View>
      ) : null}
      {menuOpen && <OrbFan orb={center} size={prefs.size} screen={screen} finger={finger} release={release} onClose={() => (setMenuOpen(false), setFinger(null))} />}
      {!hidden && (
        <Orb
          size={prefs.size}
          center={center}
          calm={calm}
          cheer={cheer}
          screen={screen}
          hero={hero}
          onPress={() => {
            // During the opening, touching the orb skips it like a tap anywhere else (no menu over the blanket).
            if (loading) return onSkip?.();
            haptic('light');
            setMenuOpen((o) => !o);
          }}
          onFan={{
            move: (x, y) => {
              if (!openRef.current) {
                openRef.current = true;
                haptic('light');
                setMenuOpen(true);
              }
              setFinger({ x, y });
            },
            end: (picked) => {
              // The finger has lifted: nothing should glow now (the fan reads the last lit page from a ref).
              if (picked) {
                setRelease((n) => n + 1);
                setFinger(null);
              }
              else {
                setMenuOpen(false);
                setFinger(null);
              }
            },
          }}
          onCapture={() => {
            haptic('light');
            setMenuOpen(false);
            router.push('/capture');
          }}
          menuOpen={menuOpen}
          onTuck={() => {
            setMenuOpen(false);
            setFinger(null);
          }}
          sendHome={sendHome}
          onMoveEnd={(c) => {
            // Dropped on a place that takes it (a Space on Home: catch a thought there) — or it just moves.
            orbTargets
              .drop(c)
              .then((taken) => {
                if (taken) {
                  haptic('success');
                  setSendHome((n) => n + 1);
                } else {
                  haptic('medium');
                  store.setKv(ORB_KEY, JSON.stringify({ ...prefs, spot: toFractions(c, screen) }));
                }
              })
              .catch(() => {});
          }}
        />
      )}
    </View>
  );
}
