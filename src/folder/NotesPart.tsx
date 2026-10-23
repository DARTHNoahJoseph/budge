/**
 * Notes, as messages: the "Add note" box on top with a ☐ Subtask toggle (Return adds a note dated now and keeps the
 * box ready; its text is a draft, so it survives a relaunch). Then the pinned notes under a small "Pinned" label, in
 * the order set; then every other note newest first (undated last). No day headers, no handles.
 *
 * Each note is a block with when it was written under it (NoteRow). Tap a note or hold it still → its options fan out
 * where it was touched (NoteFan, on the card's layer, so a touch anywhere else just closes it): Pin / Unpin,
 * Subtask / Note, Schedule / Reschedule (subtasks), Edit, Delete. Hold a pinned note and move → drag it among the
 * pinned. Edit happens in place; Schedule opens a picker under the subtask. Every change here is one Undo.
 * Blank lines from before don't show.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Keyboard, TextInput, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useStore, useStoreState } from '../data/StoreProvider';
import { shallowEqual } from '../data/memo';
import { noteFanSpots, noteMeta, notesView } from '../logic/folder/notesView';
import { dropTarget, stepTarget } from '../logic/folder/reorder';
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
  const { p } = useTheme();
  const body = useTextStyle('body');
  const { showLayer, layerFrame } = useCard();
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

  const add = () => {
    const t = draft.trim();
    if (!t) return;
    if (store.addNote(folderId, t, { subtask })) store.clearDraft(draftKey);
  };

  const openFan = (b: Block, x: number, y: number) => {
    Keyboard.dismiss();
    const frame = layerFrame();
    const options = fanOptions(b, !!times[b.id]);
    const { origin, spots } = noteFanSpots({ x: x - frame.origin.x, y: y - frame.origin.y }, frame.card, options.length);
    haptic('light');
    setFan({ id: b.id, seq: ++seq.current, options, origin, spots });
  };

  const run = (id: string, key: string) => {
    const b = store.getState().blocks[id];
    if (!b) return;
    switch (key) {
      case 'pin':
      case 'unpin':
        store.setNotePinned(id, key === 'pin');
        break;
      case 'subtask':
      case 'note':
        store.setNoteKind(id, key === 'subtask' ? 'check' : 'text');
        if (key === 'note') setScheduling((was) => (was === id ? null : was));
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
        setEditing((was) => (was === id ? null : was));
        setScheduling((was) => (was === id ? null : was));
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
    const tops = pinnedIds.map((x) => layouts.current.get(x)?.y ?? 0);
    const heights = pinnedIds.map((x) => layouts.current.get(x)?.h ?? 0);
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
    return (
      <NoteRow
        key={b.id}
        block={b}
        meta={noteMeta(b)}
        scheduled={b.kind === 'check' ? (times[b.id] ?? null) : null}
        editing={editing === b.id}
        scheduling={scheduling === b.id}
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
          if (t && t !== b.body) store.updateBlock(b.id, { body: t });
        }}
        onEditEnd={() => setEditing((was) => (was === b.id ? null : was))}
        onDrop={(dy) => drop(b.id, dy)}
        onStep={(dir) => step(b.id, dir)}
        onLayout={pinned ? (y, h) => layouts.current.set(b.id, { y, h }) : () => {}}
        onSchedule={(when) => store.setNoteSchedule(b.id, when)}
        onScheduleEnd={() => setScheduling((was) => (was === b.id ? null : was))}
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
          onChangeText={(t) => store.setDraft(draftKey, t)}
          onSubmitEditing={add}
          submitBehavior="submit"
          returnKeyType="done"
          placeholder={S.card.addNote}
          placeholderTextColor={p.inkFaint}
          accessibilityLabel={S.card.addNote}
          style={{ flex: 1, minHeight: 44, paddingVertical: SPACE.s, color: p.ink, ...body }}
        />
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
    </View>
  );
}
