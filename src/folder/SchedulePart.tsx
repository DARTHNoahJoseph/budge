/**
 * Schedule: "+ Schedule" (one time, every day or certain days, and when — AddTime), then the folder's times — each
 * time ahead, who it's for (shared Spaces), Remove — and the travel time ("Getting there"). The calendar sits under them.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActionSheetIOS, InputAccessoryView, Keyboard, TextInput, View } from 'react-native';
import { useFollow, useStore, useStoreState } from '../data/StoreProvider';
import { shallowEqual } from '../data/memo';
import { describeSchedule, upcomingSchedules } from '../logic/board/describe';
import { subtaskTitle } from '../logic/today/adapter';
import { localDateKey } from '../logic/services/time';
import { homeSpace } from '../logic/sync/outgoing';
import { personalOf, readHomes, readMembers, readState, sharedMap } from '../sync/engine';
import { FONTS, TYPE } from '../design/type';
import { RADIUS, SPACE } from '../design/space';
import { Pressable, Text, undoToast, useTheme } from '../ui';
import { PartHeading } from './PartHeading';
import { AddTime } from './AddTime';
import { SymbolView } from 'expo-symbols';
import { CalendarStrip } from './CalendarStrip';
import { colorForGravity } from '../logic/folder/urgency';
import { S } from '../strings';

/** Minutes to get there: a number pad with a Done bar; saves on Done, on leaving the field, and if the card closes mid-edit. */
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
        style={{ minWidth: 56, minHeight: 36, fontFamily: FONTS.ui, fontSize: TYPE.callout.size, color: p.ink, backgroundColor: p.ground, borderRadius: 8, paddingHorizontal: SPACE.s, textAlign: 'right' }}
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

export function SchedulePart({ folderId }: { folderId: string }) {
  const store = useStore();
  const at = useFollow();
  const { p } = useTheme();
  const id = folderId;
  const allSchedules = useStoreState((s) => Object.values(s.schedules).filter((x) => x.folderId === id), shallowEqual);
  // Its times still ahead (a folder can hold several — a work rota); the first carries the travel time for all.
  const times = useMemo(() => upcomingSchedules(allSchedules, localDateKey()), [allSchedules]);
  // The travel field follows the first timed time still ahead (else any timed one).
  // The folder's own times first: a subtask's time isn't the folder's.
  const schedule =
    times.find((x) => x.startMinute !== null && x.blockId === null) ?? allSchedules.find((x) => x.startMinute !== null && x.blockId === null) ??
    times.find((x) => x.startMinute !== null) ?? allSchedules.find((x) => x.startMinute !== null) ?? allSchedules[0] ?? null;
  // A subtask's time reads with the subtask's text.
  const noteText = useStoreState((s) => Object.fromEntries(allSchedules.filter((x) => x.blockId).map((x) => [x.id, subtaskTitle(s.blocks[x.blockId!]?.body)])), shallowEqual);
  const gravity = useStoreState((s) => s.folders[id]?.gravity ?? null);
  const [allTimes, setAllTimes] = useState(false);
  const [adding, setAdding] = useState(false);
  const mySpaces = useStoreState((s) => s.folderSpaces[id]);
  // Shared Spaces: the Space this folder is shared in (its home), who's in it, and who's me — for "For …".
  const syncKv = useStoreState((s) => s.kv['sync.v1']);
  const membersKv = useStoreState((s) => s.kv['sync.members']);
  const homesKv = useStoreState((s) => s.kv['sync.homes']);
  const me = useStoreState((s) => s.kv['sync.me'] ?? null);
  const people = useMemo(() => {
    // Only Spaces shared with others: your own copies on the server (whole-Budge sync) have no one else to assign to.
    const st = readState({ 'sync.v1': syncKv ?? '' });
    const home = homeSpace(mySpaces ?? [], sharedMap(st, false), readHomes({ 'sync.homes': homesKv ?? '{}' }).get(id), personalOf(st));
    if (home === null) return null;
    const list = readMembers({ 'sync.members': membersKv ?? '[]' }).filter((m) => m.spaceId === home);
    return list.map((m, i) => ({ id: m.userId, name: m.userId === me ? S.me : m.name || S.someone(i + 1) }));
  }, [mySpaces, syncKv, membersKv, homesKv, me, id]);
  const whoFor = (to: string | null | undefined) => (to ? (people?.find((x) => x.id === to)?.name ?? S.someone(0)) : S.everyone);
  function pickWho(scheduleId: string) {
    if (!people) return;
    const opts = [S.everyone, ...people.map((x) => x.name), S.cancel];
    ActionSheetIOS.showActionSheetWithOptions({ options: opts, cancelButtonIndex: opts.length - 1, title: S.forWhomTitle, message: S.forWhomHelp }, (k) => {
      const time = at.now(scheduleId);
      if (time && k === 0) store.assignSchedule(time, null);
      else if (time && k > 0 && k <= people.length) store.assignSchedule(time, people[k - 1].id);
    });
  }

  return (
    <View style={{ gap: SPACE.s }}>
      <PartHeading>{S.card.tabs.schedule}</PartHeading>
      {adding ? (
        <AddTime folderId={id} onClose={() => setAdding(false)} />
      ) : (
        <Pressable
          accessibilityLabel={S.addTime.open}
          accessibilityHint={S.addTime.openHint}
          haptic="light"
          onPress={() => setAdding(true)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s, alignSelf: 'flex-start', backgroundColor: p.accent, borderRadius: RADIUS.m, paddingHorizontal: SPACE.l }}
        >
          <SymbolView name="plus" size={17} tintColor={p.onAccent} />
          <Text variant="headline" color="onAccent">{S.addTime.open}</Text>
        </Pressable>
      )}
      {times.length === 0 && !adding ? <Text variant="footnote" color="inkFaint">{S.card.noTime}</Text> : null}
      {(allTimes ? times : times.slice(0, 3)).map((sc) => (
        <View key={sc.id} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: SPACE.m }}>
          <Text variant="callout" color="accentBright" style={{ fontFamily: FONTS.uiMedium, flexShrink: 1 }}>{noteText[sc.id] ? `${noteText[sc.id]} · ` : ''}{describeSchedule(sc, localDateKey())}</Text>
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
              key={`travel:${at.was(schedule.id)}`}
              value={schedule.travelMinutes}
              onSave={(n) => {
                const f = at.now(id);
                if (f) store.setTravel(f, n);
              }}
            />
            <Text variant="callout" color="inkSoft">{S.travelUnit}</Text>
          </View>
          <Text variant="footnote" color="inkFaint">{S.travelHelp}</Text>
        </View>
      ) : null}
      <CalendarStrip schedules={allSchedules} color={colorForGravity(gravity)} />
    </View>
  );
}
