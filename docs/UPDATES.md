# Budge 2 — update log

Noah steers the work from the phone during the day; this file is the one-stop catch-up for the computer.
Newest first. Every change made while Noah is away gets an entry here, committed with the work.
`docs/HANDOFF.md` stays the full picture; this is what changed and what's waiting on you. Starting a new chat:
`docs/NEXT-CHAT.md`.

## Waiting on you at the computer

Do these in order; tick them off by deleting the line.

- **Check whole-Budge sync on the phone** (published 2026-12-21; open Budge twice to get it): Settings → Your data →
  Keep a copy on Budge's server, then go through `docs/PHONE-CHECK-WHOLE.md` with a second sign-in (the Simulator
  works).
- **READY (2026-12-28): one short sitting at the Mac with Claude.** Tell Claude "I'm at the Mac". In this order:
  1. Claude checks your server for doubled Spaces (it must find none; if it does, you decide what happens to them):
     `select owner_id, client_ref, count(*) from public.spaces where client_ref is not null group by 1,2 having count(*) > 1`.
  2. You approve two server changes in the Claude window, one after the other: `20261221000001_whole_followups.sql`, then
     `20261221000002_ai_work_layer.sql`. Each goes in whole or not at all. An approval runs out after 10 minutes.
  3. Claude checks both, merges, runs every check again and publishes the same day. The app needs the server first; without
     it, changes wait on the phone (nothing is lost).
  4. **Open Budge twice on all your devices that day.** Settings → What's new then says 0.14.0. Then `docs/PHONE-CHECK-WHOLE.md`.
- **Until that's out:** leave an idea that's both in a Space of yours and in a shared one where it is; leave **Keep a copy on Budge's
  server** as it is; before sharing a Space of your own, let that phone finish syncing and look through the Space.
- **No real client information in Budge** until AIs can connect and that has passed its own security review.
00. **Don't pull or push in `~/Documents/budge-app`.** Its remote now leads to the Budge 2 code (see 2026-11-04). Budge 1's
    old GitHub history is in `~/Documents/budge-app-github-backup-2026-11-04.bundle`; keep that file.
    `~/Documents/budge-2` itself already points at the new repo. Any cloud environment still set to `budge-2` should be
    switched to `DARTHNoahJoseph/budge`.
0. **Install the fresh build (2026-11-04, version 0.1.1)** — the name under the icon becomes Budge, and it has
   everything so far built in (0.12.16). Open on the iPhone and tap Install (it installs over Budge 2 and keeps your
   data): https://expo.dev/accounts/darthdaddy/projects/budge-2/builds/ffede2ba-2afb-43ad-ae58-9159619969ad
   It replaces the 2026-11-01 build. Runtime is **0.1.1**: updates are published for it.

1. **Install the preview build with automatic updates** (built 2026-10-20), if you haven't:
   https://expo.dev/accounts/darthdaddy/projects/budge-2/builds/7b5962e6-2473-449d-afe4-56772c9cb6fe — open on the
   iPhone, Install. It replaces the earlier preview build. Open it twice: the first open downloads the latest update
   (published 2026-10-21 — the folder card and Notes), the second runs it. Then go through "What to check on the
   phone" in the 2026-10-21 entry below and tell Claude what feels off.
2. **Bring your board in once** on that build: Settings → Your data → Import from Budge 1 → your
   `budge-board-2026-10-20.json` (or Import a Budge 2 export → the converted `budge-2-from-budge-1-2026-10-20.json`).
From then on, a JavaScript-only fix reaches your phone with
`npx eas-cli update --channel preview --environment preview --platform ios --non-interactive --message "<what changed>"`
— no reinstall (Claude publishes these as fixes land).

Dev servers (only needed for the development build / Expo Go): Budge 2 `npm start` (port 8082); Budge 1
`npx expo start --port 8081` in `~/Documents/budge-app`.

## 2026-12-28

- **AI station part 2, the AI work layer: built and reviewed** (branch `feat/station-2`; not on the server or your phone yet).
  - **On the server:** everything several AIs need to work in one Budge: who holds a task, handoffs and messages, suggestions you
    approve, a log of who did what, and Undo. An AI can never change anything directly. **No AI can connect yet;** that's the next part.
  - **On your phone:** your own version of an idea and a shared one always stay two ideas. What a device hasn't synced yet when you
    share an idea from another one stays private, in an idea of its own (your decision, 2026-12-24). Syncing holds up better when the
    signal drops. What's new says 0.14.0.
  - **One price:** once you share a Space of your own, what an AI added there before can't be undone afterwards, because its
    private words leave the log.
  - **Reviews:** the final security review found no way round the AI rules, nothing Critical, one Important and four small things.
    All five are fixed and checked by the same reviewer: ready to go out.
  - **Known issues** (rare; none has to be fixed first): `docs/KNOWN-ISSUES-SYNC.md`. The worst ones get their own task right after this.
  - **Every decision Claude made for you:** `docs/superpowers/plans/2026-12-21-ai-work-layer-rulings.md`.
  - Commits: `4ddf688` to `4952093`, and this log's.
- **Your decisions of 2026-12-23 are in the handoff** (notifications you control, workflows that run on their own, Twenty both ways,
  stock in InvenTree, client companies, the paper trail, 12 months of client history): HANDOFF → "Later parts".

## 2026-12-21

- **Whole-Budge follow-ups: built and reviewed** (branch `feat/station-2`; not on the server or your phone yet). What
  changes for you once it's out:
  - Someone who joins a Space you share never gets lines from ideas you deleted there.
  - A Space you share from your own reaches all your phones whole, older ones too.
  - Two phones turning on "Keep a copy" at the same moment no longer make the same Space twice.
  - Your phone sends its changes in batches that land all at once, so your other phone never sees half a change.
  - An idea you also put in a shared Space stays in your own Space on your other phones.
  - If the app sends something the server doesn't know yet, it waits on your phone instead of being thrown away.
  - Inside: the whole-Budge part of the sync engine has its own file (`src/sync/whole.ts`).
  - The final review found nothing Critical; its one Important and three Minor findings are fixed. 846 tests, type
    check, server tests and the iOS export pass.
  - Known issues: `docs/HANDOFF.md` → "Whole-Budge sync" → "Found while building the follow-ups". None loses
    anything.
  - It goes out with part 2, in one sitting at the Mac ("Waiting on you").
  - Commits: `2ef38e5`, `0ed22d5`, `9f2558f`, `f127692`, `197799b`, `168b4ac`, `3ea4d05`, `c6ea06f`, `e5c95aa`, and
    this log's.
- **Moving forward on everything (founder, 2026-12-21).** Plan for the whole-Budge follow-ups the handoff listed
  before AI station part 2: `docs/superpowers/plans/2026-12-21-whole-budge-followups.md` (engine split, lines under
  deleted ideas blanked on share/join, a Space shared in place reaching every phone whole, no duplicate personal
  Spaces, each batch of changes sent in one transaction). Then part 2 (the AI work layer). Built on branch
  `feat/station-2`; nothing reaches the server or your phone until you approve the migrations at the Mac.
- **Plan: AI station part 2, the AI work layer:** `docs/superpowers/plans/2026-12-21-ai-work-layer.md`. Server only:
  connections, "AIs can work here" per shared Space, AI tokens that can read but never write directly, claims that
  run out after 30 minutes, handoffs, pings and inboxes, an append-only log, AIs logging tasks and notes (labelled,
  undoable by you), edits as proposals that go stale if you changed the thing meanwhile, and "Needs you". Its
  "Decisions the spec left open" section lists the calls Claude made for your review.
- **Whole-Budge sync is on your phone.** `feat/whole-budge` merged into `main` (fast-forward to `7488e3a`; 820 tests,
  type check, server tests and the iOS export all pass on main) and pushed. **Published** (EAS Update, channel
  `preview`, iOS, runtime 0.1.1, group `3f39af62-7a72-4d18-842d-ec1fbccc38a5`). Open Budge twice to get it. The
  switch starts Off: nothing leaves the phone until you turn it on. Every decision Claude made on your behalf during
  the build (40 rulings, 4 parked items) is in `docs/superpowers/plans/2026-12-19-whole-budge-sync-rulings.md`.

## 2026-12-20

