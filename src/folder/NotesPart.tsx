/**
 * Notes, as messages: the "Add note" box on top with a ✓ and a ☐ Subtask toggle; while typing, the same ✓ and Subtask
 * sit in a bar just above the keyboard. ✓ (either one, or the keyboard's) adds the note dated now and keeps the box
 * ready; tapping away or closing the folder adds whatever is typed too, with Undo — nothing typed is lost or left
 * behind as a hidden draft (rules: src/logic/folder/addNote.ts). The new note shows at once under the box: the page
 * scrolls to it and it glows briefly. Then the pinned notes under a small "Pinned" label, in
 * the order set; then every other note newest first (undated last). No day headers, no handles.
 *
 * Each note is a block with when it was written under it (NoteRow). Tap a note or hold it still → its options fan out
 * where it was touched (NoteFan, on the card's layer, so a touch anywhere else just closes it): Pin / Unpin,
 * Subtask / Note, Schedule / Reschedule (subtasks), Edit, Delete. Hold a pinned note and move → drag it among the
 * pinned. Edit happens in place; Schedule opens a picker under the subtask. Every change here is one Undo.
 * Blank lines from before don't show.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, InputAccessoryView, Keyboard, TextInput, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useFollow, useStore, useStoreState } from '../data/StoreProvider';
import { shallowEqual } from '../data/memo';
import { noteFanSpots, noteMeta, notesView } from '../logic/folder/notesView';
import { dropTarget, stepTarget } from '../logic/folder/reorder';
import { noteToAdd } from '../logic/folder/addNote';
import type { Block } from '../data/store';
import { haptic } from '../design/haptics';
import { FONTS } from '../design/type';
import { RADIUS, SPACE } from '../design/space';
import { Pressable, Text, undoToast, useTextStyle, useTheme } from '../ui';
import { useCard } from './Card';
import { NoteFan, type FanOption } from './NoteFan';
import { NoteRow, type NoteWhen } from './NoteRow';
import { PartHeading } from './PartHeading';
import { S } from '../strings';

const BAR = 'note-add-bar';

/** ✓ — adds the note. */
function AddButton({ onPress, disabled = false, big = false }: { onPress: () => void; disabled?: boolean; big?: boolean }) {
  const { p } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={S.card.note.add}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={8}
      style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.35 : 1 }}
    >
      <SymbolView name="checkmark.circle.fill" size={big ? 30 : 26} tintColor={p.accentBright} />
    </Pressable>
  );
}

type Fan = { id: string; seq: number; options: FanOption[]; origin: { x: number; y: number }; spots: { x: number; y: number }[] };

function fanOptions(b: Block, scheduled: boolean): FanOption[] {
  const check = b.kind === 'check';
  return [
    b.pinned ? { key: 'unpin', label: S.card.note.unpin, symbol: 'pin.slash' } : { key: 'pin', label: S.card.note.pin, symbol: 'pin' },
    check ? { key: 'note', label: S.card.note.makeNote, symbol: 'text.alignleft' } : { key: 'subtask', label: S.card.note.makeSubtask, symbol: 'checkmark.square' },
    ...(check ? [{ key: 'schedule', label: scheduled ? S.card.note.reschedule : S.card.note.schedule, symbol: 'calendar.badge.clock' }] : []),
    { key: 'edit', label: S.card.note.edit, symbol: 'pencil' },
    { key: 'delete', label: S.card.note.delete, symbol: 'trash', danger: true },
  ];
}

