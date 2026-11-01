/** A folder, as a card over the screen it came from: src/folder/FolderCardView.tsx. */
import { useLocalSearchParams } from 'expo-router';
import { FolderCardView } from '../../src/folder/FolderCardView';

export default function FolderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <FolderCardView id={id} />;
}
