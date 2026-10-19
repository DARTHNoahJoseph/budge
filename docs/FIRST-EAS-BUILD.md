# Budge 2 — your first EAS build (when the Apple Developer account is active)

Everything is prepared on the `phase-7` branch: the development client, Tell Budge's own listening
(`expo-speech-recognition`), the "Budge 2 — Next" widget and the Live Activity (`expo-widgets`), and the share
extension (`expo-share-intent`). `eas.json` has the profiles. You only run the steps below, on the Mac.

## Once (about 20 minutes)

1. ~~Join the Apple Developer Program~~ — done, active 2026-10-19.
2. In `~/Documents/budge-2`:
   ```
   git fetch && git checkout phase-7 && npm ci
   npm install -g eas-cli
   eas login                      # your Expo account (darthdaddy)
   eas device:create              # opens a link: open it on the iPhone, install the profile it offers
   eas build --profile development --platform ios
   ```
   EAS asks to sign in to your Apple account and makes the certificates itself — say yes to each.
3. When the build finishes (~15–25 min), open the link EAS shows **on the iPhone** and install "Budge 2".
   (Settings → Privacy & Security → Developer Mode → on, if iOS asks; restart.)

## Every day after that

```
npx expo start --dev-client --port 8082
```
Open **Budge 2** on the phone (not Expo Go) — it finds the dev server like Expo Go did. Code changes reload as before.
A new build is needed only when a native module or `app.json` plugin changes (I'll say when).

## Check it

`docs/PHONE-CHECK-P7.md`. Then tell me, and `phase-7` merges to `main`.

## TestFlight (after the phone check passes — optional, about 30 minutes the first time)

TestFlight puts Budge 2 on your phone (and anyone you invite) like an App Store app, no dev server needed.

1. In App Store Connect (appstoreconnect.apple.com) → Apps → **+** → New App: name "Budge 2", bundle ID
   `com.darthnoahjoseph.budge2`, SKU `budge2`. (If the name is taken, pick another — the name on the phone stays
   "Budge 2".)
2. On the Mac:
   ```
   eas build --profile production --platform ios
   eas submit --platform ios --latest
   ```
   `eas submit` asks to sign in to Apple and makes an App Store Connect API key itself — say yes.
3. ~10–30 min later the build shows in App Store Connect → TestFlight. Install the **TestFlight** app on the iPhone;
   you're an internal tester automatically. Add family/friends under TestFlight → Internal Testing (up to 100).

## Until then

Keep using Expo Go from `main` exactly as now: `npx expo start --tunnel --port 8082` (the `--go` flag is only needed
on `phase-7`, where the development client is installed: `npx expo start --go --tunnel --port 8082`).
