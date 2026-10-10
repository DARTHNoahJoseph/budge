/** "Deleted folder · Undo" — every destructive action ends here. */
import type { Store } from '../data/store';
import { haptic } from '../design/haptics';
import { toast } from './Toast';
import { S } from '../strings';

export function undoToast(store: Store, msg: string): void {
  toast(msg, {
    label: S.undo,
    onPress: () => {
      if (store.undo()) haptic('light');
    },
  });
}