- **Whole-Budge sync built and reviewed** (branch `feat/whole-budge`, 23 commits, 25bca70..006c8b2; merged 2026-12-21):
  Settings → Your data → Keep a copy on Budge's server. 820 tests pass. The final review's Critical (a time
  assigned to someone was lost when its idea moved Space, even with the switch off) and five Important findings are
  fixed and re-reviewed. Budge 2's Supabase project is restored and healthy, and the new server tables are applied
  (migration `whole_budge`, 2026-12-20, approved by the founder at the Mac; every table, rule, trigger, function and
  permission checked afterwards; the security advisor shows only the expected "callable when signed in" warnings). Known issues: HANDOFF → "Whole-Budge sync". Phone check:
  `docs/PHONE-CHECK-WHOLE.md`.

## 2026-12-19

- **Plan: AI station part 1, whole-Budge sync** (spec approved by the founder):
  `docs/superpowers/plans/2026-12-19-whole-budge-sync.md`. Six tasks; waiting on the founder's review and how to run it.
- **Spec: Budge as the AI station (MCP)**, for the founder's review: `docs/superpowers/specs/2026-12-19-budge-ai-station-design.md`.
  AIs connect by link and sign-in, see your whole Budge, add freely while edits ask, claim, hand off and ping through
  inboxes; the Station page and the orb dot show what needs you. Five parts, whole-Budge sync first. Nothing built yet.
- **The Live Activity is just the orb now** (founder: it "takes up the whole top area and can't be removed"). On the
  Dynamic Island, at rest: the still orb alone beside the camera (it used to stretch across the top with the time).
  **Hold it** and the island opens downward with the point, its countdown and **Hide**. Hide puts it away for that
  point; the next point still gets one. **Swiped away** on the Lock Screen, it now stays away for that point (Budge used
  to bring it back within a minute). The Lock Screen card is one slim row (orb, name, time left, Hide). The "Next"
  widget shows the orb too. Tapping still opens Budge (iOS decides that). Settings → "Live Activity for what's on"
  still turns it off altogether.
  - The orb picture: `scripts/render-orb-glance.swift` draws it (Rubik Black B, round glow, the five dots caught
    mid-orbit; light and dark) and `npm run orb:glance` packs it into `src/widgets/orbGlance.generated.ts`; the app
    writes it to the app group folder (`src/widgets/orbGlance.ts`). Live Activities can't animate, so it's still.
  - Remembered in kv `live.hidden` (today's hidden points) and `live.started` (how a swipe is noticed). Logic tested in
    `src/logic/widgets/glance.test.ts`.
  - Hide relies on iOS waking Budge in the background; if Budge was fully closed it may not act, and swiping it away
    still works. iOS sets the Lock Screen card's width (edge to edge), so it got shorter, not narrower.
  - What's new **0.12.17**. 726 tests, `tsc`, iOS export pass. expo-doctor: 20/21; six Expo packages have newer patch
    releases (`npx expo install --check`), not from this change.
  - **Published to the phone** (EAS Update, channel `preview`, iOS, runtime 0.1.1, group
    `aed03a04-c992-4349-8f74-93bf5117262f`, commit `77cc734`). Open Budge twice to get it.
  - **What to check on the phone** (with a point on now, or within an hour of its leave-by): only the orb beside the
    camera; hold it → name, countdown and Hide below; Hide → gone, and it doesn't come back for that point; on the Lock
    Screen, one slim row; swipe it away → it stays away; the next point gets its own.

## 2026-11-04

- **Budge 2 is now Budge, version 2.0** (founder: "we can replace budge with budge 2 and budge 2 will just be the 2.0").
  - **GitHub:** the repo is `DARTHNoahJoseph/budge`. The old `budge-app` repo was overwritten with Budge 2's 18 branches
    and renamed, so its Budge 1 code and history are gone from GitHub; its `main` and `spaces` branches are saved in
    `~/Documents/budge-app-github-backup-2026-11-04.bundle` (verified, complete). The old `budge-app` address redirects
    to `budge`. The `budge-2` repo is still there, unchanged, and no longer updated.
  - **The app's name:** "Budge" under the icon, on the widget, in iPhone's permission prompts and on screen (lock,
    invite text, settings). Needs a new build to show under the icon. Kept on purpose: slug `budge-2`, bundle id,
    app group, `budge2://` links and the `budge-2` export tag (changing these would break the Expo project, your data
    or old exports); "Budge 2 export" wording in import and export (it tells those files from Budge 1's); and the
    share sheet's "Budge 2 Share" (it also names a build target).
  - What's new **0.12.16**. 723 tests, `tsc`, iOS export pass. **Built** (preview build
    `ffede2ba-2afb-43ad-ae58-9159619969ad`, commit `cb0e5bc`); install it from "Waiting on you", step 0.
- **Published to the phone**: + Schedule in an idea, finishing an idea from Home, and the orb's grab and swell (EAS
  Update, channel `preview`, iOS, runtime 0.1.1, group `cc4e7975-3050-4704-ae26-9df3bc78b0ec`, commit `649b92e`).
  Published from the Mac with its EAS login; `EXPO_TOKEN` wasn't set in that session. 723 tests, `tsc`, iOS export
  pass. It only reaches an install on runtime 0.1.1, so the fresh build ("Waiting on you", step 0) has to be on the
  phone first; the last update before this was for runtime 0.1.0. Open the app twice to get it.

## 2026-11-03

- **Fix: the menu didn't tuck when you went to move the orb** (founder). Moving the orb straight away (before the
  ⅓ s hold) was read as a slide to pick a page, so the menu stayed. Now, with the menu out, **any move of the orb grabs
  it**: the menu tucks in and the orb follows the finger at once (a hold still works too; a quick tap still closes the
  menu; with the menu closed, sliding still picks a page). **Grab signal:** the moment it's grabbed — from the menu or
  by hold-and-move — a firm tick and the orb **swells by 20 pt (about ⅛ inch)** with a little overshoot, and settles
  back when dropped. `GRAB_GROW` in `src/orb/Orb.tsx`; rule + tests in `src/logic/orb/gesture.ts`. 723 tests, `tsc`,
  iOS export pass. Your phone still had the old orb (nothing was published since 2026-10-24), so publish to see it.

