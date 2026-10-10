/** Capture (Phase 1 stub): the keyboard is up at once; every keystroke is saved as the draft. Phase 2 replaces it. */
import { TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useStore, useStoreState } from '../src/data/StoreProvider';
import { Pressable, Text, ToastHost, useTheme } from '../src/ui';
import { FONTS, TYPE } from '../src/design/type';
import { PAGE_MARGIN, RADIUS, SPACE } from '../src/design/space';
import { S } from '../src/strings';

const KEY = 'capture';

export default function Capture() {
  const store = useStore();
  const router = useRouter();
  const { p } = useTheme();
  const text = useStoreState((s) => s.drafts[KEY] ?? '');
  const save = () => {
    const title = text.trim();
    if (!title) {
      store.clearDraft(KEY);
      router.back();
      return;
    }
    // Only close when it held; if it didn't, the text stays and the message shows here.
    if (store.createFolder({ title, clearDraft: KEY })) router.back();
  };
  return (
    <View style={{ flex: 1, backgroundColor: p.surface, padding: PAGE_MARGIN, gap: SPACE.l }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text variant="title2" accessibilityRole="header">{S.captureTitle}</Text>
        <Pressable
          accessibilityLabel={S.save}
          haptic="success"
          onPress={save}
          style={{ backgroundColor: p.accent, borderRadius: RADIUS.m, paddingHorizontal: SPACE.l }}
        >
          <Text variant="headline" color="onAccent">{S.save}</Text>
        </Pressable>
      </View>
      <TextInput
        autoFocus
        multiline
        value={text}
        onChangeText={(t) => store.setDraft(KEY, t)}
        placeholder={S.capturePlaceholder}
        placeholderTextColor={p.inkFaint}
        accessibilityLabel={S.captureTitle}
        style={{ fontFamily: FONTS.ui, fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight, color: p.ink, minHeight: 120 }}
      />
      <ToastHost />
    </View>
  );
}
