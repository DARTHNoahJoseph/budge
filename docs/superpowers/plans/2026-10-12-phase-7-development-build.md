# Phase 7 — a development build (plan, waiting on the founder's OK)

**Why now.** Everything in the catalogue that Expo Go can run is built (254 of 295). What's left needs Budge 2's own
build of the app, not Expo Go: Tell Budge's in-app listening, widgets, Live Activities, Siri / Shortcuts, the share
extension — and, later, TestFlight.

**What changes for the founder.** Budge 2 stops opening in Expo Go and becomes its own app icon on the phone
("Budge 2 (dev)"), still served by the same dev server (`npm start`), still reloading on every change. Expo Go keeps
working for Budge (the original) on port 8081.

**The decision needed (CLAUDE.md rule).** CLAUDE.md says: install native modules only "ones Expo Go includes". A
development build lifts that. The rule would become: "native modules with `npx expo install`; anything Expo Go lacks
is listed in docs/HANDOFF.md under 'Needs the development build'."

## Two ways to build it

| | EAS (Expo's servers) | Xcode on the Mac |
|---|---|---|
| Cost | Free tier: a handful of iOS builds a month | Free |
| Apple account | **Apple Developer Program, $99/yr** (needed to install on a phone from the cloud; also TestFlight) | A free Apple ID works; the app must be re-installed every 7 days |
| Steps | `eas build --profile development --platform ios`, install from the link | `npx expo run:ios --device` with the phone plugged in |

**Recommendation:** start with Xcode on the Mac (free, today); move to EAS + the Developer Program when TestFlight
matters.

## Steps (each its own commit, all four checks, phone check)

1. `npx expo install expo-dev-client expo-speech-recognition`; add `expo-speech-recognition` to app.json plugins with
   `microphonePermission` / `speechRecognitionPermission` words ("Budge 2 listens only while you hold the mic on").
   Tell Budge picks it up with no code change (`src/voice/speech.ts` looks for the module at runtime).
2. `eas.json` with a `development` profile (`developmentClient: true`, `distribution: internal`).
3. Build once (Xcode or EAS). Phone check: Tell Budge listens, words appear as you speak, Do it works.
4. Widgets (`@bacons/apple-targets` or `expo-widgets` once stable): Today's next point + the orb's mood; read from a
   shared App Group file the app writes on every change (no network).
5. Live Activity for a point in progress (start → end, "leave by" while travelling).
6. App Intents / Shortcuts: "Tell Budge …" from Siri runs the same `understand()`; "What's next?" reads Today.
7. Share extension: text/links shared into Budge become a folder (Capture's parser).

## After this phase

The backend (its own Supabase project — cost first), Sign in with Apple, sync; then the founder's character art.
