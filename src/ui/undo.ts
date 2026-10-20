/** "Deleted folder · Undo" — every destructive action ends here. Call it right after the action: it undoes that action only. */
import type { Store } from '../data/store';
import { haptic } from '../design/haptics';
import { toast } from './toastBus';
import { S } from '../strings';

export function undoToast(store: Store, msg: string): void {
  const mark = store.undoMark();
  toast(msg, {
    label: S.undo,
    onPress: () => {
      if (store.undo(mark)) haptic('light');
      else if (store.undoRetired(mark)) toast(S.cantUndoShared);
    },
  });
}
