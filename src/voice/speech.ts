/**
 * Listening for "Tell Budge". In a development build that includes `expo-speech-recognition`, Apple's own recognizer
 * listens on the phone (on-device when it can; nothing is sent by Budge). In Expo Go there is no recognizer to call —
 * `canListen` is false and the sheet uses the keyboard's dictation mic instead. Looked up at runtime, so nothing here
 * needs the package installed.
 */
import { requireOptionalNativeModule } from 'expo';

type Recognizer = {
  start(o: { lang: string; interimResults: boolean; requiresOnDeviceRecognition?: boolean; addsPunctuation?: boolean }): void;
  stop(): void;
  requestPermissionsAsync(): Promise<{ granted: boolean }>;
  addListener(event: string, fn: (e: { results?: { transcript: string }[]; isFinal?: boolean; error?: string }) => void): { remove(): void };
};

const native = requireOptionalNativeModule<Recognizer>('ExpoSpeechRecognition');
export const canListen = !!native;

/** Starts listening; `onText` gets the words so far (and the final ones), `onEnd` when it stops. Returns stop. */
export async function listen(onText: (text: string, final: boolean) => void, onEnd: (error?: string) => void): Promise<(() => void) | null> {
  if (!native) return null;
  const perm = await native.requestPermissionsAsync();
  if (!perm.granted) {
    onEnd('denied');
    return null;
  }
  const subs = [
    native.addListener('result', (e) => onText(e.results?.[0]?.transcript ?? '', !!e.isFinal)),
    native.addListener('error', (e) => onEnd(e.error ?? 'error')),
    native.addListener('end', () => {
      subs.forEach((s) => s.remove());
      onEnd();
    }),
  ];
  native.start({ lang: 'en-US', interimResults: true, requiresOnDeviceRecognition: false, addsPunctuation: true });
  return () => native.stop();
}
