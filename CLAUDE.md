# Budge 2

Start here: read `docs/HANDOFF.md` — the bar (ten qualities from the best apps), current state, decisions, next steps.
Nothing is done until it passes the ten qualities and the handoff's "Definition of done".
Design: `docs/superpowers/specs/2026-10-09-budge-2-design.md`. Quality bar and its sources:
`docs/research/2026-10-09-great-apps-catalogue.md`.

- Checks: `npm test`, `npx tsc --noEmit`, `npx expo-doctor`, `npx expo export --platform ios`.
- Budge 2 is a separate app. Never read, write or import anything from `~/Documents/budge-app`,
  and never use Budge's Supabase projects. Logic copied from Budge is listed in `src/logic/PORTED.md`.
- `react-native-worklets` stays 0.10.1 (`npm ls react-native-worklets`). Install native modules only
  with `npx expo install`, and only ones Expo Go includes.
- Dev server: `npm start` (port 8082), beside Budge's on 8081.
- Full independent reviews for risky changes (data, saving, backend, security).
- Update `docs/HANDOFF.md` at the end of each phase.
