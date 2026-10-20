/**
 * A folder: it zooms open from its card. One scroll — title, color, Spaces, how
 * much it matters, when it's scheduled, then its lines. Closing a folder that has
 * nothing in it removes it (Budge's rule).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActionSheetIOS, InputAccessoryView, Keyboard, TextInput, View } from 'react-native';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { useStore, useStoreState } from '../../src/data/StoreProvider';
import { shallowEqual } from '../../src/data/memo';
import { isBlankFolder, shortcut, slashQuery } from '../../src/logic/folder/blocksInput';
import { dropTarget } from '../../src/logic/folder/reorder';
import { orbDone } from '../../src/logic/orb/mood';
import { PICK_SYMBOLS } from '../../src/design/symbols';
import { parseTemplates, templateFrom, withTemplate } from '../../src/logic/folder/templates';
import { newId } from '../../src/data/ids';
import { foldedUnder, parseFolds, sectionOf, toUnfold, toggleFold as toggleFoldIn, visibleLines } from '../../src/logic/folder/fold';
import { SymbolView } from 'expo-symbols';
import { describeSchedule, upcomingSchedules } from '../../src/logic/board/describe';
import { localDateKey } from '../../src/logic/services/time';
import { BlockRow } from '../../src/folder/BlockRow';
import { SlashMenu } from '../../src/folder/SlashMenu';
import { Tip, toast } from '../../src/ui';
import { Chip, ColorDots, Empty, GravityPicker, Pressable, Screen, Text, ToastHost, undoToast, useTextStyle, useTheme } from '../../src/ui';
import { haptic } from '../../src/design/haptics';
import { FONTS, TYPE } from '../../src/design/type';
import { RADIUS, SPACE } from '../../src/design/space';
import type { BlockKind } from '../../src/data/store';
import { S } from '../../src/strings';
import { homeSpace } from '../../src/logic/sync/outgoing';
import { readHomes, readMembers, readState, sharedMap } from '../../src/sync/engine';

/** Minutes to get there: a number pad with a Done bar; saves on Done, on leaving the field, and if the folder closes mid-edit. */
function TravelField({ value, onSave }: { value: number | null; onSave: (n: number | null) => void }) {
  const { p } = useTheme();
  const [text, setText] = useState(value === null ? '' : String(value));
  const latest = useRef(text);
  latest.current = text;
  const commit = () => {
    const t = latest.current.trim();
    const n = t === '' ? null : Number(t);
    if (n === null || (Number.isInteger(n) && n >= 0 && n < 600)) {
      if (n !== value) onSave(n);
    } else setText(value === null ? '' : String(value)); // not a time it could be: back to what was saved
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => () => commitRef.current(), []);
  return (
    <>
      <TextInput
        value={text}
        onChangeText={(t) => setText(t.replace(/[^0-9]/g, '').slice(0, 3))}
        onEndEditing={commit}
        keyboardType="number-pad"
        inputAccessoryViewID="travel-done"
        placeholder="0"
        placeholderTextColor={p.inkFaint}
        accessibilityLabel={`${S.travel}, minutes`}
        style={{ minWidth: 56, minHeight: 36, fontFamily: FONTS.ui, fontSize: TYPE.callout.size, color: p.ink, backgroundColor: p.surface, borderRadius: 8, paddingHorizontal: SPACE.s, textAlign: 'right' }}
      />
      <InputAccessoryView nativeID="travel-done">
        <View style={{ alignItems: 'flex-end', backgroundColor: p.surfaceSunken, paddingHorizontal: SPACE.l, borderTopWidth: 0.5, borderColor: p.line }}>
          <Pressable accessibilityLabel={S.done} onPress={() => Keyboard.dismiss()}>
            <Text variant="headline" color="accentBright">{S.done}</Text>
          </Pressable>
        </View>
      </InputAccessoryView>
    </>
  );
}

function Label({ children }: { children: string }) {
  return <Text variant="footnote" color="inkSoft" style={{ marginTop: SPACE.l, marginBottom: SPACE.s }}>{children.toUpperCase()}</Text>;
}

