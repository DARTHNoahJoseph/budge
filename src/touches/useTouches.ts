/** Keeps iOS in step with the plan: on launch, when the app comes back, and 2 s after the schedule or settings change. */
import { useEffect, useMemo, useRef } from 'react';
import { AppState } from 'react-native';
import { useStoreState } from '../data/StoreProvider';
import { toEngine, profileFrom } from '../logic/today/adapter';
import { parseTouchPrefs, planTouches } from '../logic/touches/plan';
import { reconcile } from './scheduler';

export function useTouches(): void {
  const folders = useStoreState((s) => s.folders);
  const schedules = useStoreState((s) => s.schedules);
  const occurrences = useStoreState((s) => s.occurrences);
  const prefsRaw = useStoreState((s) => s.kv['touches.v1']);
  const profileRaw = useStoreState((s) => s.kv['profile.v1']);
  const run = useMemo(
    () => () => {
      const now = new Date();
      const plan = planTouches({
        engine: toEngine({ folders, schedules, occurrences }, now),
        profile: profileFrom(profileRaw ? { 'profile.v1': profileRaw } : {}),
        prefs: parseTouchPrefs(prefsRaw),
        now,
      });
      reconcile(plan).catch(() => {});
    },
    [folders, schedules, occurrences, prefsRaw, profileRaw],
  );
  const latest = useRef(run);
  latest.current = run;

  useEffect(() => {
    const t = setTimeout(run, 2000);
    return () => clearTimeout(t);
  }, [run]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && latest.current());
    return () => sub.remove();
  }, []);
}
