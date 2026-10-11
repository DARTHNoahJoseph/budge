/** Spaces: make, rename, color, order, delete. Deleting a Space never deletes its folders. */
import { useState } from 'react';
import { ActionSheetIOS, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useStore, useStoreState } from '../src/data/StoreProvider';
import { CHARACTER } from '../src/design/palette';
import { haptic } from '../src/design/haptics';
import { FONTS, TYPE } from '../src/design/type';
import { RADIUS, SPACE } from '../src/design/space';
import { ColorDots, Pressable, Sheet, Text, undoToast, useTheme } from '../src/ui';
import { S } from '../src/strings';
import { PICK_SYMBOLS } from '../src/design/symbols';

const NEXT = [CHARACTER.budge, CHARACTER.nudge, CHARACTER.hudge, CHARACTER.mudge, CHARACTER.judge, CHARACTER.workspace];

export default function Spaces() {
  const store = useStore();
  const router = useRouter();
  const { p } = useTheme();
  const spaces = useStoreState((s) => s.spaces);
  const list = Object.values(spaces).sort((a, b) => a.position - b.position);
  const [colorFor, setColorFor] = useState<string | null>(null);
  const [name, setName] = useState('');

  const input = { fontFamily: FONTS.ui, fontSize: TYPE.body.size, color: p.ink, flex: 1, minHeight: 44 } as const;

  function more(i: number) {
    const sp = list[i];
    const opts = [S.lookTitle, S.moveUp, S.moveDown, S.delete, S.cancel];
    ActionSheetIOS.showActionSheetWithOptions({ options: opts, destructiveButtonIndex: 3, cancelButtonIndex: 4, title: sp.name }, (k) => {
      if (k === 0) setColorFor(sp.id);
      else if (k === 1 && i > 0) store.moveSpace(sp.id, list[i - 1].id);
      else if (k === 2 && i < list.length - 1) store.moveSpace(sp.id, list[i + 2]?.id ?? null);
      else if (k === 3) {
        if (store.deleteSpace(sp.id)) undoToast(store, S.spaceKept);
      }
    });
  }

  function create() {
    const n = name.trim();
    if (!n) return;
    if (store.createSpace(n, NEXT[list.length % NEXT.length])) {
      haptic('success');
      setName('');
    }
  }

  return (
    <Sheet title={S.spacesTitle} onDone={() => router.back()}>
      <View style={{ backgroundColor: p.surface, borderRadius: RADIUS.m, overflow: 'hidden' }}>
        {list.map((sp, i) => (
          <View key={sp.id} style={{ borderTopWidth: i ? 0.5 : 0, borderColor: p.line, paddingHorizontal: SPACE.l }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.m }}>
              <Pressable accessibilityLabel={S.lookFor(sp.name)} onPress={() => setColorFor(colorFor === sp.id ? null : sp.id)} style={{ width: 28, alignItems: 'center' }}>
                {sp.symbol ? (
                  <SymbolView name={sp.symbol as never} size={18} tintColor={sp.color} />
                ) : (
                  <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: sp.color }} />
                )}
              </Pressable>
              <TextInput
                defaultValue={sp.name}
                onEndEditing={(e) => {
                  const v = e.nativeEvent.text.trim();
                  if (v && v !== sp.name) store.updateSpace(sp.id, { name: v });
                }}
                accessibilityLabel={`${S.spaceName}, ${sp.name}`}
                style={input}
              />
              <Pressable accessibilityLabel={S.a11y.moreFor(sp.name)} onPress={() => more(i)} style={{ width: 44, alignItems: 'center' }}>
                <SymbolView name="ellipsis.circle" size={20} tintColor={p.inkSoft} />
              </Pressable>
            </View>
            {colorFor === sp.id ? (
              <View style={{ paddingBottom: SPACE.m }}>
                <ColorDots allowNone={false} value={sp.color} onChange={(c) => c && store.updateSpace(sp.id, { color: c })} />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.xs, marginTop: SPACE.s }}>
                  {[null, ...PICK_SYMBOLS].map((sym) => {
                    const on = sp.symbol === sym;
                    return (
                      <Pressable
                        key={sym ?? 'none'}
                        accessibilityLabel={sym ? sym.replace(/\./g, ' ') : S.noSymbol}
                        accessibilityState={{ selected: on }}
                        haptic="select"
                        onPress={() => store.updateSpace(sp.id, { symbol: sym })}
                        style={{ width: 40, alignItems: 'center', borderRadius: RADIUS.s, backgroundColor: on ? p.surfaceSunken : 'transparent' }}
                      >
                        {sym ? <SymbolView name={sym as never} size={18} tintColor={on ? sp.color : p.inkSoft} /> : <Text variant="footnote" color={on ? 'accentBright' : 'inkFaint'}>{S.noSymbolShort}</Text>}
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}
          </View>
        ))}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.m, paddingHorizontal: SPACE.l, borderTopWidth: list.length ? 0.5 : 0, borderColor: p.line }}>
          <SymbolView name="plus.circle.fill" size={20} tintColor={p.accentBright} />
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder={S.newSpace}
            placeholderTextColor={p.inkFaint}
            returnKeyType="done"
            onSubmitEditing={create}
            autoFocus={!list.length}
            accessibilityLabel={S.newSpace}
            style={input}
          />
        </View>
      </View>
      <Text variant="footnote" color="inkSoft">{S.spaceEmptyBody}</Text>
    </Sheet>
  );
}
