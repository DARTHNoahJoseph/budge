# Budge 2

The app is called Budge (this is its 2.0); the GitHub repo is `DARTHNoahJoseph/budge`. The slug, bundle id, app group,
`budge2://` scheme and `budge-2` export tag keep their names, and the local folder is still `~/Documents/budge-2`.

Start here: read `docs/HANDOFF.md` — the bar (ten qualities from the best apps), current state, decisions, next steps.
Nothing is done until it passes the ten qualities and the handoff's "Definition of done".
Design: `docs/superpowers/specs/2026-10-09-budge-2-design.md`. Quality bar and its sources:
`docs/research/2026-10-09-great-apps-catalogue.md`.

- Checks: `npm test`, `npx tsc --noEmit`, `npx expo-doctor`, `npx expo export --platform ios`.
- Budge 2 is a separate app. Never read, write or import anything from `~/Documents/budge-app`,
  and never use Budge's Supabase projects. Logic copied from Budge is listed in `src/logic/PORTED.md`.
- Exception (founder, 2026-10-20): budge-app's export format was read once, read-only, at 3a6520b, for Import from Budge 1 — see src/logic/PORTED.md. Nothing else.
- `react-native-worklets` stays 0.10.1 (`npm ls react-native-worklets`). Install native modules only
  with `npx expo install` (offline: `EXPO_OFFLINE=1 npx expo install`). Since Phase 7 (founder, 2026-10-12) Budge 2
  runs as its own development build (EAS), so modules Expo Go lacks are allowed — each listed in docs/HANDOFF.md
  under "Needs the development build", and anything that must also work in Expo Go is looked up at runtime.
- Dev server: `npm start` (port 8082), beside Budge's on 8081.
- Full independent reviews for risky changes (data, saving, backend, security).
- Update `docs/HANDOFF.md` at the end of each phase.
- The founder often steers from the phone, away from the computer: log every change in `docs/UPDATES.md` (newest
  first, with commits), and keep its "Waiting on you at the computer" list current — it must be a one-stop catch-up.
