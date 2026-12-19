/**
 * Keeps the widget and the Live Activity in step with Budge (development build only): on launch, coming back to the
 * front, and 2 s after a change, it works out today's points (the same engines as Today), gives the widget its timeline
 * for the rest of the day, and starts, updates or ends the Live Activity (src/logic/widgets/glance.ts decides).
 * Live Activities follow Settings → "Live Activity for what's on" (kv `live.v1`, on unless turned off). A point the
 * person removed — Hide on the island or the Lock Screen, or swiped away — stays gone for today (kv `live.hidden`);
 * the next point still gets one. `live.started` is the point Budge last started one for (how a swipe is noticed).
 * In Expo Go there is no ExpoWidgets module: nothing is loaded and nothing happens.
 */
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { useStore } from '../data/StoreProvider';
import { toEngine, profileFrom } from '../logic/today/adapter';
import { todayModel } from '../logic/today/model';
import { hiddenToday, hideLive, liveActivityFor, removedByPerson, widgetTimeline } from '../logic/widgets/glance';
import { localDateKey } from '../logic/services/time';
import { orbFiles } from './orbGlance';

export const LIVE_KEY = 'live.v1';
const HIDDEN_KEY = 'live.hidden';
const STARTED_KEY = 'live.started';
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
        const orb = orbFiles(l.widgetsDirectory);
        if (widget) l.nextUpWidget.updateTimeline(widgetTimeline(blocks, now, m.tomorrow).map((e) => ({ ...e, props: { ...e.props, ...orb } })));

        const today = localDateKey(0, now);
        const hide = (id: string) => {
          const next = hideLive(s.kv[HIDDEN_KEY], today, id);
          if (next !== s.kv[HIDDEN_KEY]) store.setKv(HIDDEN_KEY, next);
        };
        const running = l.liveActivity.getInstances();
        let plan = s.kv[LIVE_KEY] === 'off' ? null : liveActivityFor(blocks, nowMin, hiddenToday(s.kv[HIDDEN_KEY], today));
        if (plan && removedByPerson(s.kv[STARTED_KEY], plan.id, running.length)) {
          // Swiped away (or ended by iOS while the point is still on): leave it gone, and look again without it.
          hide(plan.id);
          plan = liveActivityFor(blocks, nowMin, [...hiddenToday(s.kv[HIDDEN_KEY], today), plan.id]);
        }
        const day = (min: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), Math.floor(min / 60), min % 60).getTime();
        if (!plan) {
          for (const a of running) a.end('default').catch(() => {});
          // Budge ended it (or Settings turned it off): it wasn't the person's doing.
          if (s.kv[STARTED_KEY]) store.setKv(STARTED_KEY, '');
          return;
        }
        const props = { title: plan.title, phase: plan.phase, leaveBy: plan.leaveBy, start: day(plan.startMinute), end: day(plan.endMinute), ...orb };
        if (running.length) {
          running[0].update(props, new Date(props.end)).catch(() => {});
          for (const a of running.slice(1)) a.end('immediate').catch(() => {});
        } else l.liveActivity.start(props, `budge2://today`, new Date(props.end));
        if (s.kv[STARTED_KEY] !== plan.id) store.setKv(STARTED_KEY, plan.id);
      } catch {
        // a glance is never worth a crash
      }
    };
    run();
    // Hide, on the island or the Lock Screen: that point's Live Activity goes now and stays gone today.
    const tapped = l.addUserInteractionListener((e) => {
      if (e.target !== 'live-hide') return;
      try {
        const s = store.getState();
        const id = s.kv[STARTED_KEY];
        if (id) store.setKv(HIDDEN_KEY, hideLive(s.kv[HIDDEN_KEY], localDateKey(), id));
        for (const a of l.liveActivity.getInstances()) a.end('immediate').catch(() => {});
      } catch {
        // never worth a crash
      }
    });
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
      tapped.remove();
      unsub();
      app.remove();
    };
  }, [store]);
}