- **Move the orb from its menu** (founder: "when you tap the orb the menu opens; then the user puts their finger on
  the orb and holds it, the menu tucks back in, and then it can move freely"). Now: tap → the menu fans out; hold the
  orb (⅓ s, a tick) → the menu tucks in and the orb follows the finger; let go and it stays there (or drops on a Space
  chip as before). Hold and let go without moving just tucks the menu (no capture). A quick tap still closes the
  menu; sliding off the orb still picks a page; with the menu closed, hold = catch a thought and hold-and-move = drag,
  unchanged. Files: `src/logic/orb/gesture.ts` (+ 3 tests), `src/orb/Orb.tsx`, `src/orb/OrbLayer.tsx`; tip copy
  updated. No new UI-thread code (the same responder handlers and springs as before). What's new 0.12.15. 722 tests,
  `tsc` pass. **What to check:** tap the orb, then hold it: the menu goes and the orb moves with your finger; let go
  anywhere; reopen the app: it's still there. Tap the orb with the menu open: it closes. Slide off the orb onto Today:
  Today opens.
- **Published 2026-11-04** with 2026-11-02 in one update (group `cc4e7975-3050-4704-ae26-9df3bc78b0ec`).

## 2026-11-02

- **+ Schedule inside an idea** (founder: "the scheduling within the tasks menu is not usable … put a plus sign that
  says schedule, and let the user choose whether it's a daily thing or a repetitive thing or just a task thing, and
  what the time frames look like"). The Schedule tab had no way to add a time at all (only Remove, travel and the
  calendar). Now a **+ Schedule** button at the top of the tab opens a form in place:
  - **How often:** One time · Every day · Certain days (M T W T F S S, tap to toggle).
  - **Day** (one time): Today / Tomorrow chips, or iOS's date picker.
  - **For how long** (repeats): Every week (no end), or For 1, 2 or 4 weeks (these become one date each, as Tell
    Budge does, since a weekly time has no end date in storage).
  - **Time:** All day, or From / To with iOS's own time pickers (±15 min steppers if Expo UI were missing). Moving
    From keeps the length.
  - It says what it will add ("Adds: Every day · 9–10am", or "8 times, starting …"), or why not (already gone, no
    days picked, end before start). **Add** puts the times on the idea in one step (**one Undo**), never a time the
    idea already has; the times then show in the tab's list (each with Remove), on Today and in the Calendar.
  - No storage change: it uses the store's existing, tested add-times path (`applyPlan`, the one Tell Budge uses).
    No new UI-thread code; the time pickers are the same Expo UI pickers notes already use.
  - Files: rules `src/logic/folder/addTime.ts` (+ 8 tests), form `src/folder/AddTime.tsx`, tab `src/folder/SchedulePart.tsx`.
  - What's new 0.12.14. 719 tests, `tsc`, iOS export pass.
  - **What to check on the phone:** (1) open an idea → Schedule → + Schedule: the form opens in the tab;
    (2) One time, Tomorrow, 9:00–10:00 → Add: "Scheduled · Undo", it's in the list and tomorrow on Today;
    (3) Every day, all day → Add: "Every day" in the list; (4) Certain days Mon/Wed/Fri, For 2 weeks → Add: six
    dates; Undo removes all six at once; (5) set To before From: Add is greyed with the reason; (6) the pickers fit
    the narrow page and the keyboard never covers the form.

## 2026-11-01 (still crashing on open: safety net, error capture)

- **Still crashing after 0.12.12** (founder: "when I tap it, the app will load up, and as soon as it loads up fully
  … it just quits"). Without a crash log, 0.12.13 removes the last new risk and adds a way to see the next one:
  - **Home's outline worklet is back to exactly 0.12.10's** (byte-for-byte; 0.12.11 had restructured it — default
    shape object, a worklet calling another). The card's bigger shape and the lip are now plain JS-only functions
    (`shapedFolderPath`, `folderTabPath`); a test pins the button shape to draw exactly `folderPath`.
  - **Crash-loop breaker:** a launch that didn't run 15 s last time (kv `launch.state` still `starting`) doesn't
    reopen the last open folder or tab — it opens on Home and says so.
  - **Errors are kept and shown:** a JavaScript error that would close the app is written to kv `crash.last` first
    and shown on the next launch (with Send, via the share sheet); a drawing error shows a "Budge hit a problem"
    screen with the error (selectable), Send and Try again, instead of quitting (`ErrorBoundary` in `app/_layout.tsx`).
    A native crash can't be caught this way: then the phone's own crash report is needed.
  - 711 tests, `tsc`, iOS export pass.

## 2026-11-01 (fix: 0.12.11 didn't open)

- **0.12.11 stopped the app opening** (founder: "the application is not opening"). First, the last good update
  (0.12.10, group `53a17a21`) was republished at once (group `d42ab44c`) so the phone could open again.
  - **Likely cause:** the card followed the keyboard with Reanimated's `useAnimatedKeyboard` (deprecated in
    Reanimated 4) — the one new native-level call in 0.12.11 — and the app reopens the last open idea at launch, so
    the card (and that call) ran on every open. No crash log was available here, so this couldn't be proven.
  - **Fix (0.12.12), removing every new risk rather than betting on one:** the card follows the keyboard with React
    Native's own `keyboardWillShow` / `keyboardWillHide` events (the keyboard's own timing); the lit lip on Home's
    folders is drawn plainly instead of on the UI thread (at the width the card settles to). Nothing in 0.12.12
    runs natively that 0.12.10 didn't. The folder look, white glow and keyboard lift from 0.12.11 stay.
  - Lesson kept: anything new that runs on the UI thread or through a native API at launch gets the extra
    question "what if this throws?" before it ships.
  - 710 tests, `tsc`, iOS export pass. **What to check:** the app opens (twice if the first open is still the old
    one); hold the orb: the card is a folder and rises with the keyboard.

## 2026-11-01 (the open card is a folder; keyboard; lit lips)

- **The open idea card looks like a folder** (founder: "give it that same outline as the folders… like we're opening
  up a new folder… a white color… bright white, with some glow… the top left lip… a gradual shadow that lights up
  as it gets to the tip"). The card (`src/folder/Card.tsx`) is drawn as the folder shape — the same outline as
  Home's folder buttons, in bigger proportions (`CARD_SHAPE`: a 22 pt tab, rounder corners) — set 8 pt in from the
  screen's sides so it shows all round. Its outline is the idea's **urgency color**, or **bright white** before it
  has one (a new idea), with a **soft glow** (three wider, fainter strokes under the fill, so it only shows outside;
  `src/folder/FolderOutline.tsx`). The **lip** (tab) has a gradient: a shadow at its foot lighting up toward the
  tip — on the card and on every folder on Home (`folderTabPath` in `src/logic/folder/shape.ts`, + tests).
- **The keyboard no longer covers the card**: the card rises with the keyboard (Reanimated's keyboard height, on the
  UI thread) as far as it can while its top stays clear of the status bar; anything still under the keyboard scrolls
  into view; "Swipe down to close" fades while it's lifted.
- What's new **0.12.11**. 710 tests, `tsc`, iOS export pass.
  - **What to check on the phone:** (1) hold the orb: the card rises as a folder — tab on the top left, white
    glowing outline; the keyboard comes up and the card rises with it, title and tabs in view; (2) set an urgency:
    the outline turns that color; (3) Home's folders: the tab is darker at its foot and lit at its tip; (4) a note's
    options fan inside the card still opens where you hold.

## 2026-11-01 (a new idea is the folder card)

- **Capture keeps the brand: a new idea opens as the folder card itself** (founder: "have like a folder just pop
  up… the name at the top, the fan button top right, the four buttons on the left side… maintain brand integrity").
  Holding the orb (or + Idea, a Space chip the orb is dropped on, an empty calendar slot, a shared thought) now makes
  the idea at once and opens it in the same card every idea uses — outline, title, the Habit / Task fan button, and
  the Urgency · Spaces · Schedule · Notes rail. The separate sheet from earlier today is gone.
  - The card's screen became a component (`src/folder/FolderCardView.tsx`; `app/folder/[id].tsx` is now a thin
    route). With `fresh` (Capture): the title asks "What's on your mind?"; finishing the title reads "tomorrow 5pm"
    and "@Gym" out of the words into the idea's time and Spaces ("Got it: tomorrow 5:00 PM · Gym"), as Capture
    always did (a time it already has stays); templates show while it's empty (tap one: that template's idea
    replaces the blank one).
  - Closed untouched it leaves no trace — the folder card's blank rule, now ignoring the Space and time a fresh idea
    arrived with, so an empty capture from inside a Space or a calendar slot still goes.
  - `app/capture.tsx` makes the idea (with its Space, calendar time, or shared thought) and shows the card; its route
    is presented like the folder card (transparent modal).
- What's new **0.12.10**. 708 tests, `tsc`, iOS export pass.
  - **What to check on the phone:** (1) hold the orb: a folder card rises — title focused, Habit/Task at top right,
    the four tabs down the left; (2) type "call mom tomorrow 5pm @Home", tap Done: a "Got it" note, Schedule and
    Spaces filled, the words gone from the title; (3) set urgency and a note in the tabs, close: it's on Home;
    (4) hold the orb and close without typing: nothing left behind (also from inside a Space, and from a calendar
    slot); (5) with nothing typed, tap a template: that idea opens instead.

## 2026-11-01 (Capture is the full idea logger)