export function NotesPart({ folderId }: { folderId: string }) {
  const store = useStore();
  // Ids kept past a render are read through this: a pull can give the version that's open here new ones.
  const at = useFollow();
  const { p } = useTheme();
  const body = useTextStyle('body');
  const { showLayer, layerFrame, scrollPageTo } = useCard();
  const blocks = useStoreState((s) => Object.values(s.blocks).filter((b) => b.folderId === folderId && b.body.trim() !== ''), shallowEqual);
  /** Each scheduled subtask's time, by block id. */
  const times = useStoreState(
    (s) => {
      const out: Record<string, NoteWhen> = {};
      for (const x of Object.values(s.schedules)) if (x.folderId === folderId && x.blockId && x.date) out[x.blockId] = { date: x.date, startMinute: x.startMinute };
      return out;
    },
    (a, b) => JSON.stringify(a) === JSON.stringify(b),
  );
  const view = useMemo(() => notesView(blocks), [blocks]);
  const draftKey = `note:${folderId}`;
  const draft = useStoreState((s) => s.drafts[draftKey] ?? '');
  const [subtask, setSubtask] = useState(false);
  /** The open fan, the note being edited, the subtask being scheduled: one of each at a time. */
  const [fan, setFan] = useState<Fan | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [scheduling, setScheduling] = useState<string | null>(null);
  /** Where each pinned note sits in the group (for working out where a dragged one lands). */
  const layouts = useRef(new Map<string, { y: number; h: number }>());
  const seq = useRef(0);

  const pinnedIds = view.pinned.map((b) => b.id);

  /** The note just added (it glows briefly) and the last text added (so a double tap is one note). */
  const [fresh, setFresh] = useState<string | null>(null);
  const lastAdded = useRef<{ text: string; at: number } | null>(null);
  const subtaskRef = useRef(subtask);
  subtaskRef.current = subtask;
  /**
   * Adds what's in the box. `how`: 'tap' (✓ or the keyboard's ✓) stays quiet; 'away' (tapping elsewhere, the fan, a
   * tab switch, closing the folder) says so with Undo, since the person didn't press ✓. Reads the store, not render
   * state, so it's right even while the part is going away.
   */
  const add = (how: 'tap' | 'away') => {
    const now = Date.now();
    const f = at.now(folderId);
    const t = f && noteToAdd(store.getState().drafts[`note:${f}`] ?? '', lastAdded.current, now);
    if (!t) return;
    const b = store.addNote(f, t, { subtask: subtaskRef.current });
    if (!b) return;
    lastAdded.current = { text: t, at: now };
    store.clearDraft(`note:${f}`);
    haptic('light');
    if (how === 'away') undoToast(store, S.card.note.added);
    setFresh(b.id);
    // The new note is right under the box: bring the box and it into view.
    scrollPageTo(0);
  };
  const addRef = useRef(add);
  addRef.current = add;
  // Closing the folder or switching tabs adds what was typed (the part goes away without a blur first).
  useEffect(() => () => addRef.current('away'), []);
  useEffect(() => {
    if (!fresh) return;
    const t = setTimeout(() => setFresh(null), 1600);
    return () => clearTimeout(t);
  }, [fresh]);
  const hasText = draft.trim() !== '';

  const openFan = (b: Block, x: number, y: number) => {
    Keyboard.dismiss();
    const frame = layerFrame();
    const options = fanOptions(b, !!times[b.id]);
    const { origin, spots } = noteFanSpots({ x: x - frame.origin.x, y: y - frame.origin.y }, frame.card, options.length);
    haptic('light');
    setFan({ id: b.id, seq: ++seq.current, options, origin, spots });
  };

  /** The state for one note, put away if it's this one's. */
  const away = (id: string) => (was: string | null) => (was !== null && at.now(was) === id ? null : was);
  const run = (held: string, key: string) => {
    const id = at.now(held);
    if (!id || !store.getState().blocks[id]) return;
    switch (key) {
      case 'pin':
      case 'unpin':
        store.setNotePinned(id, key === 'pin');
        break;
      case 'subtask':
      case 'note':
        store.setNoteKind(id, key === 'subtask' ? 'check' : 'text');
        if (key === 'note') setScheduling(away(id));
        break;
      case 'schedule':
        setEditing(null);
        setScheduling(id);
        break;
      case 'edit':
        setScheduling(null);
        setEditing(id);
        break;
      case 'delete':
        setEditing(away(id));
        setScheduling(away(id));
        if (store.deleteBlock(id)) undoToast(store, S.card.note.deleted);
        break;
    }
  };

  // The fan lives on the card's layer; it goes when it's closed and when this tab goes (a tab switch, the card closing).
  useEffect(() => {
    if (!fan) {
      showLayer(null);
      return;
    }
    showLayer(
      <NoteFan
        key={fan.seq}
        options={fan.options}
        origin={fan.origin}
        spots={fan.spots}
        onChoose={(k) => run(fan.id, k)}
        onClose={() => setFan((was) => (was?.seq === fan.seq ? null : was))}
      />,
    );
    // run reads the store when chosen; the fan is drawn once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fan, showLayer]);
  useEffect(() => () => showLayer(null), [showLayer]);

  const drop = (id: string, dy: number): boolean => {
    const from = pinnedIds.indexOf(id);
    if (from < 0) return false;
    const tops = pinnedIds.map((x) => layouts.current.get(at.was(x))?.y ?? 0);
    const heights = pinnedIds.map((x) => layouts.current.get(at.was(x))?.h ?? 0);
    const { index, before } = dropTarget(pinnedIds, tops, heights, from, dy);
    if (index === from) return false;
    return store.moveNote(id, before);
  };

  const step = (id: string, dir: 'up' | 'down') => {
    const before = stepTarget(pinnedIds, id, dir);
    if (before !== undefined && store.moveNote(id, before)) {
      AccessibilityInfo.announceForAccessibility(dir === 'up' ? S.card.note.movedUp : S.card.note.movedDown);
    }
  };

  const note = (b: Block, pinned: boolean) => {
    const i = pinned ? pinnedIds.indexOf(b.id) : -1;
    const is = (held: string | null) => held !== null && at.now(held) === b.id;
    return (
      <NoteRow
        key={at.was(b.id)}
        block={b}
        meta={noteMeta(b)}
        scheduled={b.kind === 'check' ? (times[b.id] ?? null) : null}
        editing={is(editing)}
        scheduling={is(scheduling)}
        fresh={is(fresh)}
        draggable={pinned}
        canUp={i > 0}
        canDown={pinned && i < pinnedIds.length - 1}
        onOpen={(x, y) => openFan(b, x, y)}
        onTick={() => {
          haptic('light');
          store.updateBlock(b.id, { checked: !b.checked });
        }}
        onEdit={(text) => {
          // Typing coalesces into one Undo; an emptied note keeps its last words.
          const t = text.trim();
          const id = at.now(b.id);
          if (t && id && t !== b.body) store.updateBlock(id, { body: t });
        }}
        onEditEnd={() => setEditing(away(b.id))}
        onDrop={(dy) => drop(b.id, dy)}
        onStep={(dir) => step(b.id, dir)}
        onLayout={pinned ? (y, h) => layouts.current.set(at.was(b.id), { y, h }) : () => {}}
        onSchedule={(when) => store.setNoteSchedule(b.id, when)}
        onScheduleEnd={() => setScheduling(away(b.id))}
      />
    );
  };

  const empty = view.pinned.length === 0 && view.rest.length === 0;

  return (
    <View style={{ gap: SPACE.s }}>
      <PartHeading>{S.card.tabs.notes}</PartHeading>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s, backgroundColor: p.ground, borderRadius: RADIUS.m, paddingLeft: SPACE.m, paddingRight: 6 }}>
        <SymbolView name="plus" size={16} tintColor={p.accentBright} />
        <TextInput
          value={draft}
          onChangeText={(t) => {
            const f = at.now(folderId);
            if (f) store.setDraft(`note:${f}`, t);
          }}
          onSubmitEditing={() => add('tap')}
          onBlur={() => add('away')}
          inputAccessoryViewID={BAR}
          submitBehavior="submit"
          returnKeyType="done"
          placeholder={S.card.addNote}
          placeholderTextColor={p.inkFaint}
          accessibilityLabel={S.card.addNote}
          style={{ flex: 1, minHeight: 44, paddingVertical: SPACE.s, color: p.ink, ...body }}
        />
        {hasText ? <AddButton onPress={() => add('tap')} /> : null}
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel={S.card.note.subtask}
          accessibilityHint={S.card.note.subtaskHint}
          accessibilityState={{ checked: subtask }}
          haptic="select"
          onPress={() => setSubtask((v) => !v)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 10, borderRadius: RADIUS.s, backgroundColor: p.surface }}
        >
          <SymbolView name={subtask ? 'checkmark.square.fill' : 'square'} size={15} tintColor={subtask ? p.accentBright : p.inkSoft} />
          <Text variant="footnote" color={subtask ? 'accentBright' : 'inkSoft'} style={subtask ? { fontFamily: FONTS.uiMedium } : undefined}>
            {S.card.note.subtask}
          </Text>
        </Pressable>
      </View>

      {view.pinned.length ? (
        <View style={{ gap: SPACE.s }}>
          <View accessible accessibilityRole="header" accessibilityLabel={S.card.note.pinned} style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.xs, marginTop: SPACE.xs }}>
            <SymbolView name="pin.fill" size={13} tintColor={p.accentBright} />
            <Text variant="caption" color="accentBright" style={{ fontFamily: FONTS.uiMedium, letterSpacing: 0.7 }}>
              {S.card.note.pinned.toUpperCase()}
            </Text>
          </View>
          {view.pinned.map((b) => note(b, true))}
        </View>
      ) : null}

      {view.rest.length ? <View style={{ gap: SPACE.s, marginTop: view.pinned.length ? SPACE.xs : 0 }}>{view.rest.map((b) => note(b, false))}</View> : null}

      <Text variant="caption" color="inkFaint" style={{ marginTop: SPACE.xs }}>
        {empty ? S.card.note.empty : S.card.note.hint}
      </Text>

      {/* While typing: ✓ and Subtask just above the keyboard, in thumb reach. */}
      <InputAccessoryView nativeID={BAR}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SPACE.m, paddingVertical: 6, backgroundColor: p.surface, borderTopWidth: 0.5, borderTopColor: p.line }}>
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel={S.card.note.subtask}
            accessibilityState={{ checked: subtask }}
            haptic="select"
            onPress={() => setSubtask((v) => !v)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 6 }}
          >
            <SymbolView name={subtask ? 'checkmark.square.fill' : 'square'} size={18} tintColor={subtask ? p.accentBright : p.inkSoft} />
            <Text variant="subhead" color={subtask ? 'accentBright' : 'inkSoft'}>{S.card.note.subtask}</Text>
          </Pressable>
          <AddButton disabled={!hasText} onPress={() => add('tap')} big />
        </View>
      </InputAccessoryView>
    </View>
  );
}
