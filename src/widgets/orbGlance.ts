/**
 * Puts the still orb (light and dark) where the Live Activity and the widget can read it: the app group's shared
 * folder. Written once per install (or when the picture changes: the name carries a version). Returns file URLs, or
 * empty strings when there's no shared folder — the layouts then fall back to the symbol. Development build only.
 */
import { File } from 'expo-file-system';
import { ORB_GLANCE_DARK, ORB_GLANCE_LIGHT } from './orbGlance.generated';

const VERSION = 1;

export type OrbFiles = { orbLight: string; orbDark: string };

let cached: OrbFiles | null = null;

export function orbFiles(dir: string | null | undefined): OrbFiles {
  if (cached) return cached;
  if (!dir) return { orbLight: '', orbDark: '' };
  const put = (name: string, b64: string) => {
    try {
      const f = new File(dir, `orb-glance-${name}-v${VERSION}.png`);
      if (!f.exists) {
        f.create({ intermediates: true });
        f.write(b64, { encoding: 'base64' });
      }
      return f.uri;
    } catch {
      return '';
    }
  };
  cached = { orbLight: put('light', ORB_GLANCE_LIGHT), orbDark: put('dark', ORB_GLANCE_DARK) };
  return cached;
}