- **Hold the orb → the full menu** (founder: "not only put in the title, but the urgency, the scheduling, if it needs
  to go into a space, notes… the full menu… sturdy"). Capture (`app/capture.tsx`) now has, under the title:
  **Urgency** (Nudge … Judge chips, tap again to clear), **When** (what Budge understood from the title, or Today /
  Tomorrow / Pick a time with iOS's date-and-time picker, and Clear; a time picked here wins until a different date
  is typed in the title), **Spaces** (tap to add or take off; "@Gym" in the title counts and is taken out of the
  words), **Habit or task**, and **Notes** (one per line). Templates still show while nothing is typed. The sheet
  opens taller (0.85) and scrolls clear of the keyboard. The title, notes and the sheet's choices are all drafts, so
  nothing is lost if the sheet is swiped away; Save makes everything in **one step, one Undo**, clearing the drafts
  in the same write.
  - Store: `captureFolder` takes `gravity`, `kind`, `notes` and several draft keys; Spaces that are gone, an
    unknown urgency or kind are left out (+ tests in `store2.test.ts`). The date/time picker moved out of
    `NoteRow.tsx` into `src/folder/SchedulePicker.tsx` (shared with notes). "@Space" stripping is
    `src/logic/capture/mentions.ts` (+ test).
  - Reviewed (code review, high): fixed the keyboard covering Notes, a picked time silently overriding a newly typed
    date, and the sheet's choices not being kept as drafts. Known, not fixed: Undo of "Caught a thought" doesn't
    bring the typed words back into Capture (it never did; now it's notes too).
- What's new **0.12.9**. 708 tests, `tsc`, iOS export pass.
  - **What to check on the phone:** (1) hold the orb: the tall sheet, keyboard on the title; (2) type "call mom
    tomorrow 5pm @Home": When shows it "from what you wrote", Home is lit under Spaces; (3) pick Judge, Task, add two
    notes, Save: open the idea — all there; Undo removes it in one go; (4) Pick a time: iOS's picker, Set; then
    type a different date: the typed one takes over; (5) swipe the sheet away midway and reopen: everything's kept.

## 2026-10-26 (your own order; Ideas header; Spaces as planets)

- **Your own order within an urgency** (founder: dragging ≡ in tuck mode "just went back to where it was"; move
  ideas up and down within their urgency — first, last or between — but never across urgencies). Cause: a drag
  only knew two places, the Pinned section and the Space chips; anywhere else was "nowhere", and unpinned ideas had
  no order of their own (always urgency, then last touched). Now:
  - Drag by **≡** (Select or tuck mode) to any place **within the idea's urgency**; an accent line shows where it
    lands. Dropped among another urgency (a Nudge by the Judges), it goes back where it belongs. One Undo ("Moved").
  - The order is **this phone's view** (kv `home.order`, like Tucked away): within an urgency, ideas you haven't
    placed (new ones) come first, last touched on top; placed ones follow in your order. Applies in Home's Urgency
    order (the default); in Recent / Created / A–Z a drop says "Your own order is kept in Urgency order".
  - Files: `src/logic/board/homeOrder.ts` (+ test), `src/logic/board/order.ts` (+ test), `src/data/store.ts`
    `setHomeOrder` (+ test), `app/(tabs)/index.tsx`.
- **Home is "Ideas"**, centered (founder). The mic and the filter stay top right; **Select is now a checkmark-circle
  icon** (the word took the room a centered title needs; "Done" still reads as a word while selecting). A Space,
  when chosen, still titles the page. `Screen` gained `centerTitle` (title padded by the right side's width on both
  sides so it's truly centered; shrinks to fit a long Space name).
- **Spaces feel like space** (founder: "give off a space type feel… let's figure that out"): each Space chip is a
  small **planet** in its color (lit from the upper left, soft halo; a Space's symbol glows the same way), the
  chosen one has a **moon in orbit** (like the orb's dots), a faint **starfield** twinkles behind the row, and All
  is the galaxy (sparkles). Reduce Motion: stars still, moon resting. File: `src/board/SpaceBar.tsx`.
- What's new **0.12.8**. 705 tests, `tsc`, iOS export pass.
  - **What to check on the phone:** (1) Select (✓ icon) or tuck mode: drag an idea's ≡ up or down inside its
    urgency — a line shows the spot, it stays where dropped, Undo puts it back; (2) drag it into another urgency:
    it goes back; (3) "Ideas" centered at the top, mic / filter / ✓ at the right; (4) Spaces are planets with a
    halo, the chosen one has a moon going round, faint stars twinkle between chips; (5) dragging an idea onto a
    Space or into Pinned still works.

## 2026-10-26 (the opening; no blank sheet; smoother tuck mode)

- **The blank "menu" on every fresh open was the What's new sheet** (founder: "anytime I open it fresh, it opens up
  an empty menu"; confirmed: a sheet from the bottom). It opened by itself on the first launch after each update —
  tonight, nearly every launch — and drew blank. Why it drew blank couldn't be confirmed without a device, so the
  automatic sheet is gone (route `app/whats-new.tsx` removed): after the opening, a toast says "Budge updated to
  0.12.7" with **What's new**, which opens Settings (the list is there).
- **The opening** (founder: 3–5 s, the Budge symbol centered on the teal blanket waving as if in the wind, then the
  background fades and the orb falls into place). Every cold launch: the blanket rises out of the splash ground —
  seven folds of Budge's teal, each edge a wave redrawn on the UI thread every frame (`blanketPath`, a worklet;
  calmer on the left, billowing to the right, a slow gust over it all) — with the orb big in the middle, its B
  white. At 3.2 s (`INTRO_MS`; never before the first screen has drawn) the blanket fades over 520 ms; 220 ms in,
  the orb falls to its place (accelerating, shrinking, the B turning teal) and lands with a small squash and a
  tick. **A tap anywhere (or on the orb) skips it.** Nothing opens over it: the last tab is restored underneath;
  onboarding, the folder that was open and the update note wait until it ends. Reduce Motion: 1.2 s, the blanket
  still, a crossfade. Files: `src/logic/app/opening.ts` (+ test), `src/orb/Blanket.tsx`, `src/orb/OrbLayer.tsx`,
  `src/orb/Orb.tsx`, `app/_layout.tsx`.
  - Slip caught and undone before committing: the new timing file was first written over the existing
    `src/logic/app/intro.ts` (the onboarding introduction's steps); both it and its test were restored from git
    unchanged and the new code lives in `opening.ts`.
- **Smoother tuck mode** (founder: "could use a little smoothing out"): cards narrow and widen on an eased 380 ms
  glide (`NARROW_MS`, standard ease) instead of a stiff spring; the dock leaps less (12 pt), lands softer (damping
  16), squashes less (0.95), sways less (6°, damping 11), and sinks a touch slower.
- What's new **0.12.7**. 697 tests, `tsc`, iOS export pass; `blanketPath` and `folderPath` confirmed compiled as
  worklets.
  - **What to check on the phone:** (1) fully close Budge and open it: teal blanket rippling, orb big in the middle
    with a white B, for about 3 seconds; (2) the blanket fades, the orb drops to the bottom, a little squash and a
    tick; (3) a moment later the "Budge updated to 0.12.7 · What's new" note (only once per update) — no blank
    sheet; (4) open again and tap during the opening: it skips; (5) tuck mode: cards glide, boxes rise more gently.

## 2026-10-26 (tuck mode, redesigned)

- **Tuck mode grows out of Home** (founder: keep the interface as it is; ideas narrow from the right so the three
  lines sit centered between the idea and the phone's edge, smoothly; Cancel and Tuck as two boxes that come up
  from the bottom "like jumping out of the water onto a dock", land, and stand up straight).
  - **Home stays put:** the header keeps its filter and Select (Select turns tuck mode into Select, keeping what's
    marked), Ways to start and tips stay. Nothing jumps.
  - **Cards narrow** by `SELECT_INSET` (24 pt) from the right on the snappy spring; the folder outline is redrawn on
    the UI thread each frame (`folderPath` is now a worklet) and the text reflows, while the card keeps its full
    width so it's measured once. The **≡** fades in, centered in the 44 pt gutter between card and phone edge
    (it sits in the page margin and still takes touches: Fabric hit-tests overflowing children). Leaving, cards
    widen back and the ≡ fades out. Same for Select. Reduce Motion: a crossfade-length ease.
  - **One card component in both modes** (`CardTouch`), so cards aren't remounted (no outline flicker) as modes
    change: a tap opens (or, in Select / tuck mode, marks, with the select tick); the hold is off in Select (Home's
    sweep owns hold-and-drag; a mark is a tap under its 300 ms).
  - **The dock** (`src/board/TuckDock.tsx`): **Cancel** and **Tuck** (Tuck 3 when several) rise from 140 pt below,
    leap 16 pt past their place, land on a bouncy spring with a small squash from the bottom edge, and sway
    upright from a 9° outward tilt; Tuck follows Cancel by 70 ms, a light tick as each lands. They sink back on
    Cancel / Tuck. Motion constants: `DOCK` in `src/design/motion.ts`, the one documented exception to "two springs"
    (+ test). Reduce Motion: fade in place.
  - Files: `src/board/FolderCard.tsx`, `src/board/TuckDock.tsx`, `src/logic/folder/shape.ts`, `src/design/motion.ts`
    (+ test), `app/(tabs)/index.tsx`, `src/strings.ts`. What's new **0.12.6**. 694 tests, `tsc`, iOS export pass;
    confirmed `folderPath` compiles as a worklet. Not runnable here (no simulator), so the phone is the check.
  - **What to check on the phone** (What's new should say 0.12.6): (1) hold an idea → Tuck away: ideas glide
    narrower, ≡ fades in centered in the gap; (2) Cancel and Tuck leap up, land with a little squash, sway
    upright, two light ticks; (3) tap ideas: they fill with color, Tuck shows the count; (4) Tuck: boxes sink, ideas
    widen back, Undo works; (5) Cancel: same, nothing tucked; (6) drag ≡ on a pinned idea still moves it; (7) the
    folder outline never flickers or goes jagged while narrowing; (8) a quick tap on an idea outside tuck mode
    still opens it, and holding never does.

## 2026-10-26 (fix, second try: hold opened the idea)

- **Fix, properly this time: holding an idea (then Tuck away) opened the idea** (founder: "still doing the same
  thing… make sure it's right"). The first fix (`0fce8e1`, guards on the React Native Pressable) did not cure it.
  **Root cause:** the card listened to the same touch through two systems — a React Native `Pressable` opened the
  idea, a gesture-handler pan ran the hold — and whether a hold also counted as a press depended on how iOS settled
  the two. Gesture-handler is meant to cancel React Native's touch when the hold starts, but on the phone it
  evidently didn't, and the exact reason couldn't be confirmed without a simulator; guards on the Pressable
  depended on the same uncertain hand-off. So the fix removes the hand-off instead of guarding it.
  **Fix:** one system owns the card. The Pressable is gone; the card is `Gesture.Exclusive(hold, tap)` (both
  gesture-handler): the tap only counts if the hold never started (lifted before 350 ms, moved under 10 pt), so a
  hold can't open the idea at all. Second layer: Home refuses to open any idea while a fan is up (`fanUp`, set as
  the hold opens a fan and cleared only when the newest fan has tucked in; each fan is numbered as it starts, so an
  older one closing can't clear it). Press-in look (scale/fade) kept; VoiceOver activate still opens.
  Verified against gesture-handler 2.32's iOS source (pan fails if moved >10 pt before 350 ms; its failure test
  only runs before it starts). Not testable here (no Xcode/simulator on this Mac), so the phone check below is the
  proof. Files: `src/board/FolderCard.tsx`, `app/(tabs)/index.tsx`. What's new **0.12.5** (Settings → What's new
  shows it: that's how to know the phone has this update).
  - **What to check on the phone:** first, Settings → What's new says 0.12.5 (if not, close Budge fully and open
    it again). Then (1) hold an idea, lift without moving: the fan stays, nothing opens; (2) tap Tuck away: tuck
    mode, nothing opens; (3) hold, slide to Tuck away, let go: same; (4) a quick tap opens an idea; (5) scrolling
    over ideas scrolls and opens nothing.

## 2026-10-26 (fix: hold opened the idea)

- **Fix: holding an idea also opened it** (founder: "when I click tuck away, it opens the idea itself"). Cause: the
  hold became a gesture-handler pan (slide to choose, 0.12.2), and the card's `onLongPress` was removed with it; on
  iOS the pan starting didn't cancel the card's own tap, so the finger letting go after the hold also counted as a
  tap and opened the idea under the fan. Now the card remembers the hold (`held`, reset as each touch begins) and
  ignores that tap, and a no-op `onLongPress` (350 ms) is back as a second guard. The card opens with
  `router.push` (same route as before) instead of `<Link>`, so the guard can sit in front of it.
  File: `src/board/FolderCard.tsx`. 693 tests, `tsc`, iOS export pass.
  - **What to check on the phone:** hold an idea and let go without moving: the fan stays, the idea doesn't open;
    hold, slide to Tuck away, let go: tuck mode, no idea opens; a plain tap still opens an idea.

## 2026-10-26 (tuck mode)

- **Tuck mode** (founder: from the fan, go into a mode where tapped ideas turn a color, then a Tuck away button).
  Hold an idea → **Tuck away** no longer tucks at once: it enters tuck mode with that idea marked. Tap other ideas to
  mark or unmark them (or hold and drag to sweep, as in Select); the bar at the bottom reads "2 to tuck away" with
  **Cancel** and a filled **Tuck away** button; the top-right button reads Cancel. One Undo for the lot
  ("Tucked away 2 · Undo"). Bring back on a tucked idea is still immediate.
  - Marked cards (tuck mode and Select) now **fill with the accent** (22% over the card), not just an outline and
    check, so what you've tapped is plain at a glance.
  - Select's bar gained **Tuck** (Tuck · Pin · Spaces · Delete); its buttons sit a little tighter so all fit on a
    390 pt phone.
  - Files: `app/(tabs)/index.tsx`, `src/board/FolderCard.tsx`, `src/strings.ts`. What's new 0.12.4. 693 tests, `tsc`,
    iOS export pass.
  - **What to check on the phone:** (1) hold an idea → Tuck away: it fills with color, the bar says "1 to tuck
    away"; (2) tap two more: they fill; tap one again: it clears; (3) Tuck away: all leave Home, Undo brings all
    back; (4) Cancel (bar or top right): nothing tucked; (5) Select's bar fits on one line with Tuck in it.

## 2026-10-26 (Tucked away)

- **Tucked away** (founder: a hidden place, separate from Spaces, for constants like work that don't need to sit on
  Home; in the hold fan). Hold an idea on Home → **Tuck away** (first in the fan; Open left the fan since a tap
  opens). It leaves Home's board but isn't finished or deleted: it keeps its schedule and still shows on Today, the
  Calendar, search and Tell Budge. A quiet **TUCKED AWAY · n ▸** row above Completed opens the list; hold one there
  → **Bring back**. "Tucked away · Undo" / "Back on Home · Undo". Scoped by the chosen Space and urgency filter like
  the board.
  - Tucking is **this phone's own view** (kv `home.tucked`, a list of idea ids; travels in exports, never synced),
    so tucking a shared idea never hides it from anyone else, and no server change was needed (ships over the air).
    Founder chose the name "Tucked away" and the row at the bottom of Home.
  - Files: `src/logic/board/tucked.ts` (+ test), `src/logic/board/order.ts` (`homeSections` skips tucked,
    `tuckedFolders`; + test), `src/data/store.ts` `setTucked` (one Undo; + test in `store11.test.ts`),
    `src/logic/board/ideaFan.ts` (+ test), `app/(tabs)/index.tsx`, `src/strings.ts`. What's new 0.12.3.
  - **What to check on the phone:** (1) hold your work idea → Tuck away: it leaves Home, Undo brings it back;
    (2) it still shows on Today / the Calendar when scheduled; (3) tap TUCKED AWAY at the bottom: it opens, tap the
    idea to open it; (4) hold it there → Bring back: it's on Home again; (5) choose a Space: the row counts only that
    Space's tucked ideas.

## 2026-10-26 (later)

- **Merged `fan-idea` into `main`** (founder: "Gooooooo"). The 2026-10-24 orb fan (Home · Today · + Idea · Calendar ·
  Settings; mic on Home) had been published from `fan-idea` only, so the update below, published from `main`,
  briefly took it off the phone. The merge brings it back. Code merged cleanly (`src/orb/OrbFan.tsx` combined the
  orb menu and the soft cloud on its own); What's new and this log conflicted as text, and both sides were kept.
  Published again from `main` with everything.
- **Urgency in the idea fan, slide-to-choose, and a soft cloud under every fan** (founder: put urgency in the hold
  fan as a second layer; hold, drag onto an option, let go; white fan text was hard to read on some screens).
  - **Hold an idea on Home → Open · Pin · Done · Urgency · Spaces · Delete.** Six options now, so the fan sits
    farther out (`fanRadius`, 96 pt) and names never touch. Urgency wears the idea's urgency color.
  - **Slide to choose:** keep the finger down after the hold, slide onto an option (it glows, with a tick), let go to
    choose it. Letting go where you held keeps the fan open to tap; letting go elsewhere, off every option, closes
    it. The hold is now a gesture-handler pan that starts after 350 ms, so a tap still opens the idea and a quick
    swipe still scrolls.
  - **Second layer:** choosing Urgency (by sliding or tapping) swaps the fan for Nudge · Mudge · Budge · Hudge ·
    Judge in their colors (the current one checked), plus Clear when one is set. Shows "Urgency: Judge · Undo".
    Any fan option can now `open` a second ring (`NoteFan` `ringFor`); this is the standing pattern for nested
    choices.
  - **Soft cloud under fan options** (`src/ui/FanCloud.tsx`): a feathered radial cloud of the screen's ground color
    under each option's icon and name, on the orb fan, the idea/note fan, and the Habit/Task fan. Orb fan names are
    now full ink (white in dark) instead of the softer gray. It uses the theme's ground color rather than sampling
    what's under it: a true blur would need a native module (a new build), and this can go out over the air.
  - Files: `src/logic/board/ideaFan.ts` (+ tests), `src/logic/folder/notesView.ts` (+ test), `src/folder/NoteFan.tsx`,
    `src/board/FolderCard.tsx`, `app/(tabs)/index.tsx`, `src/orb/OrbFan.tsx`, `src/folder/KindFan.tsx`,
    `src/ui/FanCloud.tsx`, `src/strings.ts`. What's new 0.12.2. 687 tests, `tsc`, iOS export pass (`expo-doctor`'s
    one failure, packages behind SDK, predates this).
  - **Published to the phone** together with the 2026-10-26 "finish an idea" fix (EAS update, preview channel).
  - **What to check on the phone:** (1) hold an idea, slide to Done, let go: it finishes; (2) hold, slide to Urgency,
    let go: the second fan opens, tap Judge: the card turns red, Undo works; (3) hold and lift without moving: the
    fan stays, tap works; (4) open the orb fan over a colorful Home: names are readable; (5) a quick tap still opens
    an idea and scrolling still scrolls.

## 2026-10-26

- **Fix: you can finish an idea again** (founder: "I'm trying to check off an idea and I can't"). Cause: Home had
  **no swipe-to-done at all** (the handoff said "swipe right on Home", but it was never built), so the only way was
  iOS's hold menu on a card, which wasn't showing up. Now:
  - **Hold an idea on Home → its options fan out like the orb**: Open · Pin · **Done** (middle, top) · Spaces ·
    Delete. A finished idea offers Not done instead. Tap anywhere else to close it. Done glows the orb and shows
    "Marked done · Undo". VoiceOver: Done and Pin are actions on the card, and "Idea options" opens the fan.
    Files: `src/logic/board/ideaFan.ts` (+ test), `src/board/FolderCard.tsx`, `app/(tabs)/index.tsx`; the fan itself is
    the notes fan (`src/folder/NoteFan.tsx`, now takes what VoiceOver announces).
  - **Inside an idea, the Habit / Task / Not set button has Done** as its last choice (Not done on a finished idea).
    Done closes the card, then finishes the idea, with Undo on Home. With four choices the fan sits a little further
    out so they don't touch. Files: `src/folder/KindFan.tsx`, `app/folder/[id].tsx`.
  - What's new 0.12.1. 683 tests, `tsc`, iOS export pass. **Not published to the phone yet**: this cloud session has
    no EAS login (see "Waiting on you").
  - **What to check on the phone:** (1) hold an idea on Home: a haptic, five options spring out from your finger and
    stay on screen near the edges and above the orb; (2) Done: the idea moves to Completed, orb glows, Undo brings it
    back; (3) tap away: the fan closes and nothing else happens; (4) a plain tap still opens the idea, and scrolling
    Home doesn't open the fan; (5) in an idea, tap the Habit/Task button: Habit, Task, (Clear), Done — Done closes the
    card and finishes it; (6) open a finished idea from Completed: the button offers Not done.
  - Note: `fan-idea` (the orb fan, on the Mac only) also edits `app/(tabs)/index.tsx`; merging it after this may need
    a small conflict fix there.
## 2026-10-24

- **The orb's fan is Home · Today · + Idea · Calendar · Settings** (founder). **+ Idea** sits in the middle and starts a
  new idea log (Capture); Spaces left the fan — pick, add and manage them on Home's Space bar (tap to switch, hold to
  manage, + to add). Home's top-right Tell Budge button is a **mic** again (the + now means "new idea"). Files:
  `src/logic/orb/menu.ts`, `src/orb/OrbFan.tsx`, `app/(tabs)/index.tsx`; What's new line. Phone check: tap the orb —
  five entries, + in the middle; + opens a new idea; slide off the orb onto + and let go — same; the mic on Home opens
  Tell Budge. Branch `fan-idea`, merged into `main` 2026-10-26. Published 2026-10-24 (EAS Update group
  `e09998e6-a128-41d7-b237-c43eebd6969f`, commit `425b690`).

## 2026-10-23

- **Merged and pushed to `main`** (founder: "merge and push"). Everything from `feat/import-budge1` is now on `main`
  and `phase-8` on GitHub (`1a47f1f`). Before merging, GitHub had moved: `phase-8` had a Phase 8 phone-check doc
  (`db441a5`) and `main` had another session's **Tell Budge is a conversation** (`c6264d4`, `a890185`); both were
  merged in (one small conflict in What's new — both lines kept), then 680 tests, `tsc` and the iOS export passed.
  **Tell Budge's chat published to your phone** 2026-10-23 (EAS Update group `59559a85-0306-4884-9fc4-9efeadc539a1`,
  commit `670206a`): tap + at the top of Home to open the chat; the mic is in the message box.

- **Fix: adding a note is one motion and never loses what you typed** (founder: a note typed in Designers table
  didn't show). Cause: the only way to add was the keyboard's ✓; tapping away or closing the folder left the text as a
  hidden draft in the box. Now: a ✓ in the box (as soon as you type) and a bar just above the keyboard with ✓ and
  Subtask; ✓ (any of them) adds and keeps the box ready for the next; tapping away, opening a note's options, switching
  tabs or closing the folder adds what you typed too, with "Added your note · Undo"; blank text is never a note and a
  double tap adds one note. The new note shows right under the box — the page scrolls to it and it glows for about a
  second. Rules and tests: `src/logic/folder/addNote.ts`. Phone checks: type a note and tap ✓ (box stays ready, note
  glows under it); type one and tap away / close the folder (it's added, with Undo); add three quickly; on a small
  screen the box and the new note stay visible above the keyboard. Commit `513f8fb`, published 2026-10-23 (EAS Update
  group `93de0cc7-2320-4e2e-9036-8811af260fb8`).

- **Notes as messages** (spec `docs/superpowers/specs/2026-10-23-notes-as-messages.md`, plan
  `docs/superpowers/plans/2026-10-23-notes-as-messages.md`; commits `8d69e8d`, `6f880d1`, `c087d8f`, `cac68ee`,
  `975c3b8`, `a23a781`). Independent final review: ready. **Published to your phone** 2026-10-23 (EAS Update group
  `b90b3ff1-d71f-492e-a8f5-9d345df8d80c`, commit `a23a781`) — open the app twice. If you share a Space with someone,
  have them open the app too, so both phones agree on subtask times.
  - **What changed.** Every note is its own message block with its date and time under it. The add box and Subtask
    toggle are on top. Pinned notes come first (hold one and drag to reorder them); everything else is newest first.
    Tap or hold a note and its options fan out like the orb: Pin, Subtask/Note, Schedule, Edit, Delete. Tapping
    anywhere else closes the fan and does nothing more. A subtask can be scheduled (date + time, or all day); it then
    shows on Today, the Calendar and the Schedule tab under its own text, with the folder's title beside it.
  - **Under the hood.** Storage 8 (`schedules.block_id`); the Supabase column was applied 2026-10-23. `@expo/ui` is
    pinned at 57.0.22 (already in the build, so this ships over the air; `expo-doctor` now also lists it in its
    patch-version check, which is expected).
  - Fan backstops: it always closes; VoiceOver escape closes just the fan.
  - **Question for you.** Should Home keep showing each folder's latest note line? Notifications still use the
    folder's title for a subtask's time.
  - **What to check on the phone.**
    1. Tap a note: the fan springs out from your finger (icon and name, glow when pressed) and stays inside the card near every edge.
    2. With the fan open, tap empty space, another note, the add box, a tab, the title or the dim area, or try to scroll: the fan closes and nothing else happens.
    3. Hold an unpinned note still: haptic, and the fan opens while you hold.
    4. Hold a pinned note and let go: the fan opens. Hold and move: it lifts and follows; drop it between pinned notes and it lands there; Undo restores the order. The page doesn't scroll and the card doesn't close while dragging.
    5. A plain vertical swipe on a note scrolls the page; a downward swipe from a note at the top of the page still closes the card.
    6. Pin a note: it goes first under "Pinned", tinted, with a pin. Unpin: it returns among the rest by date.
    7. Subtask/Note toggles the checkbox; ticking it doesn't open the fan; a done subtask is struck through and faint.
    8. Schedule a subtask: the picker appears under it and fits the narrow page. Set: the chip shows the date and time, and it appears on Today, the Calendar and the Schedule tab. Reschedule starts at that time; Clear removes it; All day is date only.
    9. Edit: the text edits in place and saves as you type; Return or tapping away ends it.
    10. Delete: the note goes with an Undo toast; Undo brings it back with its schedule.
    11. VoiceOver: a note reads its text, Pinned/Subtask/Done, "Written…" and "Scheduled…"; double-tap opens the options; pinned notes offer Move up and Move down.
    12. Reduce Motion: the options fade in place and the lift is a crossfade.
    13. Switch tab or close the card with the fan open: the fan is gone.

- **Notes as messages, step 2: Today and the Calendar show a subtask's time by its text.** A subtask's time reads as
  the subtask's first line (the folder's title if it has no text), in the folder's urgency color; tapping still opens
  the folder and check-ins work as for any point. The folder's title sits beside it on Today and under it on tall
  Calendar blocks; the Schedule tab's list names the subtask too.
- **Notes as messages, step 1: a subtask can hold a time (storage only, nothing on screen yet).** Storage 8 adds
  `schedules.block_id`: a subtask's time is a one-time schedule of its folder pointing at it (an hour when it has a
  time). Making the subtask a plain note or deleting it takes the time off in the same Undo; ticking it doesn't. The
  folder's own times leave subtask times alone. `block_id` syncs with shared Spaces; the server needs
  `supabase/migrations/20261023000001_schedule_block.sql` applied before this update ships (Claude applies it).
- **Mockup: Notes as messages** (built — see above) — https://claude.ai/artifact/F4zLg3Veg9cd8MfJ2nznHB,
  Notes tab. Each note is its own soft block with its date and time always under it (bottom left, smaller); "+ Add
  note" and "☐ Subtask" on top; pinned notes first (hold one and drag to move it), the rest newest first; tap or hold a
  note and its options fan out like the orb (Pin, Subtask/Note, Schedule for subtasks, Edit, Delete); a subtask can be
  given a date and time, shown on it and marked in the Schedule calendar.

## 2026-10-21

- **Fix: "SWIPE DOWN TO CLOSE" sits just above the folder card again** (founder: it wasn't where it should be). It was
  placed as a percentage inside the card, which didn't land above it on the phone; it's now placed in points from the
  bottom of the screen (just above the card's top edge) and moves with the card when you swipe (`5a6d41e`). Published to the phone 2026-10-21 (EAS Update group
  `1047c851-4e4d-4802-b656-5478250646ca`).

- **The folder card, Notes and one urgency** (spec `docs/superpowers/specs/2026-10-20-folder-page-and-notes.md`, plan
  `docs/superpowers/plans/2026-10-20-folder-card-and-notes.md`; commits `4063ad2` Storage 7, `70627c1` sync, `24d4b37`
  logic, `d0f21d7` import, `fd8a30a` + `56ff187` the card, `3f1897c` Schedule calendar, `58f3233` + `83a997c` Notes,
  `8da0041` + `e905066` Home, `5524a14` + `915a9e0` final-review fixes). **Published to your phone** 2026-10-21 (EAS
  Update, channel `preview`, group `21231f14-75a8-4da8-a223-d72c3e22f076`, commit `915a9e0`) — open the preview build
  twice to get it. Independent final review done; its fixes (shared folders keep one urgency on every pull; undated
  notes say so when tapped; add-box text or a habit/task keeps an untitled folder; the Urgency filter matches by urgency)
  are in. The Supabase columns were applied first (2026-10-20).
  - **What changed.** Tapping a folder (on Home, Today, Calendar, Search, Capture, Tell, or on launch) opens it as a
    card over the screen it came from: the screen dims and the card rises to 70% of the screen, with faint "SWIPE DOWN
    TO CLOSE" lettering above it. Swipe it down (from its top, or from the page when it is scrolled to the top) or tap
    the dim area to close. The title is large and editable in place. Tabs down the left edge — Urgency, Spaces,
    Schedule, Notes — light up over about a second; Notes is open to start; tap the open tab for the overview (each
    part's value, "Save as template" and Delete folder, which needs a second tap within 3 s; Undo brings it back).
  - **Habit / task.** A button at the card's top right fans out Habit, Task (and Clear) like the orb. Tap to open, or
    press and slide onto a choice and let go. Every folder starts at "not set".
  - **Notes.** "Add note" on top with a Subtask switch (Return adds it and keeps the box ready; what you're typing
    survives closing the app). Notes are dated: pinned ones first under a pin heading, then the rest newest first under
    day headers. Tap a note to see when it was written (tap again to hide); hold it for a small menu — Make it a
    subtask / a note, Pin to top / Unpin, Edit, Delete (Undo brings it back), Cancel. Subtasks tick in place. Drag the
    ≡ to move a note within its group; the first move switches to "Your order", with a Newest first button to go back.
    Old headings show as bold notes. VoiceOver reads each note's time, and Move up / Move down on the ≡ reorder without
    dragging.
  - **Schedule** has a week/month calendar under the times: ‹ title › moves a week or a month, days the folder occurs
    on are filled in its urgency color with a dot, today is outlined (display only).
  - **Urgency is the only color.** Five chips, Judge first; tap the current one to clear it. A folder with a character
    color and no urgency got that urgency on update, and other colors went (older exports get the same on import).
    Home's menu "Color…" is now "Urgency…" (Nudge … Judge); an old saved color that isn't one of the five means no
    filter.
  - **Home's folder buttons.** Each card is drawn as a folder (tab on the top left) in its urgency color, washed 12%
    behind the title; no urgency draws in quiet gray. A habit or task shows its symbol; the line under the title is
    the newest note's first line, else the time, else "No notes yet".
  - **Storage 7.** One-time database upgrade: notes get made/edited dates and a pin (notes from before stay undated);
    folders get a kind (habit or task) and an own-order flag.
  - **Supabase.** Migration `20261020000003_notes_and_kind.sql` (`notes_and_kind`) was applied to project `budge-2` on
    2026-10-20 and the columns checked, so shared Spaces carry note dates and pins, a folder's kind and own-order flag
    (a row from an older phone still applies, with defaults).
  - **Review fixes (2026-10-21).** A shared folder no longer slips back to its old color on a pull: what arrives from
    the server keeps one urgency too (its urgency if set, else the one its character color stands for; violet goes).
    Tapping a note from before notes were dated shows "From before notes were dated" (VoiceOver says so too). An
    untitled folder holding only text in the Add note box, or only a habit/task, is no longer thrown away on close.
    Home's Urgency filter matches by urgency, not stored color. The calendar's ‹ › reach 46 pt to touch.
  - **Left out on purpose.** "+ Add a time" inside a folder (no in-folder scheduling exists yet). The icon picker (the
    habit/task icon replaces it), the slash menu, folds and the line tools are gone. The Completed / Close buttons are
    gone: complete a folder by swiping right on Home (or its menu), close the card by swiping down.
  - **Folders imported before this update don't have Habit/Task.** Re-import into a fresh install, or set it on each
    folder with the button at the card's top right.
  - **What to check on the phone.**
    1. Tap a folder on Home: Home dims, the card rises to about 70% with a soft spring, "SWIPE DOWN TO CLOSE" fades in,
       Notes is open with its tab lit.
    2. Close the card by dragging down on the title or grab bar, by dragging down on the page at the top, by a fling,
       and by tapping the dim area. A short drag springs back.
    3. Scrolling a long Notes list never closes the card, and neither does dragging ≡; a page scrolled a little and
       dragged back up to the top doesn't turn into a close.
    4. Tap each tab and watch the ~1 s light-up (icon glows, tab joins the page, others dim with a shade, Urgency tab
       in the urgency color with a dot). Tapping the lit tab shows the overview.
    5. Habit/task button: tap to fan out and pick, tap outside to tuck in; press and slide onto a choice and let go;
       the choices can be tapped where they sit over the page.
    6. Urgency: tap Judge and the Urgency tab, its dot and Home's color change; tap Judge again to clear; Undo from a
       shake.
    7. Overview: Delete folder once ("Tap again to delete" and a light buzz), wait 3 s and it resets; twice closes the
       card and Home shows "Deleted folder · Undo", which brings it back.
    8. Title: edit in place; a very long title wraps uncut; a new folder (orb or "Add a folder here") opens with the
       title focused and the keyboard up, and closing it empty removes it.
    9. Spaces: "+ Space" opens the Spaces sheet over the card and the chips update.
    10. Schedule: times, "For …", Remove (with Undo) and "Getting there" still work. Calendar: ‹ › move a week/month
        (VoiceOver announces the title); Week/Month shows 1 vs 6 rows; scheduled days (weekly and once) show fill and
        dot in the urgency color; today outlined; other-month days faded; Jan 31 → next month lands on Feb 28; a folder
        with no urgency uses the accent color.
    11. Open folders from Today, Calendar, Search, Capture and Tell, and relaunch with a folder open: each shows the
        card over the right screen. Hold a folder on Home: the preview shows the card flat, and the menu still works.
    12. Add note: type, Return, and the note appears at the top with the box still focused; with Subtask on it is added
        as a subtask. Text typed but not added survives killing and relaunching the app.
    13. Tap a note: its time shows (tap again hides; tapping another moves it). Hold ~0.5 s: haptic and menu — try each
        option, and Undo after Delete. Edit saves as you type, and the time later shows " · edited". Ticking a subtask
        works and doesn't open its time.
    14. Drag ≡ in Pinned and in the rest: the row lifts with a shadow and follows the finger; dropping reorders and
        switches to "Your order"; Newest first switches back; dragging ≡ downward with the page at the top neither
        closes the card nor scrolls the page; check the dropped row doesn't flicker as it settles.
    15. Home cards look like folders in all five urgencies and with none (gray), in light, dark and True black, with
        legible text; habit/task symbol; pinned, selected outline, drag handle, swipe-right done, hold menu and preview;
        a folder with only a schedule, and with nothing ("No notes yet"); Urgency… menu shows a check on the current
        one and clears; long titles wrap and the outline resizes.
    16. Reduce Motion: the card, tabs, fan and note lift/menu crossfade. VoiceOver: the dim area and grab bar read
        "Close folder" and the escape gesture closes; tabs read "Notes: 4 notes"; notes read with their time; day,
        Pinned and Your order are headings; ≡ offers Move up / Move down; "Note options" opens the menu; Delete asks
        for confirmation. Large Dynamic Type stays legible.
    17. Dark and True black: the scrim, tab shading, urgency chips and calendar contrast.

## 2026-10-20

- **Update published to your phone** (EAS Update, channel `preview`, update group
  `f0d8ce19-ce83-4a24-9d74-f6adebecbedc`, from commit `920a408`). Brings the installed preview build up to date:
  Settings without the Done button, Home most urgent first, the Budge 1 urgency repair, Import from Budge 1 with
  urgency. The folder page redesign is **not** in it yet — it's still the mockup, waiting on your OK of the spec.

- **Mockup: the folder card with side tabs** — `docs/mockups/folder-card-tabs.html`, published at
  https://claude.ai/artifact/F4zLg3Veg9cd8MfJ2nznHB. Tapping a folder rolls up a card (~70% of the screen) with binder
  tabs down the left edge: Urgency, Spaces, Habit · Task, Schedule, Notes; the tabs are icons that light up over
  about a second when tapped; faint "SWIPE DOWN TO CLOSE" lettering floats above the card (no pill), and swiping the
  card down closes it. No ✕ in the parts (tap the lit tab again to close it); part names slightly larger; Notes has
  an "Add a note" box on top and lists notes newest first; tabs round on their left edge and join the page on the right, like folder tabs; no line between tabs and page, and an open tab casts a slight shadow over the others for depth; no "Completed" at the top; the folder title is large and sits above the tabs; no Close button (swipe down, or tap outside the card); the Schedule tab has a Week and Month calendar with the week
  or month on top and arrows to move through it, the folder's days marked in its urgency color; hold a note to get "Make it a subtask?" (and back again); the notes box always says "Add note"; hold a note to pin it to the top (or make it a subtask); drag ≡ to reorder
  (switches to "Your order", with "Newest first" to go back); Habit or task is now a button at the card's top right
  (two circling arrows = habit, a check = task). Tapping it fans the choices out like the orb (30 ms apart, no bounce);
  every folder starts at "not set". The folder button: Claude's artifact-chip tile widened to hold the folder's info — a soft shade of the urgency color
  drawn with the folder icon's own look: a rounded outline in the full urgency color with a tab on the top left (its
  right side sloping down), a soft shade inside; no folder icon; title and latest note inside, plus the habit/task icon
  once set; the tabs stay neutral. The habit/task fan behaves like the orb's: icon and name, no
  circles, a soft glow under the finger; tap to open, or press and slide onto a choice and let go.
  For your OK before the spec is updated.

- **Research: shared Spaces in team workflows** — `docs/research/reports/Shared spaces in team workflows.md`. How
  shared Spaces can keep families, teams and companies on top of work together; 12 ranked things to build (owner
  "Anyone" + "I'll take it", two update lanes, private "new since you looked", invite/leave rules, quiet hours…) and a
  never-build list (per-person stats, read receipts, "last active", nag buttons). Next: a spec for you to approve.
- **Spec updated** (`ecbe5a5`): "Completed" instead of "Mark done"; a Delete folder button at the bottom that needs a
  double tap; Supabase change approved (founder) — it'll be applied as part of the build.

- **Spec written, waiting on your approval: the folder page, Notes, and one urgency** —
  `docs/superpowers/specs/2026-10-20-folder-page-and-notes.md`. Page order: top row, urgency, Spaces, habit/task,
  title, schedule, Notes, icon. Dated notes (tap to show the time, tap to hide), checklist steps inside Notes, urgency
  = the folder's only color. Nothing built yet. It also needs a small Supabase change (new columns) applied before it
  ships.

- **Research: captivating notes** — `docs/research/reports/Captivating notes in personal apps.md` (notes behind it in
  `docs/research/research_notes/`). How the best apps make leaving notes inviting, why it works, and 11 ranked
  recommendations for Budge 2's Notes. Feeds the folder page redesign (in design — nothing built yet).

All on `feat/import-budge1` unless noted. Tests: 599 passing; `tsc` clean; `expo export --platform ios` OK;
`expo-doctor`'s one failure (9 Expo packages a few patch versions behind SDK 57) predates this work.

- **Settings: Done button removed** (founder). The sheet keeps the grab bar and "Swipe down to close" at the top.
- **Updates over the air** (`d4951df`). `expo-updates` + EAS Update; each build profile has its own channel
  (`development` / `preview` / `production`), `runtimeVersion` follows the app version. Needs one new build (step 1).
- **Storage 6: Budge 1 folders get their urgency** (`732d3ec`). A one-time database upgrade: folders imported from
  Budge 1 (`b1:…`) with no urgency and one of the five character colors get Nudge 1 … Judge 5. Urgency you set, and
  folders made in Budge 2, are untouched.
- **Home: most urgent first by default** (`eba7296`). Judge → Nudge, no urgency last, ties by last touched; pins keep
  their order. Most recent / Newest made / A–Z still in Home's menu.
- **Import from Budge 1 sets urgency and color from the character name** (`01be0ed`, `eeae8d1`). Budge 1 stored
  colors as names (`hudge`), which Budge 2 couldn't show.
- **Settings: "Swipe down to close"** (`5b83148`).
- **Import from Budge 1** (spec `docs/superpowers/specs/2026-10-20-import-from-budge-1.md`, plan
  `docs/superpowers/plans/2026-10-20-import-from-budge-1.md`). Settings → Your data → Import from Budge 1 reads Budge 1's
  "Export my board" file and adds it alongside (never into shared Spaces), one Undo, no duplicates on re-import.
  Independent review done; phone checklist `docs/PHONE-CHECK-BUDGE1.md`. CLAUDE.md records the one-time read-only
  exception for Budge 1's export format.
- **OrbFan crash fixed** on `phase-8` (`e481522`): closing the orb menu called a JS function on the UI thread.
- **EAS**: `eas-cli` 25.2.0; development build installed on your iPhone (device registered, certificates and push key
  made).
