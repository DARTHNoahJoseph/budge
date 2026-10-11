/** "What's new" — shown once after an update (and always in Settings). Plain words, no hype. */
export const APP_VERSION = '0.6.0';
export const WHATS_NEW: { version: string; lines: string[] } = {
  version: APP_VERSION,
  lines: [
    'In Day view, drag the bottom edge of a point to make it longer or shorter — it snaps to 15 minutes.',
    'Today shows "new updates" when something changes while you\'re looking. Tap it to go to the top.',
    'Lock Budge 2 with Face ID, if you like — Settings → Lock. It asks when Budge opens, and after you\'ve been away more than a minute.',
    'Reorder your pins: on Home, tap Select, then hold a pin\'s handle (≡) and drag it.',
  ],
};
