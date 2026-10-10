import { View } from 'react-native';
import { SPACE } from '../design/space';
import { Text } from './Text';

export function Empty({ title, body }: { title: string; body: string }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: SPACE.xxxl * 2, gap: SPACE.s }} accessible>
      <Text variant="title2" style={{ textAlign: 'center' }}>{title}</Text>
      <Text variant="callout" color="inkSoft" style={{ textAlign: 'center' }}>{body}</Text>
    </View>
  );
}
