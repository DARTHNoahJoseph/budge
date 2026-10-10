/** "What's new" — once after an update, as a sheet; always in Settings. */
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Sheet, Text } from '../src/ui';
import { SPACE } from '../src/design/space';
import { WHATS_NEW } from '../src/settings/whatsNew';

export default function WhatsNew() {
  const router = useRouter();
  return (
    <Sheet title="What's new" onDone={() => router.back()}>
      <View style={{ gap: SPACE.l }}>
        {WHATS_NEW.lines.map((l, i) => (
          <Text key={i} variant="body">{l}</Text>
        ))}
      </View>
    </Sheet>
  );
}
