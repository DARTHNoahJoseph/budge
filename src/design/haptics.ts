/** Budge 2's whole haptic vocabulary. Nothing else buzzes. */
import * as Haptics from 'expo-haptics';

export type Haptic = 'select' | 'light' | 'medium' | 'success' | 'warning';

export function haptic(kind: Haptic): void {
  const run = {
    select: () => Haptics.selectionAsync(),
    light: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light),
    medium: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium),
    success: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
    warning: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning),
  }[kind];
  run().catch(() => {});
}
