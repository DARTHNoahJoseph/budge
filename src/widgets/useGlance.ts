/**
 * Keeps the widget and the Live Activity in step with Budge (development build only): on launch, coming back to the
 * front, and 2 s after a change, it works out today's points (the same engines as Today), gives the widget its timeline
 * for the rest of the day, and starts, updates or ends the Live Activity (src/logic/widgets/glance.ts decides).
 * Live Activities follow Settings → "Live Activity for what's on" (kv `live.v1`, on unless turned off).
 * In Expo Go there is no ExpoWidgets module: nothing is loaded and nothing happens.
 */
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { useStore } from '../data/StoreProvider';
import { toEngine, profileFrom } from '../logic/today/adapter';
import { todayModel } from '../logic/today/model';
import { liveActivityFor, widgetTimeline } from '../logic/widgets/glance';

export const LIVE_KEY = 'live.v1';
const available = !!requireOptionalNativeModule('ExpoWidgets');

type Layouts = typeof import('./layouts');
let layouts: Layouts | null = null;
function load(): Layouts | null {
  if (!available) return null;
  try {
    layouts ??= require('./layouts') as Layouts;
  } catch {
    layouts = null;
  }
  return layouts;
}

export function useGlance(): void {
  const store = useStore();
  useEffect(() => {
    const l = load();
    if (!l) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = (widget = true) => {
      try {
        const s = store.getState();
        const now = new Date();
        const nowMin = now.getHours() * 60 + now.getMinutes();
        const m = todayModel({ engine: toEngine(s, now, s.kv['sync.me'] ?? null), profile: profileFrom(s.kv), now, dismissed: [] });
        const blocks = m.sections.flatMap((x) => x.blocks);
        // iOS rations widget reloads: the timeline already moves on by itself, so only on a real change.
        if (widget) l.nextUpWidget.updateTimeline(widgetTimeline(blocks, now, m.tomorrow));

        const plan = s.kv[LIVE_KEY] === 'off' ? null : liveActivityFor(blocks, nowMin);
        const running = l.liveActivity.getInstances();
        const day = (min: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), Math.floor(min / 60), min % 60).getTime();
        if (!plan) {
          for (const a of running) a.end('default').catch(() => {});
          return;
        }
        const props = { title: plan.title, phase: plan.phase, leaveBy: plan.leaveBy, start: day(plan.startMinute), end: day(plan.endMinute) };
        if (running.length) {
          running[0].update(props, new Date(props.end)).catch(() => {});
          for (const a of running.slice(1)) a.end('immediate').catch(() => {});
        } else l.liveActivity.start(props, `budge2://today`, new Date(props.end));
      } catch {
        // a glance is never worth a crash
      }
    };
    run();
    const unsub = store.subscribe(() => {
      clearTimeout(timer);
      timer = setTimeout(() => run(), 2000);
    });
    const app = AppState.addEventListener('change', (st) => st === 'active' && run());
    // While the app is in front, the Live Activity follows the clock (a point starting or ending).
    const minute = setInterval(() => run(false), 60_000);
    return () => {
      clearTimeout(timer);
      clearInterval(minute);
      unsub();
      app.remove();
    };
  }, [store]);
}
