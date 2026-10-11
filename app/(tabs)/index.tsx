/**
 * Home — the board. Pinned folders, then everything else by last touched, scoped
 * by the Space chosen in the bar. Pull down to search. Select to act on several.
 */
import { useMemo, useRef, useState } from 'react';
import { ActionSheetIOS, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PULL_TO_SEARCH, pullDistance } from '../../src/logic/board/pull';
import { ORB_DEFAULT } from '../../src/logic/orb/geometry';
import { useStore, useStoreState } from '../../src/data/StoreProvider';
import { completedFolders, homeSections } from '../../src/logic/board/order';
import { describeSchedule } from '../../src/logic/board/describe';
import { localDateKey } from '../../src/logic/services/time';
import { FolderCard, type CardDrag } from '../../src/board/FolderCard';
import { dropLineY, dropTarget } from '../../src/logic/folder/reorder';
import { justPinned } from '../../src/logic/app/recent';
import { SpaceBar } from '../../src/board/SpaceBar';
import { useRestoredScroll } from '../../src/board/useRestoredScroll';
import { Empty, Pressable, Screen, Text, undoToast, useTheme } from '../../src/ui';
import { haptic } from '../../src/design/haptics';
import { RADIUS, SPACE } from '../../src/design/space';
import type { Folder } from '../../src/data/store';
import { S } from '../../src/strings';


