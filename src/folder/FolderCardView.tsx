/**
 * A folder, as a card over the screen it came from (src/folder/Card.tsx): the title (editable in place) with the
 * habit/task button at its top right, then the tab rail down the left and the page beside it — Notes open to start;
 * no tab open shows the overview. Closing a folder that has nothing in it removes it (Budge's rule).
 *
 * `fresh`: a new idea from Capture (hold the orb — founder, 2026-11-01: the logger is the folder itself, same
 * identity). The title asks what's on your mind; finishing it reads "tomorrow 5pm" and "@Gym" out of the words into
 * a schedule and Spaces (as Capture always did); templates are offered while it's empty; and closing it untouched
 * leaves no trace, even with the Space or time it arrived with (`presets`).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { TextInput, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useIsPreview, useRouter } from 'expo-router';
import { useFollow, useFollowed, useStore, useStoreState } from '../data/StoreProvider';
import { shallowEqual } from '../data/memo';
import { stillMeant, type Tapped } from '../logic/sync/follow';
import { saysNow } from '../logic/sync/keep';
import { ME_KEY } from '../sync/state';
import { isBlankFolder } from '../logic/folder/blocksInput';
import { overviewValues } from '../logic/folder/overview';
import { colorForGravity } from '../logic/folder/urgency';
import { parseTemplates, templateFrom, withTemplate } from '../logic/folder/templates';
import { localDateKey } from '../logic/services/time';
import { newId } from '../data/ids';
import { CROSSFADE_MS } from '../design/motion';
import { haptic } from '../design/haptics';
import { orbDone } from '../logic/orb/mood';
import { SPACE } from '../design/space';
import { Pressable, Text, ToastHost, toast, undoToast, useTextStyle, useTheme } from '../ui';
import { Card, CardPage, type CardHandle } from './Card';
import { KindFan } from './KindFan';
import { TabRail, type FolderTab } from './TabRail';
import { Overview } from './Overview';
import { UrgencyPart } from './UrgencyPart';
import { SpacesPart } from './SpacesPart';
import { SchedulePart } from './SchedulePart';
import { NotesPart } from './NotesPart';
import { S } from '../strings';
import { parseCapture } from '../logic/capture/parse';
import { withoutMentions } from '../logic/capture/mentions';
import { describeSchedule } from '../logic/board/describe';
import { parseTemplates as readTemplates, templatesToOffer, type Template } from '../logic/folder/templates';
import { Chip } from '../ui';

/** What a fresh idea arrived with (its Space, its time): not counted as something added. */
export type Presets = { spaceIds: string[]; scheduleIds: string[] };

type Props = { id: string; fresh?: Presets | null };
type Leaving = Tapped & { what: 'delete' | 'done'; opened: string };

/** (It stays on the version it was opened on, whatever ids a pull gives that.) */
export function FolderCardView({ id: opened, ...rest }: Props) {
  const { id, key } = useFollowed(opened);
  const store = useStore();
  const now = (): Tapped => ({ key, says: saysNow(store.syncView(), id, store.getState().kv[ME_KEY] ?? '') });
  // Delete and Done wait for the card to leave, then act and show their Undo on the screen underneath. Kept here, past the
  // card starting again on its way out: what was tapped still happens, if what's there now says the same. If it doesn't,
  // it's another version: that stays as it is, and the card stays open on it.
  const leaving = useRef<Leaving | null>(null);
  const tapped = leaving.current;
  if (tapped && (tapped.opened !== opened || !stillMeant(tapped, now()))) leaving.current = null;
  return <OpenCard key={key} id={id} leave={(what) => (leaving.current = { what, opened, ...now() })} leaving={leaving} {...rest} />;
}

