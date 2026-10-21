/**
 * Notes (placeholder until Task 7): an "Add note" box on top (Return adds a note dated now and keeps the box ready),
 * then the folder's notes — pinned first, then newest first under day headers (or the folder's own order) — each
 * editable in place, subtasks ticking. Task 7 replaces this with the full Notes part.
 */
import { useMemo, useState } from 'react';
import { TextInput, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useStore, useStoreState } from '../data/StoreProvider';
import { shallowEqual } from '../data/memo';
import { shortcut } from '../logic/folder/blocksInput';
import { notesView } from '../logic/folder/notesView';
import { localDateKey } from '../logic/services/time';
import type { Block } from '../data/store';
import { FONTS } from '../design/type';
import { RADIUS, SPACE } from '../design/space';
import { Text, useTextStyle, useTheme } from '../ui';
import { BlockRow } from './BlockRow';
import { PartHeading } from './PartHeading';
import { S } from '../strings';

function DayHeader({ label }: { label: string }) {
  return (
    <Text accessibilityRole="header" variant="caption" color="inkFaint" style={{ fontFamily: FONTS.uiMedium, letterSpacing: 0.8, marginTop: SPACE.xs }}>
      {label.toUpperCase()}
    </Text>
  );
}

export function NotesPart({ folderId }: { folderId: string }) {
  const store = useStore();
  const { p } = useTheme();
  const body = useTextStyle('body');
  const blocks = useStoreState((s) => Object.values(s.blocks).filter((b) => b.folderId === folderId), shallowEqual);
  const custom = useStoreState((s) => s.folders[folderId]?.notesCustom ?? false);
  const view = useMemo(() => notesView(blocks, custom, localDateKey()), [blocks, custom]);
  const [draft, setDraft] = useState('');

  const add = () => {
    const t = draft.trim();
    if (!t) return;
    if (store.addNote(folderId, t)) setDraft('');
  };
  const row = (b: Block) => (
    <View key={b.id} style={{ backgroundColor: p.ground, borderRadius: RADIUS.m, paddingHorizontal: SPACE.m }}>
      <BlockRow
        block={b}
        onFocus={() => {}}
        onChange={(text) => {
          const sc = shortcut(text);
          if (sc && b.kind === 'text') store.updateBlock(b.id, sc);
          else store.updateBlock(b.id, { body: text });
        }}
        onToggle={() => store.updateBlock(b.id, { checked: !b.checked })}
        onReturn={() => {}}
        onBackspaceEmpty={() => store.deleteBlock(b.id)}
      />
    </View>
  );

  return (
    <View style={{ gap: SPACE.s }}>
      <PartHeading>{S.card.tabs.notes}</PartHeading>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s, backgroundColor: p.ground, borderRadius: RADIUS.m, paddingLeft: SPACE.m, paddingRight: SPACE.s }}>
        <SymbolView name="plus" size={16} tintColor={p.accentBright} />
        <TextInput
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={add}
          submitBehavior="submit"
          returnKeyType="done"
          placeholder={S.card.addNote}
          placeholderTextColor={p.inkFaint}
          accessibilityLabel={S.card.addNote}
          style={{ flex: 1, minHeight: 44, paddingVertical: SPACE.s, color: p.ink, ...body }}
        />
      </View>
      {view.pinned.length ? <DayHeader label={S.pinned} /> : null}
      {view.pinned.map(row)}
      {view.rest.map((r) => (r.kind === 'header' ? <DayHeader key={r.id} label={r.label} /> : row(r.block)))}
    </View>
  );
}
