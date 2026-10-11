/**
 * An SF Symbol that can bounce once (iOS symbol effects): when `playOn` turns to a new truthy value while it's on
 * screen; as it appears when `playNow` is set; or as it appears when `playIf()` says so (asked once, after mount —
 * for "did the person just do this?" lists that hand out each answer once). Nothing plays with Reduce Motion. The
 * effect is cleared after it has played, so a later redraw (a theme change) doesn't play it again.
 */
import { useEffect, useRef, useState } from 'react';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useMotion } from '../design/useMotion';

const PLAY_MS = 1200;

type Props = SymbolViewProps & { playOn?: unknown; playNow?: boolean; playIf?: () => boolean };

export function Sym({ playOn, playNow, playIf, ...props }: Props) {
  const { reduceMotion } = useMotion();
  const [play, setPlay] = useState(!!playNow && !reduceMotion);
  const first = useRef(true);
  useEffect(() => {
    if (playIf?.() && !reduceMotion) setPlay(true);
    // Asked once, as it appears.
  }, []);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    if (playOn && !reduceMotion) setPlay(true);
  }, [playOn]);
  useEffect(() => {
    if (!play) return;
    const t = setTimeout(() => setPlay(false), PLAY_MS);
    return () => clearTimeout(t);
  }, [play]);
  return <SymbolView {...props} animationSpec={play ? { effect: { type: 'bounce', wholeSymbol: true } } : undefined} />;
}