function OpenCard({ id, fresh = null, leaving, leave }: Props & { leaving: { readonly current: Leaving | null }; leave: (what: Leaving['what']) => void }) {
  const store = useStore();
  const at = useFollow();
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
  const toastOnLeave = useRef<string | null>(null);
  /** Delete or Done was tapped on this card. */
  const tappedHere = useRef(false);
  const go = (what: Leaving['what']) => {
    tappedHere.current = true;
    leave(what);
    card.current?.close();
  };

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

  const freshRef = useRef(fresh);
  freshRef.current = fresh;
  // Remember the open folder (reopened on launch); on close, a blank folder goes.
  useEffect(() => {
    if (preview) return;
    store.setKv('folder.open', id);
    return () => {
      store.setKv('folder.open', '');
      const s = store.getState();
      // (Not one that's another copy now, or has another id: that's still open.)
      const f = at.now(id) === id ? s.folders[id] : undefined;
      if (f) {
        const bl = Object.values(s.blocks).filter((b) => b.folderId === id);
        // A fresh idea's Space and time came with it: only what was added since counts.
        const kept = freshRef.current;
        const has = Object.values(s.schedules).some((x) => x.folderId === id && !kept?.scheduleIds.includes(x.id));
        const spacesNow = (s.folderSpaces[id] ?? []).filter((sid) => !kept?.spaceIds.includes(sid));
        if (isBlankFolder(f, bl, has, spacesNow, s.drafts[`note:${id}`])) store.discardFolder(id);
      }
      // After this card's own toast host has gone, so it shows on the screen underneath.
      const said = toastOnLeave.current;
      if (said) setTimeout(() => undoToast(store, said), 0);
    };
  }, [id, store, preview, at]);

  // Started again on its way out: it goes on leaving (from below the screen, where a card starts, so at once).
  useEffect(() => {
    if (leaving.current) card.current?.close();
    // Only as it starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onClosed = () => {
    const f = at.now(id);
    const what = leaving.current?.what;
    // (The card that has started again in this one's place does it, and goes back; or stays, if it shows another version.)
    if (!f && (what || tappedHere.current)) return;
    if (f && what === 'delete' && store.deleteFolder(f)) toastOnLeave.current = S.deletedFolder;
    if (f && what === 'done' && store.setDone(f, true)) {
      haptic('success');
      orbDone.emit();
      toastOnLeave.current = S.markedDone;
    }
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const urgencyColor = colorForGravity(folder?.gravity ?? null);

  // A fresh idea: "tomorrow 5pm" and "@Gym" in the title become its time and Spaces when the title is finished.
  const understand = () => {
    const s = store.getState();
    const f = s.folders[id];
    if (!f || !f.title.trim()) return;
    const list = Object.values(s.spaces).sort((a, b) => a.position - b.position);
    const parsed = parseCapture(f.title, new Date(), list);
    const own = Object.values(s.schedules).filter((x) => x.folderId === id && x.blockId === null);
    // A time the idea already has (from the calendar, or picked) stays; the words then stay in the title too.
    const timing = parsed.schedule && !own.length ? parsed.schedule : null;
    const newSpaces = parsed.spaceIds.filter((sid) => !(s.folderSpaces[id] ?? []).includes(sid));
    if (!timing && !parsed.spaceIds.length) return;
    const title = timing ? parsed.title : withoutMentions(f.title, parsed.spaceIds.map((sid) => s.spaces[sid]?.name ?? ''));
    if (title && title !== f.title) store.updateFolder(id, { title });
    if (timing) store.setSchedule(id, timing);
    for (const sid of newSpaces) store.addToSpace([id], sid);
    haptic('light');
    const got = [timing ? describeSchedule(timing, localDateKey()) : null, ...newSpaces.map((sid) => s.spaces[sid]?.name)].filter(Boolean).join(' · ');
    if (got) toast(S.gotIt(got));
  };

  // A fresh idea, still empty: a template starts it instead (this blank one goes as the card changes).
  const templates = templatesToOffer(readTemplates(useStoreState((st) => st.kv['templates.v1'])));
  const empty = !!folder && !folder.title.trim() && !blocks.some((b) => b.body.trim());
  const fromTemplate = (t: Template) => {
    const made = store.createFolderWith({ title: t.title, symbol: t.symbol, spaceIds: fresh?.spaceIds ?? [], lines: t.lines }, S.templates.made);
    if (!made) return;
    haptic('success');
    router.replace({ pathname: '/folder/[id]', params: { id: made.id } });
  };

  const top = folder ? (
    <View>
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: SPACE.m, paddingTop: 10, paddingBottom: SPACE.m, paddingLeft: 18, paddingRight: SPACE.l }}>
      <TextInput
        value={folder.title}
        onChangeText={(t) => {
          const f = at.now(id);
          if (f) store.updateFolder(f, { title: t });
        }}
        placeholder={fresh ? S.capturePlaceholder : S.untitled}
        onEndEditing={fresh ? understand : undefined}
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
            go('done');
          } else if (store.setDone(id, false)) undoToast(store, S.broughtBack);
        }}
      />
    </View>
    {fresh && empty && templates.length ? (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s, paddingLeft: 18, paddingRight: SPACE.l, paddingBottom: SPACE.m }}>
        {templates.map((t) => (
          <Chip key={t.id} label={t.title || S.untitled} accessibilityLabel={S.templates.use(t.title || S.untitled)} onPress={() => fromTemplate(t)} />
        ))}
      </View>
    ) : null}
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
              go('delete');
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
      <Card ref={card} preview={preview} onClosed={onClosed} top={top} outline={urgencyColor}>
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
