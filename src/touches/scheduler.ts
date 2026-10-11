/**
 * Hands the planned touches to iOS. Only Budge 2's own notifications (identifier `b2:…`) are touched:
 * anything no longer planned is cancelled, anything new or changed is (re)scheduled. Never asks for
 * permission — that happens once, in context (src/touches/AskCard.tsx). Quiet: banners, no sound, no badge.
 */
import * as Notifications from 'expo-notifications';
import { delivery, type Touch } from '../logic/touches/plan';

const PREFIX = 'b2:';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

// The delivery is part of it, so touches scheduled before it existed are rescheduled with it.
const sig = (t: Touch) => `${t.fireAt.getTime()}|${t.title}|${t.body}|${delivery(t.kind).interruptionLevel}|silent`;

export async function permission(): Promise<'granted' | 'denied' | 'undetermined'> {
  const p = await Notifications.getPermissionsAsync();
  return p.granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied';
}

export async function ask(): Promise<boolean> {
  const p = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: false, allowBadge: false } });
  return p.granted;
}

export async function reconcile(plan: Touch[]): Promise<void> {
  if ((await permission()) !== 'granted') return;
  const ours = (await Notifications.getAllScheduledNotificationsAsync()).filter((n) => n.identifier.startsWith(PREFIX));
  const want = new Map(plan.map((t) => [PREFIX + t.id, t]));
  for (const n of ours) {
    const t = want.get(n.identifier);
    if (!t || n.content.data?.sig !== sig(t)) await Notifications.cancelScheduledNotificationAsync(n.identifier);
    else want.delete(n.identifier); // already scheduled as planned
  }
  for (const [identifier, t] of want) {
    await Notifications.scheduleNotificationAsync({
      identifier,
      content: { title: t.title, body: t.body, data: { sig: sig(t), kind: t.kind }, interruptionLevel: delivery(t.kind).interruptionLevel, sound: delivery(t.kind).sound },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: t.fireAt },
    });
  }
}

export async function cancelAll(): Promise<void> {
  const ours = (await Notifications.getAllScheduledNotificationsAsync()).filter((n) => n.identifier.startsWith(PREFIX));
  for (const n of ours) await Notifications.cancelScheduledNotificationAsync(n.identifier);
}
