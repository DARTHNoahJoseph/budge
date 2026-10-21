/**
 * Notes: the "Add note" box on top with a ☐ Subtask toggle (Return adds a note dated now and keeps the box ready; its
 * text is a draft, so it survives a relaunch). Then the Pinned group, then the rest newest first under day headers —
 * or, once a note has been dragged, "Your order" with a Newest first button. Undated notes come last, under no header.
 *
 * Tap a note → its time under it (tap again hides it; one at a time). Hold → its menu. Subtasks tick in place. The ≡
 * handle drags a note within its group (NoteRow). Every change here is one Undo. Blank lines from before don't show.
 */
import { Fragment, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, TextInput, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useStore, useStoreState } from '../data/StoreProvider';
import { shallowEqual } from '../data/memo';
import { notesView, noteTime } from '../logic/folder/notesView';
import { dropTarget, stepTarget } from '../logic/folder/reorder';
import { localDateKey } from '../logic/services/time';
import type { Block } from '../data/store';
import { haptic } from '../design/haptics';
import { FONTS } from '../design/type';
import { RADIUS, SPACE } from '../design/space';
import { Pressable, Text, undoToast, useTextStyle, useTheme } from '../ui';
import { NoteMenu } from './NoteMenu';
import { NoteRow } from './NoteRow';
import { PartHeading } from './PartHeading';
import { S } from '../strings';

const headerText = { fontFamily: FONTS.uiMedium, letterSpacing: 0.8 } as const;

function DayHeader({ label }: { label: string }) {
  return (
    <Text accessibilityRole="header" variant="caption" color="inkFaint" style={[headerText, { marginTop: SPACE.xs }]}>
      {label.toUpperCase()}
    </Text>
  );
}

export function NotesPart({ folderId }: { folderId: string }) {
  const store = useStore();
  const { p } = useTheme();
  const body = useTextStyle('body');
  const blocks = useStoreState((s) => Object.values(s.blocks).filter((b) => b.folderId === folderId && b.body.trim() !== ''), shallowEqual);
  const custom = useStoreState((s) => s.folders[folderId]?.notesCustom ?? false);
  const view = useMemo(() => notesView(blocks, custom, localDateKey()), [blocks, custom]);
  const draftKey = `note:${folderId}`;
  const draft = useStoreState((s) => s.drafts[draftKey] ?? '');
  const [subtask, setSubtask] = useState(false);
  /** The note whose time shows, the one whose menu is open, the one being edited: one of each at a time. */
  const [timeFor, setTimeFor] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  /** Where each note sits in its group (for working out where a dragged one lands). */
  const layouts = useRef(new Map<string, { y: number; h: number }>());

  const pinnedIds = view.pinned.map((b) => b.id);
  const restIds = view.rest.flatMap((r) => (r.kind === 'note' ? [r.block.id] : []));

  const add = () => {
    const t = draft.trim();
    if (!t) return;
    if (store.addNote(folderId, t, { subtask })) store.clearDraft(draftKey);
  };

  const drop = (id: string, ids: string[], dy: number): boolean => {
    const from = ids.indexOf(id);
    const tops = ids.map((x) => layouts.current.get(x)?.y ?? 0);
    const heights = ids.map((x) => layouts.current.get(x)?.h ?? 0);
    const { index, before } = dropTarget(ids, tops, heights, from, dy);
    if (index === from) return false;
    return store.moveNote(id, before);
  };

  const step = (id: string, ids: string[], dir: 'up' | 'down') => {
    const before = stepTarget(ids, id, dir);
    if (before !== undefined && store.moveNote(id, before)) {
      AccessibilityInfo.announceForAccessibility(dir === 'up' ? S.card.note.movedUp : S.card.note.movedDown);
    }
  };

  const note = (b: Block, ids: string[]) => {
    const i = ids.indexOf(b.id);
    return (
      <Fragment key={b.id}>
        <NoteRow
          block={b}
          time={noteTime(b)}
          showTime={timeFor === b.id}
          editing={editing === b.id}
          onTap={() => {
            setMenuFor(null);
            setTimeFor((was) => (was === b.id ? null : b.id));
          }}
          onHold={() => {
            setTimeFor(null);
            setMenuFor(b.id);
          }}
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
          onDrop={(dy) => drop(b.id, ids, dy)}
          onStep={(dir) => step(b.id, ids, dir)}
          canUp={i > 0}
          canDown={i < ids.length - 1}
          onLayout={(y, h) => layouts.current.set(b.id, { y, h })}
        />
        {menuFor === b.id && editing !== b.id ? (
          <NoteMenu
            block={b}
            onKind={() => {
              setMenuFor(null);
              store.setNoteKind(b.id, b.kind === 'check' ? 'text' : 'check');
            }}
            onPin={() => {
              setMenuFor(null);
              store.setNotePinned(b.id, !b.pinned);
            }}
            onEdit={() => {
              setMenuFor(null);
              setEditing(b.id);
            }}
            onDelete={() => {
              setMenuFor(null);
              if (store.deleteBlock(b.id)) undoToast(store, S.card.note.deleted);
            }}
            onCancel={() => setMenuFor(null)}
          />
        ) : null}
      </Fragment>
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
        <View style={{ gap: 6 }}>
          <View accessible accessibilityRole="header" accessibilityLabel={S.card.note.pinned} style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.xs, marginTop: SPACE.xs }}>
            <SymbolView name="pin.fill" size={12} tintColor={p.accentBright} />
            <Text variant="caption" color="accentBright" style={headerText}>
              {S.card.note.pinned.toUpperCase()}
            </Text>
          </View>
          {view.pinned.map((b) => note(b, pinnedIds))}
        </View>
      ) : null}

      {view.rest.length ? (
        <View style={{ gap: 6 }}>
          {view.ordered ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: SPACE.xs }}>
              <Text accessibilityRole="header" variant="caption" color="inkFaint" style={headerText}>
                {S.card.note.yourOrder.toUpperCase()}
              </Text>
              <Pressable
                accessibilityLabel={S.card.note.newestFirst}
                accessibilityHint={S.card.note.newestFirstHint}
                haptic="light"
                onPress={() => store.setNotesNewestFirst(folderId)}
                style={{ minHeight: 32, alignItems: 'flex-end' }}
              >
                <Text variant="caption" color="accentBright" style={{ fontFamily: FONTS.uiMedium }}>
                  {S.card.note.newestFirst}
                </Text>
              </Pressable>
            </View>
          ) : null}
          {view.rest.map((r) => (r.kind === 'header' ? <DayHeader key={r.id} label={r.label} /> : note(r.block, restIds)))}
        </View>
      ) : null}

      <Text variant="caption" color="inkFaint" style={{ marginTop: SPACE.xs }}>
        {empty ? S.card.note.empty : S.card.note.hint}
      </Text>
    </View>
  );
}
