# Budge 2 — Phase 1 phone check

Open **`exp://ismysdu-darthdaddy-8082.exp.direct`** in Expo Go (or scan the QR code in the Mac's
"Budge 2 dev server (tunnel)" tab). Budge (v1) keeps its own link; the two never mix.

Go top to bottom. Note anything off (screen + what happened); fixes come after the whole pass.

| # | Do | Expect |
|---|---|---|
| 1 | Open it cold (swipe Expo Go away first) | Plain ground color with the orb big in the middle → the page fades in and the orb glides to the top left. No white flash, no spinner. The Mac's log shows `[b2] cold start ms` under 1000 |
| 2 | Look at the orb | B with a soft teal glow, five colored dots orbiting, breathing |
| 3 | Tap the orb | A small glass menu beside it: Home, Today, Calendar, Settings — Home highlighted; a light tap in the hand |
| 4 | Tap Today in the menu, then Calendar, then Home | Each tab opens; the tab bar follows |
| 5 | Tap the tabs at the bottom | Liquid Glass bar (iOS 26); filled icon on the active tab |
| 6 | Hold the orb about ⅓ s and let go without moving | A tick at the hold; the capture sheet slides up with the keyboard already up |
| 7 | Type something, swipe the sheet down, hold the orb again | Your text is still there |
| 8 | Type more, then force-quit Expo Go mid-typing; reopen; hold the orb | Your text is still there |
| 9 | Tap Save | Success buzz; sheet closes; the thought is on Home as a row |
| 10 | Hold the orb and move your finger | It follows; let go → it stays (firm buzz); force-quit and reopen → it's still there |
| 11 | A tiny wobble while holding, then let go | Capture opens (not a drag) |
| 12 | Orb menu → Settings → True black; then Dark; Light; Match the phone | Changes at once; swipe down closes Settings |
| 13 | iPhone Settings → Accessibility → Display & Text Size → Larger Text → max, back to Budge 2 | Titles and the empty-state text wrap; nothing cut off |
| 14 | Turn on Reduce Motion, cold open again | No glide — the orb just appears in its spot; dots drift slowly; no breathing |
| 15 | VoiceOver on, swipe to the orb | Reads "Budge, Opens the menu"; actions menu offers Catch a thought and Move up/down/left/right |
| 16 | Swipe quickly across the orb, keep sliding for a second | Nothing happens — the orb doesn't move, no menu |
| 17 | Open Budge (v1) | Still works exactly as before |
