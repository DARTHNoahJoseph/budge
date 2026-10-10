import { createContext, useContext, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { openExpoSql } from './sqlExpo';
import { createStore, type State, type Store } from './store';
import { memoSelect } from './memo';
import { toast } from '../ui/toastBus';
import { S } from '../strings';

const StoreContext = createContext<Store | null>(null);

// A failing disk would fail every keystroke; say so once every few seconds, not on every key.
let lastError = 0;
function saveFailed() {
  const now = Date.now();
  if (now - lastError < 5000) return;
  lastError = now;
  toast(S.saveFailed);
}

function open(): Store {
  const { sql, safe } = openExpoSql();
  let readOnly = false;
  // No backup, no migration: an unsafe database opens read-only as it is.
  const db = safe ? sql : { ...sql, transaction: () => { throw new Error('read-only: no backup'); } };
  const store = createStore(db, { onError: saveFailed, onReadOnly: () => (readOnly = true) });
  if (readOnly || store.isReadOnly()) setTimeout(() => toast(S.readOnly), 1600);
  return store;
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [store] = useState(open);
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error('useStore outside StoreProvider');
  return s;
}

/**
 * Reads part of the state. A selector that builds a new array/object must pass
 * isEqual (e.g. shallowEqual) — otherwise every change re-renders forever.
 */
export function useStoreState<T>(select: (s: State) => T, isEqual?: (a: T, b: T) => boolean): T {
  const store = useStore();
  // The memo must outlive renders (a fresh one each render would loop); it reads the latest selector through a ref.
  const latest = useRef(select);
  latest.current = select;
  const sel = useMemo(
    () => (isEqual ? memoSelect((st: State) => latest.current(st), isEqual) : (st: State) => latest.current(st)),
    [isEqual],
  );
  return useSyncExternalStore(store.subscribe, () => sel(store.getState()));
}