export default function FolderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const store = useStore();
  const router = useRouter();
  const { p } = useTheme();
  const titleStyle = useTextStyle('title');
  const folder = useStoreState((s) => s.folders[id]);
  const blocks = useStoreState(
    (s) => Object.values(s.blocks).filter((b) => b.folderId === id).sort((a, b) => a.position - b.position),
    shallowEqual,
  );
  const allSchedules = useStoreState((s) => Object.values(s.schedules).filter((x) => x.folderId === id), shallowEqual);
  // Its times still ahead (a folder can hold several — a work rota); the first carries the travel time for all.
  const times = useMemo(() => upcomingSchedules(allSchedules, localDateKey()), [allSchedules]);
  // The travel field follows the first timed time still ahead (else any timed one).
  const schedule = times.find((x) => x.startMinute !== null) ?? allSchedules.find((x) => x.startMinute !== null) ?? allSchedules[0] ?? null;
  const [allTimes, setAllTimes] = useState(false);
  const mySpaces = useStoreState((s) => s.folderSpaces[id]);
  // Shared Spaces: the Space this folder is shared in (its home), who's in it, and who's me — for "For …".
  const syncKv = useStoreState((s) => s.kv['sync.v1']);
  const membersKv = useStoreState((s) => s.kv['sync.members']);
  const homesKv = useStoreState((s) => s.kv['sync.homes']);
  const me = useStoreState((s) => s.kv['sync.me'] ?? null);
  const people = useMemo(() => {
    const home = homeSpace(mySpaces ?? [], sharedMap(readState({ 'sync.v1': syncKv ?? '' })), readHomes({ 'sync.homes': homesKv ?? '{}' }).get(id));
    if (home === null) return null;
    const list = readMembers({ 'sync.members': membersKv ?? '[]' }).filter((m) => m.spaceId === home);
    return list.map((m, i) => ({ id: m.userId, name: m.userId === me ? S.me : m.name || S.someone(i + 1) }));
  }, [mySpaces, syncKv, membersKv, homesKv, me, id]);
  const whoFor = (to: string | null | undefined) => (to ? (people?.find((x) => x.id === to)?.name ?? S.someone(0)) : S.everyone);
  function pickWho(scheduleId: string) {
    if (!people) return;
    const opts = [S.everyone, ...people.map((x) => x.name), S.cancel];
    ActionSheetIOS.showActionSheetWithOptions({ options: opts, cancelButtonIndex: opts.length - 1, title: S.forWhomTitle, message: S.forWhomHelp }, (k) => {
      if (k === 0) store.assignSchedule(scheduleId, null);
      else if (k > 0 && k <= people.length) store.assignSchedule(scheduleId, people[k - 1].id);
    });
  }
  const spaces = useStoreState((s) => s.spaces);
  const spaceList = useMemo(() => Object.values(spaces).sort((a, b) => a.position - b.position), [spaces]);
  // Folded headings (kept per folder in kv): what's shown is the lines outside folded sections.
  const foldsRaw = useStoreState((s) => s.kv['folds.v1']);
  const folded = useMemo(() => new Set(parseFolds(foldsRaw)[id] ?? []), [foldsRaw, id]);
  const shown = useMemo(() => visibleLines(blocks, folded), [blocks, folded]);
  /** The lines now, in order, and the ones shown (rows are memoized: never trust what a row captured). */
  const linesNow = () =>
    Object.values(store.getState().blocks)
      .filter((x) => x.folderId === id)
      .sort((x, y) => x.position - y.position);
  const foldsNow = () => parseFolds(store.getState().kv['folds.v1']);
  const shownNow = () => visibleLines(linesNow(), new Set(foldsNow()[id] ?? []));
  const writeFolds = (m: ReturnType<typeof parseFolds>) => {
    // Folders that are gone take their folds with them.
    const live = store.getState().folders;
    store.setKv('folds.v1', JSON.stringify(Object.fromEntries(Object.entries(m).filter(([k]) => live[k]))));
  };
  const toggleFold = (headingId: string) =>
    writeFolds(toggleFoldIn(foldsNow(), id, headingId, linesNow().filter((x) => x.kind === 'heading').map((x) => x.id)));
  /** Runs an edit that can change sections (a kind change, a move, a delete); whatever was showing stays showing. */
  const keepShown = (edit: () => void) => {
    const was = new Set(shownNow().map((x) => x.id));
    edit();
    const m = foldsNow();
    const open = toUnfold(linesNow(), new Set(m[id] ?? []), was);
    if (open.length) writeFolds({ ...m, [id]: (m[id] ?? []).filter((h) => !open.includes(h)) });
  };
  /** A line that lands in a folded section (added, moved) unfolds it, so it never vanishes. */
  const reveal = (lineId: string) => {
    const h = sectionOf(linesNow(), lineId);
    if (h && (foldsNow()[id] ?? []).includes(h)) toggleFold(h);
  };
  const refs = useRef<Record<string, TextInput | null>>({});
  const [focusId, setFocusId] = useState<string | null>(null);
  // Dragging a line: where each line is, which one moves, and where it would land.
  const layouts = useRef<Record<string, { y: number; h: number }>>({});
  const [drag, setDrag] = useState<{ id: string; dy: number } | null>(null);
  const lastTarget = useRef(-1);
  /** The lines as they are now (rows are memoized, so never trust an index captured at render). */
  const target = (lineId: string, dy: number) => {
    const ids = shownNow().map((x) => x.id);
    const from = ids.indexOf(lineId);
    return { from, ...dropTarget(ids, ids.map((x) => layouts.current[x]?.y ?? 0), ids.map((x) => layouts.current[x]?.h ?? 40), from, dy) };
  };
  const pendingFocus = useRef<string | null>(null);

  // Remember the open folder (reopened on launch); on close, a blank folder goes.
  useEffect(() => {
    store.setKv('folder.open', id);
    return () => {
      store.setKv('folder.open', '');
      const s = store.getState();
      const f = s.folders[id];
      if (!f) return;
      const bl = Object.values(s.blocks).filter((b) => b.folderId === id);
      const has = Object.values(s.schedules).some((x) => x.folderId === id);
      if (isBlankFolder(f, bl, has, s.folderSpaces[id] ?? [])) store.discardFolder(id);
    };
  }, [id, store]);

  useEffect(() => {
    const want = pendingFocus.current;
    // A line that isn't shown can't take focus now — and mustn't grab it later, when its section opens.
    if (want && !shown.some((x) => x.id === want)) pendingFocus.current = null;
    else if (want && refs.current[want]) {
      refs.current[want]!.focus();
      pendingFocus.current = null;
    }
  });

  if (!folder) {
    return (
      <Screen>
        <Empty title="This folder isn't here anymore" body="It may have been deleted. Undo on Home can bring it back." />
      </Screen>
    );
  }

  const have = mySpaces ?? [];
  const addAfter = (after?: string, kind: BlockKind = 'text') => {
    const b = store.addBlock(id, kind, after);
    if (b) {
      reveal(b.id);
      pendingFocus.current = b.id;
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: p.ground }}>
      <Screen automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled">
        <Link.AppleZoomTarget>
          <View>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 0 }}>
              {/* A blank folder goes when it closes, so there's nothing to mark done. */}
              {isBlankFolder(folder, blocks, !!schedule, mySpaces ?? []) ? <View style={{ marginRight: 'auto' }} /> : (
              <Pressable
                accessibilityLabel={folder.completedAt === null ? S.markDone : S.notDoneYet}
                onPress={() => {
                  const done = folder.completedAt === null;
                  if (store.setDone(id, done)) {
                    haptic(done ? 'success' : 'light');
                    if (done) orbDone.emit();
                    undoToast(store, done ? S.markedDone : S.broughtBack);
                    if (done) router.back();
                  }
                }}
                style={{ marginRight: 'auto' }}
              >
                <Text variant="headline" color="inkSoft">{folder.completedAt === null ? S.markDone : S.notDoneYet}</Text>
              </Pressable>
              )}
              <Pressable accessibilityLabel={S.closeFolder} haptic="light" onPress={() => router.back()}>
                <Text variant="headline" color="accentBright">{S.closeFolder}</Text>
              </Pressable>
            </View>
            <TextInput
              value={folder.title}
              onChangeText={(t) => store.updateFolder(id, { title: t })}
              placeholder={S.untitled}
              placeholderTextColor={p.inkFaint}
              autoFocus={!folder.title && blocks.length === 0}
              multiline
              submitBehavior="blurAndSubmit"
              onSubmitEditing={() => (blocks.length ? refs.current[blocks[0].id]?.focus() : addAfter())}
              accessibilityLabel={S.folderTitle}
              style={{ ...titleStyle, color: p.ink, marginTop: SPACE.m }}
            />
            {(allTimes ? times : times.slice(0, 3)).map((sc) => (
              <View key={sc.id} style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.m }}>
                <Text variant="callout" color="accentBright">{describeSchedule(sc, localDateKey())}</Text>
                {people ? (
                  <Pressable accessibilityLabel={`${S.forWhom(whoFor(sc.assignedTo))}. ${S.forWhomTitle}`} haptic="select" onPress={() => pickWho(sc.id)}>
                    <Text variant="subhead" color="inkSoft">{S.forWhom(whoFor(sc.assignedTo))}</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityLabel={`${S.removeSchedule}, ${describeSchedule(sc, localDateKey())}`}
                  onPress={() => {
                    if (store.removeSchedule(sc.id)) undoToast(store, S.removedSchedule);
                  }}
                >
                  <Text variant="subhead" color="inkSoft">{S.removeSchedule}</Text>
                </Pressable>
              </View>
            ))}
            {times.length > 3 ? (
              <Pressable accessibilityLabel={allTimes ? S.fewerTimes : S.moreTimes(times.length - 3)} haptic="select" onPress={() => setAllTimes((v) => !v)} style={{ alignSelf: 'flex-start' }}>
                <Text variant="subhead" color="inkSoft">{allTimes ? S.fewerTimes : S.moreTimes(times.length - 3)}</Text>
              </Pressable>
            ) : null}
            {schedule && schedule.startMinute !== null ? (
              <View style={{ marginTop: SPACE.s, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s }}>
                  <Text variant="callout" color="inkSoft">{S.travel}</Text>
                  <TravelField
                    key={`travel:${schedule.id}`}
                    value={schedule.travelMinutes}
                    onSave={(n) => store.setTravel(id, n)}
                  />
                  <Text variant="callout" color="inkSoft">{S.travelUnit}</Text>
                </View>
                <Text variant="footnote" color="inkFaint">{S.travelHelp}</Text>
              </View>
            ) : null}
          </View>
        </Link.AppleZoomTarget>

        <View style={{ marginTop: SPACE.l, gap: 2 }}>
          {(() => {
            if (!drag) return null;
            const ids = shown.map((x) => x.id);
            const from = ids.indexOf(drag.id);
            if (from < 0) return null;
            const tops = ids.map((x) => layouts.current[x]?.y ?? 0);
            const hs = ids.map((x) => layouts.current[x]?.h ?? 40);
            const t = dropTarget(ids, tops, hs, from, drag.dy);
            const others = ids.filter((x) => x !== drag.id);
            const y = t.before ? layouts.current[t.before]?.y ?? 0 : (() => { const last = others[others.length - 1]; const l = last ? layouts.current[last] : undefined; return l ? l.y + l.h : 0; })();
            return <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: y - 1, height: 2, borderRadius: 1, backgroundColor: p.accentBright, zIndex: 20 }} />;
          })()}
          <Tip id="folder-drag" ready={blocks.length >= 2} />
          {shown.map((b) => {
            const q = focusId === b.id ? slashQuery(b.body) : null;
            const dragging = drag?.id === b.id;
            return (
              <View
                key={b.id}
                onLayout={(e) => (layouts.current[b.id] = { y: e.nativeEvent.layout.y, h: e.nativeEvent.layout.height })}
                style={dragging ? { transform: [{ translateY: drag!.dy }], zIndex: 10, opacity: 0.85, backgroundColor: p.surface, borderRadius: RADIUS.s } : undefined}
              >
                <BlockRow
                  ref={(r) => {
                    refs.current[b.id] = r;
                  }}
                  block={b}
                  onFocus={() => setFocusId(b.id)}
                  onChange={(body) => {
                    const sc = shortcut(body);
                    if (sc && b.kind === 'text') keepShown(() => store.updateBlock(b.id, sc));
                    else store.updateBlock(b.id, { body });
                  }}
                  onToggle={() => store.updateBlock(b.id, { checked: !b.checked })}
                  fold={b.kind === 'heading' ? { folded: folded.has(b.id), count: foldedUnder(blocks, b.id), toggle: () => toggleFold(b.id) } : undefined}
                  onDrag={b.kind === 'heading' && folded.has(b.id) ? undefined : {
                    start: () => {
                      haptic('light');
                      lastTarget.current = target(b.id, 0).from;
                      setDrag({ id: b.id, dy: 0 });
                    },
                    move: (dy) => {
                      const t = target(b.id, dy);
                      if (t.index !== lastTarget.current) {
                        lastTarget.current = t.index;
                        haptic('select');
                      }
                      setDrag({ id: b.id, dy });
                    },
                    end: (dy) => {
                      setDrag(null);
                      const t = target(b.id, dy);
                      if (t.from >= 0 && t.index !== t.from) {
                        keepShown(() => store.moveBlock(b.id, t.before));
                        reveal(b.id);
                        haptic('medium');
                      }
                    },
                  }}
                  onReturn={() => addAfter(b.id, b.kind === 'check' ? 'check' : 'text')}
                  onBackspaceEmpty={() => {
                    // Looked up now, not when this row last rendered (rows are memoized).
                    const now = shownNow();
                    const prev = now[now.findIndex((x) => x.id === b.id) - 1];
                    keepShown(() => store.deleteBlock(b.id));
                    if (prev) pendingFocus.current = prev.id;
                  }}
                />
                {q !== null ? (
                  <SlashMenu
                    query={q}
                    onPick={(kind) => {
                      keepShown(() => store.updateBlock(b.id, { kind, body: '' }));
                      pendingFocus.current = b.id;
                    }}
                  />
                ) : null}
              </View>
            );
          })}
          <Pressable accessibilityLabel={S.addLine} onPress={() => addAfter(linesNow().at(-1)?.id)} style={{ alignSelf: 'flex-start' }}>
            <Text variant="callout" color="inkFaint">+ {S.addLine}</Text>
          </Pressable>
        </View>

        <Label>{S.spacesTitle}</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s }}>
          {spaceList.map((sp) => (
            <Chip
              key={sp.id}
              label={sp.name}
              color={sp.color}
              selected={have.includes(sp.id)}
              onPress={() => store.setFolderSpaces(id, have.includes(sp.id) ? have.filter((x) => x !== sp.id) : [...have, sp.id])}
            />
          ))}
          <Chip label={`+ ${S.newSpace}`} onPress={() => router.push('/spaces')} />
        </View>

        <Label>{S.icon}</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.xs }}>
          {[null, ...PICK_SYMBOLS].map((sym) => {
            const on = folder.symbol === sym;
            return (
              <Pressable
                key={sym ?? 'none'}
                accessibilityLabel={sym ? sym.replace(/\./g, ' ') : 'No icon'}
                accessibilityState={{ selected: on }}
                haptic="select"
                onPress={() => store.updateFolder(id, { symbol: sym })}
                style={{ width: 44, alignItems: 'center', borderRadius: RADIUS.s, backgroundColor: on ? p.surfaceSunken : 'transparent' }}
              >
                {sym ? <SymbolView name={sym as never} size={20} tintColor={on ? p.accentBright : p.inkSoft} /> : <Text variant="footnote" color={on ? 'accentBright' : 'inkFaint'}>None</Text>}
              </Pressable>
            );
          })}
        </View>

        <Label>{S.color}</Label>
        <ColorDots value={folder.color} onChange={(c) => store.updateFolder(id, { color: c })} />

        <Label>{S.gravityTitle}</Label>
        <GravityPicker value={folder.gravity} onChange={(g) => store.updateFolder(id, { gravity: g })} />

        {blocks.some((b) => b.body.trim()) ? (
          <Pressable
            accessibilityLabel={S.templates.save}
            accessibilityHint={S.templates.saveHint}
            haptic="light"
            onPress={() => {
              const t = templateFrom(folder, blocks, newId());
              store.setKv('templates.v1', JSON.stringify(withTemplate(parseTemplates(store.getState().kv['templates.v1']), t)));
              toast(S.templates.saved(t.title || S.untitled));
            }}
            style={{ alignSelf: 'flex-start', marginTop: SPACE.xl }}
          >
            <Text variant="callout" color="accentBright">{S.templates.save}</Text>
          </Pressable>
        ) : null}
      </Screen>
      <InputAccessoryView nativeID="block-tools">
        <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: p.surfaceSunken, borderTopWidth: 0.5, borderColor: p.line, paddingHorizontal: SPACE.s }}>
          {(['text', 'heading', 'check'] as const).map((k) => (
            <Pressable
              key={k}
              accessibilityLabel={S.lineTools[k]}
              haptic="select"
              onPress={() => focusId && keepShown(() => store.updateBlock(focusId, { kind: k }))}
              style={{ paddingHorizontal: SPACE.m }}
            >
              <Text variant="subhead" color="ink">{S.lineTools[k]}</Text>
            </Pressable>
          ))}
          <Pressable accessibilityLabel={S.lineTools.add} haptic="light" onPress={() => addAfter(focusId ?? undefined)} style={{ paddingHorizontal: SPACE.m }}>
            <Text variant="subhead" color="accentBright">{S.lineTools.add}</Text>
          </Pressable>
          <Pressable accessibilityLabel={S.lineTools.done} onPress={() => Keyboard.dismiss()} style={{ marginLeft: 'auto', paddingHorizontal: SPACE.m }}>
            <Text variant="headline" color="accentBright">{S.lineTools.done}</Text>
          </Pressable>
        </View>
      </InputAccessoryView>
      <ToastHost />
    </View>
  );
}

/** Icons a folder can wear (SF Symbols). */
