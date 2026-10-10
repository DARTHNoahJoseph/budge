/**
 * Budge — pure time helpers.
 *
 * Split out of notifications.ts so the brief engine can be tested without
 * pulling in expo-notifications. Anything here is deterministic and runs
 * anywhere Node runs.
 */

/** How many days ahead we keep briefs scheduled. iOS caps pending local
 *  notifications at 64 per app; one brief a day over 14 days leaves headroom
 *  for the decision-point and pre-departure anchors when they arrive. */
export const HORIZON_DAYS = 14;

/** ISO local date — 'YYYY-MM-DD'. Deliberately not toISOString(), which
 *  shifts to UTC and silently lands on the wrong day for anyone west of
 *  Greenwich after ~5pm. */
export function localDateKey(daysFromToday = 0, from = new Date()): string {
  const d = new Date(from);
  d.setDate(d.getDate() + daysFromToday);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** A Date for a given local day at a given minute-from-midnight. Every
 *  scheduling path goes through here so daylight-saving behaviour is
 *  consistent rather than reinvented per call site. */
export function localDateAt(daysFromToday: number, minuteOfDay: number, from = new Date()): Date {
  const d = new Date(from);
  d.setDate(d.getDate() + daysFromToday);
  d.setHours(Math.floor(minuteOfDay / 60), minuteOfDay % 60, 0, 0);
  return d;
}

/** 1080 -> '6pm', 1055 -> '5:35pm'. */
export function formatMinute(minute: number): string {
  const h24 = Math.floor(minute / 60) % 24;
  const m = minute % 60;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const suffix = h24 < 12 ? 'am' : 'pm';
  return m === 0 ? `${h12}${suffix}` : `${h12}:${String(m).padStart(2, '0')}${suffix}`;
}

/** Forward distance in minutes, wrapping past midnight. */
export function minutesBetween(from: number, to: number): number {
  return to >= from ? to - from : 24 * 60 - from + to;
}
