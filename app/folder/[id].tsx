/**
 * A folder: it zooms open from its card. One scroll — title, color, Spaces, how
 * much it matters, when it's scheduled, then its lines. Closing a folder that has
 * nothing in it removes it (Budge's rule).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { InputAccessoryView, Keyboard, TextInput, View } from 'react-native';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { useStore, useStoreState } from '../../src/data/StoreProvider';
import { shallowEqual } from '../../src/data/memo';
import { isBlankFolder, shortcut, slashQuery } from '../../src/logic/folder/blocksInput';
import { describeSchedule } from '../../src/logic/board/describe';
import { localDateKey } from '../../src/logic/services/time';
import { BlockRow } from '../../src/folder/BlockRow';
import { SlashMenu } from '../../src/folder/SlashMenu';
import { Chip, ColorDots, Empty, GravityPicker, Pressable, Screen, Text, ToastHost, undoToast, useTextStyle, useTheme } from '../../src/ui';
import { haptic } from '../../src/design/haptics';
import { FONTS, TYPE } from '../../src/design/type';
import { SPACE } from '../../src/design/space';
import type { BlockKind } from '../../src/data/store';
import { S } from '../../src/strings';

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
  const schedule = useStoreState((s) => Object.values(s.schedules).find((x) => x.folderId === id) ?? null);
  const mySpaces = useStoreState((s) => s.folderSpaces[id]);
  const spaces = useStoreState((s) => s.spaces);
  const spaceList = useMemo(() => Object.values(spaces).sort((a, b) => a.position - b.position), [spaces]);
  const refs = useRef<Record<string, TextInput | null>>({});
  const [focusId, setFocusId] = useState<string | null>(null);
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
    if (want && refs.current[want]) {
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
    if (b) pendingFocus.current = b.id;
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
            {schedule ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.m }}>
                <Text variant="callout" color="accentBright">{describeSchedule(schedule, localDateKey())}</Text>
                <Pressable
                  accessibilityLabel={S.removeSchedule}
                  onPress={() => {
                    if (store.setSchedule(id, null)) undoToast(store, S.removedSchedule);
                  }}
                >
                  <Text variant="subhead" color="inkSoft">{S.removeSchedule}</Text>
                </Pressable>
              </View>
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
          {blocks.map((b) => {
            const q = focusId === b.id ? slashQuery(b.body) : null;
            return (
              <View key={b.id}>
                <BlockRow
                  ref={(r) => {
                    refs.current[b.id] = r;
                  }}
                  block={b}
                  onFocus={() => setFocusId(b.id)}
                  onChange={(body) => {
                    const sc = shortcut(body);
                    if (sc && b.kind === 'text') store.updateBlock(b.id, sc);
                    else store.updateBlock(b.id, { body });
                  }}
                  onToggle={() => store.updateBlock(b.id, { checked: !b.checked })}
                  onReturn={() => addAfter(b.id, b.kind === 'check' ? 'check' : 'text')}
                  onBackspaceEmpty={() => {
                    // Looked up now, not when this row last rendered (rows are memoized).
                    const now = Object.values(store.getState().blocks)
                      .filter((x) => x.folderId === id)
                      .sort((x, y) => x.position - y.position);
                    const prev = now[now.findIndex((x) => x.id === b.id) - 1];
                    store.deleteBlock(b.id);
                    if (prev) pendingFocus.current = prev.id;
                  }}
                />
                {q !== null ? (
                  <SlashMenu
                    query={q}
                    onPick={(kind) => {
                      store.updateBlock(b.id, { kind, body: '' });
                      pendingFocus.current = b.id;
                    }}
                  />
                ) : null}
              </View>
            );
          })}
          <Pressable accessibilityLabel={S.addLine} onPress={() => addAfter(blocks[blocks.length - 1]?.id)} style={{ alignSelf: 'flex-start' }}>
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

        <Label>{S.color}</Label>
        <ColorDots value={folder.color} onChange={(c) => store.updateFolder(id, { color: c })} />

        <Label>{S.gravityTitle}</Label>
        <GravityPicker value={folder.gravity} onChange={(g) => store.updateFolder(id, { gravity: g })} />
      </Screen>
      <ToastHost />
    </View>
  );
}
