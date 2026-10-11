/**
 * The phone's calendar events for a span of days, when the person has turned "Show my calendar" on (kv
 * `calendar.events` = 'on') and iOS allows it. Read again when the app comes back to the front, and when the span
 * or the switch changes. Read-only: Budge never writes to the calendar.
 */
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import * as Calendar from 'expo-calendar/legacy';
import { useStoreState } from '../data/StoreProvider';
import { eventRange, eventsByDay, type DayEvent } from '../logic/calendar/events';

export const EVENTS_KEY = 'calendar.events';

export function usePhoneEvents(from: string, days: number): Record<string, DayEvent[]> {
  const on = useStoreState((s) => s.kv[EVENTS_KEY] === 'on');
  const [byDay, setByDay] = useState<Record<string, DayEvent[]>>({});
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && setTick((n) => n + 1));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!on) return setByDay({});
    let live = true;
    (async () => {
      const perm = await Calendar.getCalendarPermissionsAsync();
      if (perm.status !== 'granted') return live && setByDay({});
      const cals = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
      const { start, end } = eventRange(from, days);
      const events = cals.length ? await Calendar.getEventsAsync(cals.map((c) => c.id), start, end) : [];
      if (!live) return;
      setByDay(
        eventsByDay(
          events.map((e) => ({ id: e.id, title: e.title ?? '', startDate: new Date(e.startDate), endDate: new Date(e.endDate), allDay: !!e.allDay })),
          from,
          days,
        ),
      );
    })().catch(() => live && setByDay({}));
    return () => {
      live = false;
    };
  }, [on, from, days, tick]);
  return byDay;
}

/** Turn the calendar on: asks iOS once; true when it's allowed. */
export async function askForCalendar(): Promise<'granted' | 'denied'> {
  const r = await Calendar.requestCalendarPermissionsAsync();
  return r.status === 'granted' ? 'granted' : 'denied';
}
