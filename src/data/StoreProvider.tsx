import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { openExpoSql } from './sqlExpo';
import { createStore, type State, type Store } from './store';
import { memoSelect } from './memo';
import type { Follow } from '../logic/sync/follow';
import type { SharedMap } from '../logic/sync/outgoing';
import { createSync, syncHook, type Sync } from '../sync/engine';
import { remote, restore } from '../sync/remote';
import { writeBeforeWhole } from '../settings/files';
import { toast } from '../ui/toastBus';
import { S } from '../strings';

const StoreContext = createContext<{ store: Store; sync: Sync; anyShared: () => boolean; sharedSpaceIds: () => ReadonlySet<string> } | null>(null);

// A failing disk would fail every keystroke; say so once every few seconds, not on every key.
let lastError = 0;
function saveFailed() {
  const now = Date.now();
  if (now - lastError < 5000) return;
  lastError = now;
  toast(S.saveFailed);
}

function open(): { store: Store; sync: Sync; anyShared: () => boolean; sharedSpaceIds: () => ReadonlySet<string> } {
  const { sql, safe } = openExpoSql();
  let readOnly = false;
  // No backup, no migration: an unsafe database opens read-only as it is.
  const db = safe ? sql : { ...sql, transaction: () => { throw new Error('read-only: no backup'); } };
  // Shared Spaces: which of this phone's Spaces sync (the engine keeps it current; private ones never leave), and which
  // of those are this person's own (whole-Budge sync), not shared with anyone.
  let shared: SharedMap = new Map();
  let personal: ReadonlySet<string> = new Set();
  const store = createStore(db, {
    onError: saveFailed,
    onReadOnly: () => (readOnly = true),
    outgoing: syncHook(() => shared, () => personal),
  });
  if (readOnly || store.isReadOnly()) setTimeout(() => toast(S.readOnly), 1600);
  const sync = createSync(
    store,
    remote,
    (ids, own) => {
      shared = ids;
      personal = own;
    },
    // Turning whole-Budge sync on: a copy of everything here first (Documents/backups, newest 3 kept).
    { backup: () => writeBeforeWhole(store.exportAll()) },
  );
  return {
    store,
    sync,
    anyShared: () => shared.size > 0,
    // Shared with someone: your own Spaces kept on the server don't count.
    sharedSpaceIds: () => new Set([...shared.keys()].filter((id) => !personal.has(id))),
  };
}

const EVERY_MS = 60_000;
const AFTER_EDIT_MS = 1500;

/** Sync runs on open, on coming back, shortly after an edit to a shared Space, and every minute while open. */
function useSyncLoop(store: Store, sync: Sync, anyShared: () => boolean) {
  useEffect(() => {
    let alive = true;
    let soon: ReturnType<typeof setTimeout> | null = null;
    const run = () => {
      if (alive && AppState.currentState === 'active') void sync.now();
    };
    void restore().then(run, () => {});
    const every = setInterval(run, EVERY_MS);
    const app = AppState.addEventListener('change', (st) => st === 'active' && run());
    const edits = store.subscribe(() => {
      if (soon || !anyShared() || !store.pendingPushes(1).length) return;
      soon = setTimeout(() => {
        soon = null;
        run();
      }, AFTER_EDIT_MS);
    });
    return () => {
      alive = false;
      clearInterval(every);
      if (soon) clearTimeout(soon);
      app.remove();
      edits();
    };
  }, [store, sync, anyShared]);
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [opened] = useState(open);
  useSyncLoop(opened.store, opened.sync, opened.anyShared);
  return <StoreContext.Provider value={opened}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error('useStore outside StoreProvider');
  return s.store;
}

/** For the ids of lines and times a screen holds while it's up (logic/sync/follow.ts). */
export function useFollow(): Follow {
  const store = useStore();
  return useState(() => store.follow())[0];
}

/**
 * The idea a screen was opened on, past any pull that gives this person's own version of it another id: `id` is the one
 * that has it now, and the screen goes on as it was. If nothing has it any more, `key` changes: the screen starts again
 * from what's there, so nothing that was written for the version that's gone can be saved into another.
 */
export function useFollowed(opened: string): { id: string; key: number } {
  const store = useStore();
  const [held, setHeld] = useState(() => ({ opened, id: opened, at: store.follow(), key: 0 }));
  const now = useSyncExternalStore(store.subscribe, () => held.at.now(held.id));
  const last = useRef(opened);
  const start = (id: string) => setHeld({ opened, id, at: store.follow(), key: held.key + 1 });
  if (held.opened !== opened) start(opened);
  else if (now === null) start(last.current);
  else last.current = now;
  return { id: held.opened !== opened ? opened : (now ?? last.current), key: held.key };
}

/** Shared Spaces: share, invite, join, leave, sync now. */
export function useSync(): Sync {
  const s = useContext(StoreContext);
  if (!s) throw new Error('useSync outside StoreProvider');
  return s.sync;
}

/** The ids of this phone's Spaces that are shared (read at the moment of the call). */
export function useSharedSpaceIds(): () => ReadonlySet<string> {
  const s = useContext(StoreContext);
  if (!s) throw new Error('useSharedSpaceIds outside StoreProvider');
  return s.sharedSpaceIds;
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
