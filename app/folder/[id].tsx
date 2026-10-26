/**
 * A folder, as a card over the screen it came from (src/folder/Card.tsx): the title (editable in place) with the
 * habit/task button at its top right, then the tab rail down the left and the page beside it — Notes open to start;
 * no tab open shows the overview. Closing a folder that has nothing in it removes it (Budge's rule).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { TextInput, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useIsPreview, useLocalSearchParams, useRouter } from 'expo-router';
import { useStore, useStoreState } from '../../src/data/StoreProvider';
import { shallowEqual } from '../../src/data/memo';
import { isBlankFolder } from '../../src/logic/folder/blocksInput';
import { overviewValues } from '../../src/logic/folder/overview';
import { colorForGravity } from '../../src/logic/folder/urgency';
import { parseTemplates, templateFrom, withTemplate } from '../../src/logic/folder/templates';
import { localDateKey } from '../../src/logic/services/time';
import { newId } from '../../src/data/ids';
import { CROSSFADE_MS } from '../../src/design/motion';
import { haptic } from '../../src/design/haptics';
import { orbDone } from '../../src/logic/orb/mood';
import { SPACE } from '../../src/design/space';
import { Pressable, Text, ToastHost, toast, undoToast, useTextStyle, useTheme } from '../../src/ui';
import { Card, CardPage, type CardHandle } from '../../src/folder/Card';
import { KindFan } from '../../src/folder/KindFan';
import { TabRail, type FolderTab } from '../../src/folder/TabRail';
import { Overview } from '../../src/folder/Overview';
import { UrgencyPart } from '../../src/folder/UrgencyPart';
import { SpacesPart } from '../../src/folder/SpacesPart';
import { SchedulePart } from '../../src/folder/SchedulePart';
import { NotesPart } from '../../src/folder/NotesPart';
import { S } from '../../src/strings';

export default function FolderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const store = useStore();
  const router = useRouter();
  const preview = useIsPreview();
  const { p } = useTheme();
  const titleStyle = useTextStyle('largeTitle');
  const card = useRef<CardHandle>(null);
  const folder = useStoreState((s) => s.folders[id]);
  const blocks = useStoreState((s) => Object.values(s.blocks).filter((b) => b.folderId === id), shallowEqual);
  const schedules = useStoreState((s) => Object.values(s.schedules).filter((x) => x.folderId === id), shallowEqual);
  const mySpaces = useStoreState((s) => s.folderSpaces[id]);
  const spaces = useStoreState((s) => s.spaces);
  const [tab, setTab] = useState<FolderTab | null>('notes');
  // Delete and Done wait for the card to leave, then act and show their Undo on the screen underneath.
  const leaving = useRef<'delete' | 'done' | null>(null);
  const toastOnLeave = useRef<string | null>(null);

  const values = useMemo(
    () =>
      overviewValues({
        gravity: folder?.gravity ?? null,
        spaceNames: Object.values(spaces).filter((sp) => (mySpaces ?? []).includes(sp.id)).sort((a, b) => a.position - b.position).map((sp) => sp.name),
        schedules,
        today: localDateKey(),
        noteCount: blocks.filter((b) => b.body.trim()).length,
      }),
    [folder?.gravity, spaces, mySpaces, schedules, blocks],
  );

  // Remember the open folder (reopened on launch); on close, a blank folder goes.
  useEffect(() => {
    if (preview) return;
    store.setKv('folder.open', id);
    return () => {
      store.setKv('folder.open', '');
      const s = store.getState();
      const f = s.folders[id];
      if (f) {
        const bl = Object.values(s.blocks).filter((b) => b.folderId === id);
        const has = Object.values(s.schedules).some((x) => x.folderId === id);
        if (isBlankFolder(f, bl, has, s.folderSpaces[id] ?? [], s.drafts[`note:${id}`])) store.discardFolder(id);
      }
      // After this card's own toast host has gone, so it shows on the screen underneath.
      const said = toastOnLeave.current;
      if (said) setTimeout(() => undoToast(store, said), 0);
    };
  }, [id, store, preview]);

  const onClosed = () => {
    if (leaving.current === 'delete' && store.deleteFolder(id)) toastOnLeave.current = S.deletedFolder;
    if (leaving.current === 'done' && store.setDone(id, true)) {
      haptic('success');
      orbDone.emit();
      toastOnLeave.current = S.markedDone;
    }
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const urgencyColor = colorForGravity(folder?.gravity ?? null);

  const top = folder ? (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: SPACE.m, paddingTop: 10, paddingBottom: SPACE.m, paddingLeft: 18, paddingRight: SPACE.l }}>
      <TextInput
        value={folder.title}
        onChangeText={(t) => store.updateFolder(id, { title: t })}
        placeholder={S.untitled}
        placeholderTextColor={p.inkFaint}
        autoFocus={!preview && !folder.title && blocks.length === 0}
        multiline
        scrollEnabled={false}
        submitBehavior="blurAndSubmit"
        returnKeyType="done"
        accessibilityLabel={S.folderTitle}
        style={{ ...titleStyle, flex: 1, color: p.ink, padding: 0, letterSpacing: -0.5 }}
      />
      <KindFan
        kind={folder.kind}
        done={folder.completedAt !== null}
        onChoose={(k) => store.setKind(id, k)}
        onDone={(done) => {
          if (done) {
            // Done: the card goes, then the folder is finished, with Undo on Home.
            leaving.current = 'done';
            card.current?.close();
          } else if (store.setDone(id, false)) undoToast(store, S.broughtBack);
        }}
      />
    </View>
  ) : null;

  const part = (() => {
    switch (tab) {
      case 'urgency':
        return <UrgencyPart folderId={id} />;
      case 'spaces':
        return <SpacesPart folderId={id} />;
      case 'schedule':
        return <SchedulePart folderId={id} />;
      case 'notes':
        return <NotesPart folderId={id} />;
      default:
        return (
          <Overview
            values={values}
            urgencyColor={urgencyColor}
            onOpen={setTab}
            onDelete={() => {
              leaving.current = 'delete';
              card.current?.close();
            }}
            extra={
              folder && blocks.some((b) => b.body.trim()) ? (
                <Pressable
                  accessibilityLabel={S.templates.save}
                  accessibilityHint={S.templates.saveHint}
                  haptic="light"
                  onPress={() => {
                    const sorted = [...blocks].sort((a, b) => a.position - b.position);
                    const t = templateFrom(folder, sorted, newId());
                    store.setKv('templates.v1', JSON.stringify(withTemplate(parseTemplates(store.getState().kv['templates.v1']), t)));
                    toast(S.templates.saved(t.title || S.untitled));
                  }}
                  style={{ alignSelf: 'flex-start', marginTop: SPACE.s }}
                >
                  <Text variant="callout" color="accentBright">{S.templates.save}</Text>
                </Pressable>
              ) : null
            }
          />
        );
    }
  })();

  return (
    <View style={{ flex: 1 }}>
      <Card ref={card} preview={preview} onClosed={onClosed} top={top}>
        {folder ? (
          <View style={{ flex: 1, flexDirection: 'row' }}>
            <TabRail open={tab} onSelect={(t) => setTab((was) => (was === t ? null : t))} urgencyColor={urgencyColor} values={values} />
            <CardPage key={tab ?? 'overview'} style={{ flex: 1 }} contentContainerStyle={{ paddingTop: SPACE.s, paddingHorizontal: SPACE.l }}>
              <Animated.View entering={preview ? undefined : FadeIn.duration(CROSSFADE_MS)}>{part}</Animated.View>
            </CardPage>
          </View>
        ) : (
          <View style={{ padding: SPACE.xl, gap: SPACE.s }}>
            <Text variant="headline">{S.card.gone}</Text>
            <Text variant="subhead" color="inkSoft">{S.card.goneBody}</Text>
          </View>
        )}
      </Card>
      {preview ? null : <ToastHost />}
    </View>
  );
}
