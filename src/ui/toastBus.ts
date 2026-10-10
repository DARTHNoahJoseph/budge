/** How anything (the store's error handler included) asks for a toast, without importing the UI. The newest mounted host shows it. */
import { AccessibilityInfo } from 'react-native';
import { createHostStack } from '../logic/app/hostStack';

export type ToastMsg = { text: string; action?: { label: string; onPress: () => void } };
export const toastHosts = createHostStack<(m: ToastMsg) => void>();

export function toast(text: string, action?: ToastMsg['action']): void {
  toastHosts.top()?.({ text, action });
  AccessibilityInfo.announceForAccessibility(action ? `${text}. ${action.label} available.` : text);
}
