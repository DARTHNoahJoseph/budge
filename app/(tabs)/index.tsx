/**
 * Home — the board. Pinned folders, then everything else by last touched, scoped
 * by the Space chosen in the bar. Pull down to search. Select to act on several.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ActionSheetIOS, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PULL_TO_SEARCH, pullDistance } from '../../src/logic/board/pull';
import { ORB_DEFAULT } from '../../src/logic/orb/geometry';
import { useStore, useStoreState } from '../../src/data/StoreProvider';
import { URGENCY_FILTERS, readUrgencyFilter } from '../../src/logic/folder/urgency';
import { completedFolders, homeSections, parseHomeView, tuckedFolders, type HomeView } from '../../src/logic/board/order';
import { TUCKED_KEY, parseTucked } from '../../src/logic/board/tucked';
import { describeSchedules } from '../../src/logic/board/describe';
import type { Follow } from '../../src/logic/sync/follow';
import { localDateKey } from '../../src/logic/services/time';
import { FolderCard, type CardDrag, type DragAt } from '../../src/board/FolderCard';
import { sweep } from '../../src/logic/board/sweep';
import { orbTargets } from '../../src/logic/orb/targets';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { homeDrop, movesPin, type HomeDrop, type Rect } from '../../src/logic/board/homeDrop';
import { dropLineY } from '../../src/logic/folder/reorder';
import { justPinned } from '../../src/logic/app/recent';
import { orbDone } from '../../src/logic/orb/mood';
import { gravityFromFanKey, ideaFanOptions, urgencyFanOptions, type IdeaFanOption } from '../../src/logic/board/ideaFan';
import { noteFanSpots } from '../../src/logic/folder/notesView';
import { NoteFan } from '../../src/folder/NoteFan';
import { TuckDock } from '../../src/board/TuckDock';
import { SpaceBar } from '../../src/board/SpaceBar';
import { StartCards } from '../../src/board/StartCards';
import { useRestoredScroll } from '../../src/board/useRestoredScroll';
import { Empty, Pressable, Screen, Text, Tip, toast, undoToast, useTheme } from '../../src/ui';
import { SymbolView } from 'expo-symbols';
import Animated, { FadeIn, FadeInDown, FadeInUp, FadeOut, LayoutAnimationConfig, LinearTransition } from 'react-native-reanimated';
import { CROSSFADE_MS, SPRINGS } from '../../src/design/motion';
import { haptic } from '../../src/design/haptics';
import { PAGE_MARGIN, RADIUS, SPACE } from '../../src/design/space';
import { ORDER_KEY, moved, moves, orderDrop, parseOrder, type OrderDrop, type Row } from '../../src/logic/board/homeOrder';
import type { Folder } from '../../src/data/store';
import { S } from '../../src/strings';


/** How cards make room as others come and go: the snappy spring (never overshoots). */
const FLY = LinearTransition.springify().damping(SPRINGS.snappy.damping).stiffness(SPRINGS.snappy.stiffness);

