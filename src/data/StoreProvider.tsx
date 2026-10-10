import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from 'react';
import { openExpoSql } from './sqlExpo';
import { createStore, type State, type Store } from './store';
import { toast } from '../ui/Toast';
import { S } from '../strings';

const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [store] = useState(() => createStore(openExpoSql(), { onError: () => toast(S.saveFailed) }));
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error('useStore outside StoreProvider');
  return s;
}

export function useStoreState<T>(select: (s: State) => T): T {
  const store = useStore();
  return useSyncExternalStore(store.subscribe, () => select(store.getState()));
}