export default function Home() {
  const store = useStore();
  const router = useRouter();
  const { p } = useTheme();
  const folders = useStoreState((s) => s.folders);
  const folderSpaces = useStoreState((s) => s.folderSpaces);
  const spaces = useStoreState((s) => s.spaces);
  const blocks = useStoreState((s) => s.blocks);
  const schedules = useStoreState((s) => s.schedules);
  const spaceId = useStoreState((s) => s.kv['home.space'] || null);
  const [selecting, setSelecting] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const armed = useRef(false);
  const insets = useSafeAreaInsets();
  const safeTop = insets.top;
  const { initialY, onScroll: saveScroll, onSettle } = useRestoredScroll('home');

  const sections = useMemo(() => homeSections({ folders, folderSpaces, spaces }, spaceId), [folders, folderSpaces, spaces, spaceId]);
  const done = useMemo(() => completedFolders({ folders, folderSpaces, spaces }, spaceId), [folders, folderSpaces, spaces, spaceId]);
  const spaceList = useMemo(() => Object.values(spaces).sort((a, b) => a.position - b.position), [spaces]);
  const today = localDateKey();
  const firstLines = useMemo(() => {
    const out: Record<string, { pos: number; text: string }> = {};
    for (const b of Object.values(blocks)) {
      if (b.kind === 'heading' || !b.body.trim()) continue;
      const cur = out[b.folderId];
      if (!cur || b.position < cur.pos) out[b.folderId] = { pos: b.position, text: b.body.split('\n')[0] };
    }
    return out;
  }, [blocks]);
  const whenOf = useMemo(() => {
    const out: Record<string, string> = {};
    for (const s of Object.values(schedules)) out[s.folderId] = describeSchedule(s, today);
    return out;
  }, [schedules, today]);
  const scope = sections.spaceId ? spaces[sections.spaceId] : null;

  const toggle = (id: string) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const endSelect = () => {
    setSelecting(false);
    setPicked([]);
  };

  function chooseSpace(onPick: (id: string) => void) {
    if (!spaceList.length) return router.push('/spaces');
    ActionSheetIOS.showActionSheetWithOptions(
      { options: [...spaceList.map((s) => s.name), S.cancel], cancelButtonIndex: spaceList.length },
      (i) => {
        if (i < spaceList.length) onPick(spaceList[i].id);
      },
    );
  }

  // The pins as shown now — cards are memoized, so their handlers read this, never an order captured at render.
  const pinsNow = useRef<string[]>([]);
  pinsNow.current = sections.pinned.map((f) => f.id);

  function movePin(f: Folder, to: 'top' | 'up' | 'down') {
    const pins = pinsNow.current.map((id) => ({ id }));
    const i = pins.findIndex((x) => x.id === f.id);
    if (to === 'top' && i > 0) store.movePin(f.id, pins[0].id);
    else if (to === 'up' && i > 0) store.movePin(f.id, pins[i - 1].id);
    else if (to === 'down' && i < pins.length - 1) store.movePin(f.id, pins[i + 2]?.id ?? null);
    haptic('light');
  }

  // Dragging a pin (Select): where each pinned card is, which one moves, and where it would land.
  const layouts = useRef<Record<string, { y: number; h: number }>>({});
  const [drag, setDrag] = useState<{ id: string; dy: number } | null>(null);
  const lastTarget = useRef(-1);
  const place = (ids: string[]) => ({ tops: ids.map((x) => layouts.current[x]?.y ?? 0), hs: ids.map((x) => layouts.current[x]?.h ?? 80) });
  const target = (id: string, dy: number) => {
    const ids = pinsNow.current;
    const from = ids.indexOf(id);
    const { tops, hs } = place(ids);
    return { from, ...dropTarget(ids, tops, hs, from, dy) };
  };
  const dragOf = (id: string): CardDrag => ({
    start: () => {
      haptic('light');
      lastTarget.current = target(id, 0).from;
      setDrag({ id, dy: 0 });
    },
    move: (dy) => {
      const t = target(id, dy);
      if (t.index !== lastTarget.current) {
        lastTarget.current = t.index;
        haptic('select');
      }
      setDrag({ id, dy });
    },
    end: (dy) => {
      setDrag(null);
      const t = target(id, dy);
      if (t.from >= 0 && t.index !== t.from) {
        store.movePin(id, t.before);
        haptic('medium');
      }
    },
  });
  const dropLine = (() => {
    if (!drag) return null;
    const ids = pinsNow.current;
    const from = ids.indexOf(drag.id);
    if (from < 0) return null;
    const { tops, hs } = place(ids);
    const { before } = dropTarget(ids, tops, hs, from, drag.dy);
    // In the middle of the gap between cards.
    return dropLineY(ids, tops, hs, from, before) + (before === null ? 1 : -1) * (SPACE.s / 2) - 1;
  })();

  const card = (f: Folder, pinnedSection: boolean) => (
    <FolderCard
      key={f.id}
      folder={f}
      firstLine={firstLines[f.id]?.text ?? null}
      when={whenOf[f.id] ?? null}
      spaces={(folderSpaces[f.id] ?? []).map((sid) => spaces[sid]).filter(Boolean)}
      selectMode={selecting}
      selected={picked.includes(f.id)}
      onToggle={() => toggle(f.id)}
      actions={{
        onPin: () => {
          if (!f.pinned) justPinned.mark([f.id], Date.now());
          store.setPinned(f.id, !f.pinned);
          haptic('light');
        },
        onDone: () => {
          const done = f.completedAt === null;
          if (store.setDone(f.id, done)) {
            haptic(done ? 'success' : 'light');
            undoToast(store, done ? S.markedDone : S.broughtBack);
          }
        },
        onSpaces: () => router.push({ pathname: '/folder-spaces/[id]', params: { id: f.id } }),
        onDelete: () => {
          if (store.deleteFolder(f.id)) undoToast(store, S.deletedFolder);
        },
        onMove: pinnedSection ? (to) => movePin(f, to) : undefined,
      }}
      onDrag={pinnedSection && selecting && sections.pinned.length > 1 ? dragOf(f.id) : undefined}
    />
  );

  // Pull down past the threshold (a tick when you cross it) and let go: search.
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    saveScroll(e);
    const pull = pullDistance(e.nativeEvent.contentOffset.y, e.nativeEvent.contentInset.top, safeTop);
    if (pull > PULL_TO_SEARCH && !armed.current) {
      armed.current = true;
      haptic('select');
    } else if (pull < PULL_TO_SEARCH * 0.5) armed.current = false;
  };
  const onRelease = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    onSettle(e);
    if (armed.current) {
      armed.current = false;
      router.push('/search');
    }
  };

  const empty = !sections.pinned.length && !sections.rest.length && !done.length;

  return (
    <View style={{ flex: 1 }}>
      <Screen
        retapKey="/"
        tint={scope?.color ?? null}
        title={scope ? scope.name : S.homeTitle}
        right={
          empty ? null : (
            <Pressable accessibilityLabel={selecting ? S.done : S.select} haptic="light" onPress={() => (selecting ? endSelect() : setSelecting(true))}>
              <Text variant="headline" color="accentBright">{selecting ? S.done : S.select}</Text>
            </Pressable>
          )
        }
        contentOffset={{ x: 0, y: initialY }}
        scrollEventThrottle={16}
        onScroll={onScroll}
        onScrollEndDrag={onRelease}
        onMomentumScrollEnd={onSettle}
      >
        <SpaceBar spaces={spaceList} current={sections.spaceId} onChange={(id) => store.setKv('home.space', id ?? '')} />
        {empty ? (
          scope ? (
            <View>
              <Empty title={S.spaceEmpty(scope.name)} body={S.spaceEmptyBody} />
              <Pressable
                accessibilityLabel={S.addHere}
                haptic="light"
                onPress={() => router.push('/capture')}
                style={{ alignSelf: 'center', backgroundColor: p.accent, borderRadius: RADIUS.m, paddingHorizontal: SPACE.l }}
              >
                <Text variant="headline" color="onAccent">{S.addHere}</Text>
              </Pressable>
            </View>
          ) : (
            <Empty title={S.homeEmptyTitle} body={S.homeEmptyBody} />
          )
        ) : (
          <View style={{ gap: SPACE.xl }}>
            {sections.pinned.length ? (
              <View style={{ gap: SPACE.s }}>
                <Text variant="footnote" color="inkSoft">{S.pinned.toUpperCase()}</Text>
                <View style={{ gap: SPACE.s }}>
                  {dropLine !== null ? (
                    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: dropLine, height: 2, borderRadius: 1, backgroundColor: p.accentBright, zIndex: 20 }} />
                  ) : null}
                  {sections.pinned.map((f) => (
                    <View
                      key={f.id}
                      onLayout={(e) => (layouts.current[f.id] = { y: e.nativeEvent.layout.y, h: e.nativeEvent.layout.height })}
                      style={drag?.id === f.id ? { transform: [{ translateY: drag.dy }], zIndex: 10, opacity: 0.85 } : undefined}
                    >
                      {card(f, true)}
                    </View>
                  ))}
                </View>
              </View>
            ) : null}
            {sections.rest.length ? (
              <View style={{ gap: SPACE.s }}>
                {sections.pinned.length ? <Text variant="footnote" color="inkSoft">{S.recent.toUpperCase()}</Text> : null}
                {sections.rest.map((f) => card(f, false))}
              </View>
            ) : null}
            {done.length ? (
              <View style={{ gap: SPACE.s }}>
                <Pressable
                  accessibilityLabel={`${S.completed}, ${done.length}`}
                  accessibilityState={{ expanded: showDone }}
                  haptic="select"
                  onPress={() => setShowDone((v) => !v)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s }}
                >
                  <Text variant="footnote" color="inkSoft">{S.completed.toUpperCase()} · {done.length}</Text>
                  <Text variant="footnote" color="inkFaint">{showDone ? '▾' : '▸'}</Text>
                </Pressable>
                {showDone ? done.map((f) => <View key={f.id} style={{ opacity: 0.6 }}>{card(f, false)}</View>) : null}
              </View>
            ) : null}
          </View>
        )}
      </Screen>
      {selecting ? (
        <View
          style={{
            position: 'absolute', left: SPACE.l, right: SPACE.l, bottom: insets.bottom + ORB_DEFAULT + SPACE.l, backgroundColor: p.surface, borderRadius: RADIUS.l,
            flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SPACE.m,
            borderWidth: 0.5, borderColor: p.line,
          }}
        >
          <Text variant="subhead" color="inkSoft">{S.selected(picked.length)}</Text>
          <View style={{ flexDirection: 'row' }}>
            <Pressable
              accessibilityLabel={S.pin}
              disabled={!picked.length}
              onPress={() => {
                justPinned.mark(picked, Date.now());
                if (store.pinFolders(picked)) {
                  haptic('light');
                  undoToast(store, S.pinnedN(picked.length));
                }
                endSelect();
              }}
              style={{ paddingHorizontal: SPACE.m }}
            >
              <Text variant="headline" color="accentBright">{S.pin}</Text>
            </Pressable>
            <Pressable
              accessibilityLabel={S.addToSpace}
              disabled={!picked.length}
              onPress={() =>
                chooseSpace((sid) => {
                  if (store.addToSpace(picked, sid)) {
                    haptic('success');
                    undoToast(store, S.addedTo(spaces[sid]?.name ?? ''));
                  }
                  endSelect();
                })
              }
              style={{ paddingHorizontal: SPACE.m }}
            >
              <Text variant="headline" color="accentBright">{S.spacesTitle}</Text>
            </Pressable>
            <Pressable
              accessibilityLabel={S.delete}
              disabled={!picked.length}
              onPress={() => {
                if (store.deleteFolders(picked)) undoToast(store, S.deletedFolders(picked.length));
                endSelect();
              }}
              style={{ paddingHorizontal: SPACE.m }}
            >
              <Text variant="headline" color="stop">{S.delete}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}