/** An idea, and from when. */
type Held = { id: string; at: Follow };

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
  const [showTucked, setShowTucked] = useState(false);
  /** Tuck mode: Select, entered from an idea's fan (Tuck away) with that idea marked; the bar only tucks away. */
  const [tuckMode, setTuckMode] = useState(false);
  // Ideas held for a while (marked, fanned out, dragged): each is the version it was then, whatever ids a pull gives it.
  const hold = (id: string): Held => ({ id, at: store.follow() });
  const [marked, setMarked] = useState<Held[]>([]);
  const pickedNow = () => marked.flatMap(({ id, at }) => at.now(id) ?? []);
  const picked = pickedNow();
  const armed = useRef(false);
  /** The idea whose options are fanned out (hold an idea), and where; one at a time. */
  const [fan, setFan] = useState<{ held: Held; seq: number; options: IdeaFanOption[]; origin: { x: number; y: number }; spots: { x: number; y: number }[]; area: { x: number; y: number; width: number; height: number } } | null>(null);
  const fanSeq = useRef(0);
  /** The finger that held the idea, while it's still down (Home's coordinates), and a bump when it lets go. */
  const [fanFinger, setFanFinger] = useState<{ x: number; y: number } | null>(null);
  const [fanRelease, setFanRelease] = useState(0);
  const rootAt = useRef({ x: 0, y: 0 });
  const holding = useRef(false);
  /** A fan is up (from the moment a hold opens it until it has tucked in): no idea opens meanwhile. */
  const fanUp = useRef(false);
  const root = useRef<View>(null);
  const insets = useSafeAreaInsets();
  const safeTop = insets.top;
  const { initialY, onScroll: saveScroll, onSettle } = useRestoredScroll('home');

  const viewRaw = useStoreState((s) => s.kv['home.view']);
  const view = useMemo(() => parseHomeView(viewRaw), [viewRaw]);
  const setView = (v: HomeView) => store.setKv('home.view', JSON.stringify(v));
  // The saved filter is a character hex; anything that isn't one of the five urgencies means no filter.
  const urgencyHex = readUrgencyFilter(view.color);
  const effView = useMemo(() => ({ ...view, color: urgencyHex }), [view, urgencyHex]);
  // Tucked away (src/logic/board/tucked.ts): off the board, behind their own row near Completed.
  const tuckedRaw = useStoreState((s) => s.kv[TUCKED_KEY]);
  const tuckedIds = useMemo(() => parseTucked(tuckedRaw), [tuckedRaw]);
  // Your own order within each urgency (src/logic/board/homeOrder.ts): drag by ≡ in Select / tuck mode.
  const orderRaw = useStoreState((s) => s.kv[ORDER_KEY]);
  const rank = useMemo(() => parseOrder(orderRaw), [orderRaw]);
  const sections = useMemo(() => homeSections({ folders, folderSpaces, spaces }, spaceId, effView, tuckedIds, rank), [folders, folderSpaces, spaces, spaceId, effView, tuckedIds, rank]);
  const tucked = useMemo(() => tuckedFolders({ folders, folderSpaces, spaces }, spaceId, tuckedIds, effView, rank), [folders, folderSpaces, spaces, spaceId, tuckedIds, effView, rank]);
  const done = useMemo(() => completedFolders({ folders, folderSpaces, spaces }, spaceId, urgencyHex), [folders, folderSpaces, spaces, spaceId, urgencyHex]);
  const colorChip = urgencyHex ? { hex: urgencyHex, name: URGENCY_FILTERS.find((u) => u.hex === urgencyHex)?.label ?? S.colorFilter } : null;

  function chooseView() {
    const sorts = (['urgent', 'recent', 'created', 'title'] as const);
    ActionSheetIOS.showActionSheetWithOptions(
      { title: S.homeView, options: [...sorts.map((k) => (k === view.sort ? `✓ ${S.sorts[k]}` : S.sorts[k])), S.colorFilter, S.cancel], cancelButtonIndex: sorts.length + 1 },
      (i) => {
        if (i < sorts.length) {
          if (sorts[i] !== view.sort) haptic('select');
          setView({ ...view, sort: sorts[i] });
        } else if (i === sorts.length) {
          const opts = [S.anyColor, ...URGENCY_FILTERS.map((u) => (u.hex === urgencyHex ? `✓ ${u.label}` : u.label)), S.cancel];
          ActionSheetIOS.showActionSheetWithOptions({ title: S.colorFilter, options: opts, cancelButtonIndex: opts.length - 1 }, (k) => {
            if (k === 0) setView({ ...view, color: null });
            else if (k <= URGENCY_FILTERS.length) setView({ ...view, color: URGENCY_FILTERS[k - 1].hex });
            haptic('select');
          });
        }
      },
    );
  }
  const spaceList = useMemo(() => Object.values(spaces).sort((a, b) => a.position - b.position), [spaces]);
  const today = localDateKey();
  const firstLines = useMemo(() => {
    // The newest dated note's first line; folders whose notes are all undated keep the first note's first line.
    const out: Record<string, { at: number; pos: number; text: string }> = {};
    for (const b of Object.values(blocks)) {
      if (b.kind === 'heading' || !b.body.trim()) continue;
      const at = b.createdAt || 0;
      const cur = out[b.folderId];
      if (!cur || at > cur.at || (at === cur.at && b.position < cur.pos)) out[b.folderId] = { at, pos: b.position, text: b.body.split('\n')[0] };
    }
    return out;
  }, [blocks]);
  const whenOf = useMemo(() => {
    const by: Record<string, (typeof schedules)[string][]> = {};
    for (const s of Object.values(schedules)) (by[s.folderId] ??= []).push(s);
    const out: Record<string, string> = {};
    for (const [fid, xs] of Object.entries(by)) {
      const d = describeSchedules(xs, today);
      if (d) out[fid] = d;
    }
    return out;
  }, [schedules, today]);
  const scope = sections.spaceId ? spaces[sections.spaceId] : null;

  const toggle = (id: string) => setMarked((cur) => (cur.some((x) => x.at.now(x.id) === id) ? cur.filter((x) => x.at.now(x.id) !== id) : [...cur, hold(id)]));
  const endSelect = () => {
    setSelecting(false);
    setTuckMode(false);
    setMarked([]);
  };
  const tuckPicked = () => {
    if (store.setTucked(picked, true)) {
      haptic('light');
      undoToast(store, S.ideaFan.tuckedN(picked.length));
    }
    endSelect();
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
  const restNow = useRef<{ id: string; gravity: number | null }[]>([]);
  restNow.current = sections.rest.map((f) => ({ id: f.id, gravity: f.gravity }));
  const sortNow = useRef(view.sort);
  sortNow.current = view.sort;

  function movePin(f: Folder, to: 'top' | 'up' | 'down') {
    const pins = pinsNow.current.map((id) => ({ id }));
    const i = pins.findIndex((x) => x.id === f.id);
    if (to === 'top' && i > 0) store.movePin(f.id, pins[0].id);
    else if (to === 'up' && i > 0) store.movePin(f.id, pins[i - 1].id);
    else if (to === 'down' && i < pins.length - 1) store.movePin(f.id, pins[i + 2]?.id ?? null);
    haptic('light');
  }

  // Dragging a card (Select): up into Pinned pins it there (or moves a pin); onto a Space in the bar adds it there.
  // Where things are on screen is measured as the drag starts (nothing scrolls while a card is held).
  const layouts = useRef<Record<string, { y: number; h: number }>>({});
  const pinsBox = useRef<View>(null);
  const pinZoneBox = useRef<View>(null);
  const chipViews = useRef<Record<string, View | null>>({});
  const measuring = useRef<Promise<void> | null>(null);
  const geo = useRef<{ pinsTop: number; zone: { top: number; bottom: number } | null; chips: { id: string; rect: Rect }[]; rows: Row[]; rootY: number } | null>(null);
  type Hit = HomeDrop | OrderDrop;
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number; hit: Hit } | null>(null);
  const lastHit = useRef('');
  const hitKey = (h: Hit) => (h.kind === 'space' ? `s:${h.id}` : h.kind === 'pin' ? `p:${h.before}` : h.kind === 'order' ? `o:${h.before}` : '');
  const measure = (v: View | null) =>
    new Promise<Rect | null>((done) => (v ? v.measureInWindow((x, y, w, h) => done({ x, y, w, h })) : done(null)));
  async function measureAll() {
    const ids = Object.keys(chipViews.current);
    const rest = restNow.current;
    const [pinsR, zoneR, rootR, ...chipR] = await Promise.all([
      measure(pinsBox.current), measure(pinZoneBox.current), measure(root.current), ...ids.map((id) => measure(chipViews.current[id])),
    ]);
    const restR = await Promise.all(rest.map((r) => measure(cardViews.current[r.id] ?? null)));
    geo.current = {
      // The ideas below the pins, as shown, for your own order within an urgency.
      rows: rest.flatMap((r, i) => (restR[i] ? [{ id: r.id, gravity: r.gravity, y: restR[i]!.y, h: restR[i]!.h }] : [])),
      rootY: rootR?.y ?? 0,
      pinsTop: pinsR?.y ?? 0,
      // The Pinned section (its header included, and half the gap below), or the "drag here to pin" box.
      zone: zoneR ? { top: zoneR.y - SPACE.s, bottom: zoneR.y + zoneR.h + SPACE.xl / 2 } : null,
      chips: ids.flatMap((id, i) => (chipR[i] ? [{ id, rect: chipR[i]! }] : [])),
    };
  }
  // The orb dropped on a Space chip (Things' Magic Plus): catch a thought in that Space. Only while Home is in front.
  useFocusEffect(
    useCallback(() => orbTargets.add(async (pt) => {
      const ids = Object.keys(chipViews.current);
      const rects = await Promise.all(ids.map((id) => measure(chipViews.current[id])));
      const chips = ids.flatMap((id, i) => (rects[i] ? [{ id, rect: rects[i]! }] : []));
      const hit = homeDrop({ finger: pt, id: '', chips, pins: [], pinZone: null });
      if (hit.kind !== 'space') return null;
      return () => router.push({ pathname: '/capture', params: { space: hit.id } });
    }), [router]),
  );
  /** Where the dragged card would land. `order` (a place within its urgency) only in Urgency order, unless `any`. */
  const hitAt = (id: string, at: DragAt, any = false): Hit => {
    const g = geo.current;
    if (!g) return { kind: 'none' };
    const pins = pinsNow.current.map((pid) => ({ id: pid, y: g.pinsTop + (layouts.current[pid]?.y ?? 0), h: layouts.current[pid]?.h ?? 80 }));
    const hit = homeDrop({ finger: at, id, chips: g.chips, pins, pinZone: g.zone });
    if (hit.kind !== 'none' || (!any && sortNow.current !== 'urgent')) return hit;
    return orderDrop({ finger: at, id, rows: g.rows, gap: SPACE.s });
  };
  /** The dragged idea's urgency, as shown (its order is only ever changed among these). */
  const groupOf = (id: string) => {
    const me = restNow.current.find((r) => r.id === id);
    return me ? restNow.current.filter((r) => r.gravity === me.gravity).map((r) => r.id) : [];
  };
  const dragging = useRef<Held | null>(null);
  const dragOf = (id: string): CardDrag => ({
    start: () => {
      haptic('light');
      dragging.current = hold(id);
      geo.current = null;
      lastHit.current = '';
      measuring.current = measureAll().catch(() => {});
      setDrag({ id, dx: 0, dy: 0, hit: { kind: 'none' } });
    },
    move: (at) => {
      const hit = hitAt(id, at);
      const k = hitKey(hit);
      if (k !== lastHit.current) {
        lastHit.current = k;
        if (k) haptic('select');
      }
      setDrag({ id, dx: at.dx, dy: at.dy, hit });
    },
    end: async (at) => {
      setDrag(null);
      if (!at) return;
      // A quick drop can come before the first measuring is back; and the pins are measured again, in case
      // anything above them moved while the card was held.
      await measuring.current;
      const pinsR = await measure(pinsBox.current);
      if (geo.current && pinsR) geo.current.pinsTop = pinsR.y;
      const id = dragging.current && dragging.current.at.now(dragging.current.id);
      if (!id) return;
      const hit = hitAt(id, at);
      const s = store.getState();
      if (hit.kind === 'space') {
        const name = s.spaces[hit.id]?.name ?? '';
        if (store.addToSpace([id], hit.id)) {
          haptic('success');
          undoToast(store, S.addedTo(name));
        } else if ((s.folderSpaces[id] ?? []).includes(hit.id)) toast(S.alreadyIn(name));
      } else if (hit.kind === 'pin') {
        const pinning = !s.folders[id]?.pinned;
        if (!movesPin(pinsNow.current, id, hit.before)) return;
        if (pinning) justPinned.mark([id], Date.now());
        if (store.pinAt(id, hit.before)) haptic('medium');
      } else if (hit.kind === 'order') {
        const group = groupOf(id);
        if (moves(group, id, hit.before) && store.setHomeOrder(moved(group, id, hit.before))) haptic('medium');
      } else if (sortNow.current !== 'urgent' && hitAt(id, at, true).kind === 'order') {
        // Dropped among its urgency while Home is sorted another way: say why it went back.
        toast(S.orderInUrgency);
      }
    },
  });
  const dropLine = (() => {
    if (drag?.hit.kind !== 'pin' || !sections.pinned.length) return null;
    const ids = pinsNow.current;
    // Nowhere else to go (the only pin, or back where it is): no line.
    if (!movesPin(ids, drag.id, drag.hit.before)) return null;
    const tops = ids.map((x) => layouts.current[x]?.y ?? 0);
    const hs = ids.map((x) => layouts.current[x]?.h ?? 80);
    const { before } = drag.hit;
    // In the middle of the gap between cards.
    return dropLineY(ids, tops, hs, ids.indexOf(drag.id), before) + (before === null ? 1 : -1) * (SPACE.s / 2) - 1;
  })();
  // Your own order: a line where the idea would land within its urgency (Home's coordinates).
  const orderLine = (() => {
    const g = geo.current;
    if (drag?.hit.kind !== 'order' || !g) return null;
    const group = groupOf(drag.id);
    if (!moves(group, drag.id, drag.hit.before)) return null;
    const before = drag.hit.before;
    const row = before ? g.rows.find((r) => r.id === before) : g.rows.filter((r) => group.includes(r.id) && r.id !== drag.id).at(-1);
    if (!row) return null;
    return (before ? row.y - SPACE.s / 2 : row.y + row.h + SPACE.s / 2) - g.rootY - 1;
  })();
  // Drag to select several (Select): hold on a card, then drag up or down; cards are measured as the hold begins.
  const cardViews = useRef<Record<string, View | null>>({});
  const cardRef = (id: string) => (v: View | null) => {
    if (v) cardViews.current[id] = v;
    else delete cardViews.current[id];
  };
  const sweepRows = useRef<{ id: string; y: number; h: number }[]>([]);
  const sweepFrom = useRef<{ y: number; picked: string[]; at: Follow } | null>(null);
  const lastSwept = useRef('');
  const sweepGesture = Gesture.Pan()
    .enabled(selecting)
    .activateAfterLongPress(300)
    .runOnJS(true)
    .onStart(async (e) => {
      // Nothing is selected from the last sweep's positions while this one measures.
      sweepRows.current = [];
      const from = { y: e.absoluteY, picked, at: store.follow() };
      sweepFrom.current = from;
      lastSwept.current = '';
      const ids = Object.keys(cardViews.current);
      const rects = await Promise.all(ids.map((id) => measure(cardViews.current[id])));
      sweepRows.current = ids.flatMap((id, i) => (rects[i] ? [{ id, y: rects[i]!.y, h: rects[i]!.h }] : []));
      haptic('light');
      const next = sweep(sweepRows.current, picked, e.absoluteY, e.absoluteY);
      lastSwept.current = next.join(',');
      setMarked(next.map((id) => ({ id, at: from.at })));
    })
    .onUpdate((e) => {
      const from = sweepFrom.current;
      if (!from || !sweepRows.current.length) return;
      const next = sweep(sweepRows.current, from.picked, from.y, e.absoluteY);
      const k = next.join(',');
      if (k !== lastSwept.current) {
        lastSwept.current = k;
        haptic('select');
        setMarked(next.map((id) => ({ id, at: from.at })));
      }
    })
    .onEnd(() => {
      sweepFrom.current = null;
    });
  const lifted = (id: string) =>
    drag?.id === id ? { transform: [{ translateX: drag.dx }, { translateY: drag.dy }], zIndex: 10, opacity: 0.85 } : undefined;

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
        // A ref, not `fan`: cards re-render only when what they show changes, so this closure can be old.
        onOpen: () => {
          if (fanUp.current) return;
          router.push({ pathname: '/folder/[id]', params: { id: f.id } });
        },
        onPin: () => {
          if (!f.pinned) justPinned.mark([f.id], Date.now());
          store.setPinned(f.id, !f.pinned);
          haptic('light');
        },
        onDone: () => {
          const done = f.completedAt === null;
          if (store.setDone(f.id, done)) {
            haptic(done ? 'success' : 'light');
            if (done) orbDone.emit();
            undoToast(store, done ? S.markedDone : S.broughtBack);
          }
        },
        onSpaces: () => router.push({ pathname: '/folder-spaces/[id]', params: { id: f.id } }),
        onDelete: () => {
          if (store.deleteFolder(f.id)) undoToast(store, S.deletedFolder);
        },
        onMove: pinnedSection ? (to) => movePin(f, to) : undefined,
        onHold: (x, y) => openFan(f.id, x, y),
        onHoldMove: (x, y) => {
          if (holding.current) setFanFinger({ x: x - rootAt.current.x, y: y - rootAt.current.y });
        },
        onHoldEnd: () => {
          if (!holding.current) return;
          holding.current = false;
          setFanFinger(null);
          setFanRelease((n) => n + 1);
        },
      }}
      onDrag={selecting && f.completedAt === null ? dragOf(f.id) : undefined}
    />
  );

  /** Hold an idea: its options fan out from the finger, kept on screen clear of the status bar and the orb. */
  const openFan = (id: string, x: number, y: number) => {
    const f = store.getState().folders[id];
    const rootView = root.current;
    if (!f || selecting || !rootView) return;
    const held = hold(id);
    // Numbered now, not when measured, so an older fan tucking in meanwhile can't clear this one's guard.
    const seq = ++fanSeq.current;
    fanUp.current = true;
    holding.current = true;
    setFanFinger(null);
    rootView.measureInWindow((rx, ry, w, h) => {
      if (seq !== fanSeq.current) return;
      rootAt.current = { x: rx, y: ry };
      const options = ideaFanOptions(f, parseTucked(store.getState().kv[TUCKED_KEY]).has(id));
      const area = { x: 0, y: safeTop, width: w, height: Math.max(0, h - safeTop - 110) };
      const { origin, spots } = noteFanSpots({ x: x - rx, y: y - ry }, area, options.length);
      haptic('light');
      setFan({ held, seq, options, origin, spots, area });
    });
  };
  const runFan = (held: Held, key: string) => {
    const id = held.at.now(held.id);
    if (!id || !store.getState().folders[id]) return;
    switch (key) {
      case 'tuck':
        // Tuck mode: this idea is marked; tap others to mark them too, then Tuck away in the bar.
        haptic('light');
        setMarked([held]);
        setTuckMode(true);
        setSelecting(true);
        AccessibilityInfo.announceForAccessibility(S.ideaFan.tuckModeHint);
        return;
      case 'untuck':
        if (store.setTucked([id], false)) {
          haptic('light');
          undoToast(store, S.ideaFan.broughtBackToast);
        }
        return;
      case 'open':
        return router.push({ pathname: '/folder/[id]', params: { id } });
      case 'pin':
      case 'unpin':
        if (key === 'pin') justPinned.mark([id], Date.now());
        store.setPinned(id, key === 'pin');
        return;
      case 'done':
      case 'undone':
        if (store.setDone(id, key === 'done')) {
          haptic(key === 'done' ? 'success' : 'light');
          if (key === 'done') orbDone.emit();
          undoToast(store, key === 'done' ? S.markedDone : S.broughtBack);
        }
        return;
      case 'spaces':
        return router.push({ pathname: '/folder-spaces/[id]', params: { id } });
      case 'delete':
        if (store.deleteFolder(id)) undoToast(store, S.deletedFolder);
        return;
    }
    // The second ring, after Urgency: one of the five, or Clear.
    const g = gravityFromFanKey(key);
    if (g !== undefined && store.setUrgency(id, g)) {
      undoToast(store, g === null ? S.ideaFan.urgencyCleared : S.ideaFan.urgencySet(S.gravityNames[g - 1]));
    }
  };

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

  const empty = !sections.pinned.length && !sections.rest.length && !done.length && !tucked.length;

  return (
    <View ref={root} collapsable={false} style={{ flex: 1 }}>
      <Screen
        retapKey="/"
        compactAction={selecting ? undefined : { label: S.search, symbol: 'magnifyingglass', onPress: () => router.push('/search') }}
        tint={scope?.color ?? null}
        title={scope ? scope.name : S.homeTitle}
        centerTitle
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.m }}>
            {!selecting ? (
              <Pressable accessibilityLabel={S.tell.open} haptic="light" onPress={() => router.push('/tell')}>
                <SymbolView name="mic.circle.fill" size={26} tintColor={p.accentBright} />
              </Pressable>
            ) : null}
            {!selecting || tuckMode ? (
              <Pressable accessibilityLabel={S.homeView} haptic="light" onPress={chooseView}>
                <SymbolView name={view.sort !== 'recent' || urgencyHex ? 'line.3.horizontal.decrease.circle.fill' : 'line.3.horizontal.decrease.circle'} size={24} tintColor={p.accentBright} />
              </Pressable>
            ) : null}
            {empty ? null : (
              // Tuck mode keeps Home's header as it is; Select here turns tuck mode into Select, keeping what's marked.
              <Pressable accessibilityLabel={selecting && !tuckMode ? S.done : S.select} haptic="light" onPress={() => (tuckMode ? setTuckMode(false) : selecting ? endSelect() : setSelecting(true))}>
                {selecting && !tuckMode ? (
                  <Text variant="headline" color="accentBright">{S.done}</Text>
                ) : (
                  <SymbolView name="checkmark.circle" size={24} tintColor={p.accentBright} />
                )}
              </Pressable>
            )}
          </View>
        }
        contentOffset={{ x: 0, y: initialY }}
        scrollEventThrottle={16}
        onScroll={onScroll}
        onScrollEndDrag={onRelease}
        onMomentumScrollEnd={onSettle}
      >
        <SpaceBar
          spaces={spaceList}
          current={sections.spaceId}
          onChange={(id) => store.setKv('home.space', id ?? '')}
          hot={drag?.hit.kind === 'space' ? drag.hit.id : null}
          color={colorChip}
          onClearColor={() => setView({ ...view, color: null })}
          chipRef={(id, v) => {
            if (v) chipViews.current[id] = v;
            else delete chipViews.current[id];
          }}
        />
        {empty ? (
          urgencyHex ? (
            <View>
              <Empty title={S.colorEmpty} body={S.colorEmptyBody} />
              <Pressable
                accessibilityLabel={S.showAllColors}
                haptic="light"
                onPress={() => setView({ ...view, color: null })}
                style={{ alignSelf: 'center', backgroundColor: p.accent, borderRadius: RADIUS.m, paddingHorizontal: SPACE.l }}
              >
                <Text variant="headline" color="onAccent">{S.showAllColors}</Text>
              </Pressable>
            </View>
          ) : scope ? (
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
            <View style={{ gap: SPACE.xl }}>
              <Empty title={S.homeEmptyTitle} body={S.homeEmptyBody} />
              <StartCards />
            </View>
          )
        ) : (
          // Cards visibly go where they went (Things): pinned ones rise into Pinned, unpinned and done ones come down;
          // the rest make room on the snappy spring. Nothing moves on first load or when the Space or order changes.
          <LayoutAnimationConfig skipEntering skipExiting key={`${sections.spaceId}|${view.sort}|${urgencyHex}`}>
          <GestureDetector gesture={sweepGesture}>
          <View style={{ gap: SPACE.xl }}>
            {!selecting || tuckMode ? <StartCards /> : null}
            {!selecting || tuckMode ? <Tip id="home-hold" ready={sections.pinned.length + sections.rest.length >= 3} /> : null}
            {sections.pinned.length ? (
              <Animated.View layout={FLY} entering={FadeIn} ref={pinZoneBox} collapsable={false} style={{ gap: SPACE.s, zIndex: drag && pinsNow.current.includes(drag.id) ? 10 : 0 }}>
                <Text variant="footnote" color="inkSoft">{S.pinned.toUpperCase()}</Text>
                <View ref={pinsBox} collapsable={false} style={{ gap: SPACE.s }}>
                  {dropLine !== null ? (
                    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: dropLine, height: 2, borderRadius: 1, backgroundColor: p.accentBright, zIndex: 20 }} />
                  ) : null}
                  {sections.pinned.map((f) => (
                    <Animated.View
                      key={f.id}
                      ref={cardRef(f.id)}
                      layout={FLY}
                      entering={FadeInDown.springify().damping(SPRINGS.snappy.damping).stiffness(SPRINGS.snappy.stiffness)}
                      exiting={FadeOut.duration(CROSSFADE_MS)}
                      onLayout={(e) => (layouts.current[f.id] = { y: e.nativeEvent.layout.y, h: e.nativeEvent.layout.height })}
                      style={lifted(f.id)}
                    >
                      {card(f, true)}
                    </Animated.View>
                  ))}
                </View>
              </Animated.View>
            ) : null}
            {selecting && !sections.pinned.length && sections.rest.length ? (
              <View
                ref={pinZoneBox}
                collapsable={false}
                style={{
                  minHeight: 56, borderRadius: RADIUS.m, borderWidth: drag?.hit.kind === 'pin' ? 2 : 1, borderStyle: 'dashed',
                  borderColor: drag?.hit.kind === 'pin' ? p.accentBright : p.line, alignItems: 'center', justifyContent: 'center',
                }}
              >
                <Text variant="subhead" color="inkSoft">{S.dropToPin}</Text>
              </View>
            ) : null}
            {sections.rest.length ? (
              <Animated.View layout={FLY} style={{ gap: SPACE.s }}>
                {sections.pinned.length ? <Text variant="footnote" color="inkSoft">{S.recent.toUpperCase()}</Text> : null}
                {sections.rest.map((f) => (
                  <Animated.View
                    key={f.id}
                    ref={cardRef(f.id)}
                    layout={FLY}
                    entering={FadeInUp.springify().damping(SPRINGS.snappy.damping).stiffness(SPRINGS.snappy.stiffness)}
                    exiting={FadeOut.duration(CROSSFADE_MS)}
                    style={lifted(f.id)}
                  >
                    {card(f, false)}
                  </Animated.View>
                ))}
              </Animated.View>
            ) : null}
            {tucked.length ? (
              <Animated.View layout={FLY} entering={FadeIn} style={{ gap: SPACE.s }}>
                <Pressable
                  accessibilityLabel={`${S.ideaFan.tuckedAway}, ${tucked.length}`}
                  accessibilityState={{ expanded: showTucked }}
                  haptic="select"
                  onPress={() => setShowTucked((v) => !v)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s }}
                >
                  <SymbolView name="tray" size={13} tintColor={p.inkSoft} />
                  <Text variant="footnote" color="inkSoft">{S.ideaFan.tuckedAway.toUpperCase()} · {tucked.length}</Text>
                  <Text variant="footnote" color="inkFaint">{showTucked ? '▾' : '▸'}</Text>
                </Pressable>
                {showTucked
                  ? tucked.map((f) => (
                      <Animated.View key={f.id} layout={FLY} entering={FadeInUp} exiting={FadeOut.duration(CROSSFADE_MS)} style={{ opacity: 0.8 }}>
                        {card(f, false)}
                      </Animated.View>
                    ))
                  : null}
              </Animated.View>
            ) : null}
            {done.length ? (
              <Animated.View layout={FLY} entering={FadeIn} style={{ gap: SPACE.s }}>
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
                {showDone
                  ? done.map((f) => (
                      <Animated.View key={f.id} layout={FLY} entering={FadeInUp} exiting={FadeOut.duration(CROSSFADE_MS)} style={{ opacity: 0.6 }}>
                        {card(f, false)}
                      </Animated.View>
                    ))
                  : null}
              </Animated.View>
            ) : null}
          </View>
          </GestureDetector>
          </LayoutAnimationConfig>
        )}
      </Screen>
      {selecting && !tuckMode ? (
        <View
          style={{
            position: 'absolute', left: SPACE.l, right: SPACE.l, bottom: insets.bottom + ORB_DEFAULT + SPACE.l, backgroundColor: p.surface, borderRadius: RADIUS.l,
            flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SPACE.m,
            borderWidth: 0.5, borderColor: p.line,
          }}
        >
          <Text variant="subhead" color="inkSoft" numberOfLines={1} style={{ flexShrink: 1 }}>{S.selected(picked.length)}</Text>
          <View style={{ flexDirection: 'row' }}>
            <Pressable accessibilityLabel={S.ideaFan.tuckAway} disabled={!picked.length} onPress={tuckPicked} style={{ paddingHorizontal: SPACE.s }}>
              <Text variant="headline" color="accentBright">{S.ideaFan.tuck}</Text>
            </Pressable>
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
              style={{ paddingHorizontal: SPACE.s }}
            >
              <Text variant="headline" color="accentBright">{S.pin}</Text>
            </Pressable>
            <Pressable
              accessibilityLabel={S.addToSpace}
              disabled={!picked.length}
              onPress={() =>
                chooseSpace((sid) => {
                  if (store.addToSpace(pickedNow(), sid)) {
                    haptic('success');
                    undoToast(store, S.addedTo(spaces[sid]?.name ?? ''));
                  }
                  endSelect();
                })
              }
              style={{ paddingHorizontal: SPACE.s }}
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
              style={{ paddingHorizontal: SPACE.s }}
            >
              <Text variant="headline" color="stop">{S.delete}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
      {orderLine !== null ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: PAGE_MARGIN, right: PAGE_MARGIN, top: orderLine, height: 2, borderRadius: 1, backgroundColor: p.accentBright }} />
      ) : null}
      <TuckDock
        open={tuckMode}
        count={picked.length}
        bottom={insets.bottom + ORB_DEFAULT + SPACE.l}
        onCancel={endSelect}
        onTuck={tuckPicked}
      />
      {fan ? (
        <NoteFan
          key={fan.seq}
          options={fan.options}
          origin={fan.origin}
          spots={fan.spots}
          announce={S.ideaFan.options}
          finger={fanFinger}
          release={fanRelease}
          // The second ring springs from the same point, placed for its own size.
          place={(n) => noteFanSpots(fan.origin, fan.area, n).spots}
          ringFor={(k) =>
            k === 'urgency'
              ? { options: urgencyFanOptions(store.getState().folders[fan.held.at.now(fan.held.id) ?? '']?.gravity ?? null), announce: S.ideaFan.urgencyOptions }
              : null
          }
          onChoose={(k) => runFan(fan.held, k)}
          onClose={() => {
            // Only the newest fan clears the guard (a fan tucking in as another opens keeps it up).
            if (fanSeq.current === fan.seq) fanUp.current = false;
            setFan((was) => (was?.seq === fan.seq ? null : was));
          }}
        />
      ) : null}
    </View>
  );
}
