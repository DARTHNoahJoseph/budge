# What makes great apps great — the Budge 2 catalogue

Researched 2026-10-09 for Budge 2. Twelve apps, 25–40 standout strengths each. Every strength is
tagged with one of the ten **qualities** (below) and mapped to where it lands in Budge 2:

- **P1–P5** — the phase that builds it (see the spec, `docs/superpowers/specs/2026-10-09-budge-2-design.md`).
- **Later** — right for Budge 2, but needs something we don't have yet (a development build, the
  Apple Developer account, a backend, the founder's character art). Named so it isn't lost.
- **Rejected** — studied and deliberately not built, with the Budge rule it breaks.

Strengths repeat across apps on purpose: when four great apps converge on the same thing, that's
the strongest signal in the catalogue. The P5 quality audit walks every row of this file.

## The ten qualities

| Q | Quality | One-line test |
|---|---|---|
| Q1 | **Instant** | Every touch answers in < 100 ms; nothing waits on a network. |
| Q2 | **Touch is physical** | Things follow the finger, carry momentum, can be interrupted; haptics confirm. |
| Q3 | **Content first** | No chrome that isn't earning its place; type and space do the work. |
| Q4 | **Never lose anything** | Drafts survive crashes, everything can be undone, you return to where you were. |
| Q5 | **One way of doing things** | Learn a gesture once, it works everywhere. |
| Q6 | **Capture from anywhere** | One gesture from any screen and the thought is safe. |
| Q7 | **Value before asking** | You get something before the app asks you for anything. |
| Q8 | **Calm and respectful** | Few, meaningful touches; nothing interrupts; no guilt. |
| Q9 | **Personal and transparent** | It's shaped to you, and it shows why. |
| Q10 | **Works for everyone** | Dynamic Type, VoiceOver, Reduce Motion, dark mode, one hand. |

Rejection reasons cite Budge's rules (README → Rules the code has to keep): **scores** = "Nothing
scores the user"; **touches** = "No wasted touches"; **doubt** = "No copy implies doubt";
**chase** = Budge never tries to keep someone in the app longer (it exists to fight wasted time).

---

## 1. Apple — iOS and its own apps (35)

| # | Strength | Q | Budge 2 |
|---|---|---|---|
| 1 | Liquid Glass: controls float on a lensing layer above content, so content stays the hero | Q3 | P1 · tab bar and orb menu on `GlassView` (iOS 26; solid fallback below) |
| 2 | Tab bar is an inset capsule that shrinks as you scroll | Q3 | P1 · native tabs |
| 3 | Springs are the default motion: interruptible, velocity-preserving | Q2 | P1 · motion tokens are springs |
| 4 | Sheets with detents, a grabber, swipe to dismiss | Q2 | P2 · capture and folder sheets |
| 5 | Zoom transition from a card into its detail (iOS 18) | Q2 | P2 · folder opens from its card |
| 6 | Large titles collapse to inline as you scroll | Q3 | P2 · Home and Today headers |
| 7 | A small haptic vocabulary: selection, light/medium impact, success, warning | Q2 | P1 · `haptics` module with exactly these |
| 8 | SF Symbols that match text weight; symbol effects (bounce, replace) | Q3 | P1 · `expo-symbols` everywhere |
| 9 | Dynamic Type at every size; layouts reflow instead of truncating | Q10 | P1 · text system scales from the system setting |
| 10 | VoiceOver labels, hints and custom actions on everything | Q10 | P1 rule; P5 audit |
| 11 | Reduce Motion swaps movement for crossfades | Q10 | P1 · motion tokens read it |
| 12 | Dark mode uses elevated surfaces, not inverted colors | Q10 | P1 · color tokens for both |
| 13 | Long-press context menus with a live preview | Q5 | P2 · folder cards and points |
| 14 | Swipe actions on rows; a full swipe commits | Q2 | P3 · points |
| 15 | Undo everywhere (shake, three-finger swipe) | Q4 | P1 store; P2 undo toast |
| 16 | Edge swipe back on every pushed screen | Q5 | P1 · native stack |
| 17 | Pull down to search (Mail, Spotlight) | Q6 | P2 · pull down on Home |
| 18 | Primary actions within thumb reach at the bottom | Q10 | P1 layout rule |
| 19 | Widgets and Live Activities: the app at a glance | Q8 | Later · needs a development build |
| 20 | App Intents, Siri and Shortcuts | Q6 | Later · needs a development build |
| 21 | Reminders parses "tomorrow 5pm" as you type | Q6 | P2 · capture parses dates and times |
| 22 | Calendar: drag to create and resize, with haptic ticks | Q2 | P3 · Day view |
| 23 | Photos: one continuous pinch between year, month and day | Q2 | P3 · pinch Month ↔ Week ↔ Day |
| 24 | Notes opens instantly with the cursor ready; no Save button | Q1 | P2 · folder notes autosave |
| 25 | Health explains exactly where data lives; on-device by default | Q9 | P4 · "What Budge knows" page |
| 26 | Notification summaries and Focus are respected | Q8 | P4 · touches use passive/time-sensitive honestly |
| 27 | Permissions asked in context, after the reason is clear | Q7 | P4 |
| 28 | Settings are searchable, grouped, plain-spoken | Q3 | P4 |
| 29 | A consistent spacing grid and generous margins | Q3 | P1 · spacing tokens |
| 30 | Type tuned per size (tracking, optical size) | Q3 | P1 · type scale |
| 31 | Tap the active tab (or status bar) to scroll to top | Q5 | P2 |
| 32 | The keyboard never covers what you're typing; accessory bar above it | Q4 | P2 · capture and notes |
| 33 | The launch screen is the first frame, so launch feels instant | Q1 | P1 · ground color + orb |
| 34 | Fitness rings make progress visible at a glance | — | Rejected · scores |
| 35 | Sign in with Apple: one tap, private relay | Q7 | Later · backend phase |

## 2. X / Twitter (27)

| # | Strength | Q | Budge 2 |
|---|---|---|---|
| 1 | Pull-to-refresh (born in Tweetie): the action is part of the scroll | Q2 | P2 · adapted: the pull opens search (data is local, nothing to refresh) |
| 2 | The timeline remembers your position across launches | Q4 | P2 · state restoration per screen |
| 3 | "New posts" pill instead of shoving content under your thumb | Q4 | P3 · a new Update appears as a pill; no layout jump |
| 4 | Compose from anywhere with a floating button | Q6 | P2 · hold the orb, let go → capture |
| 5 | Drafts saved automatically and recoverable | Q4 | P2 · capture draft on every keystroke |
| 6 | Like answers instantly (optimistic), animation + haptic | Q1 | P1 · every write local and instant |
| 7 | Long-press an action for its variants (repost / quote) | Q5 | P2 · hold for options, everywhere |
| 8 | Threads visibly connect related posts | Q9 | P3 · a folder shows its scheduled points as one line |
| 9 | Media zooms from its thumbnail; swipe down dismisses | Q2 | P2 · folders |
| 10 | You control what you see (mute, block) | Q8 | P4 · per-anchor touch controls |
| 11 | Re-tap a tab to jump to top | Q5 | P2 |
| 12 | Reply composer keeps the original visible above it | Q4 | P2 · capture sheet over its context |
| 13 | Search shows recents and suggestions instantly | Q1 | P2 |
| 14 | Lists: curated sub-timelines | Q9 | P2 · Spaces |
| 15 | Pick-your-interests onboarding | Q7 | P4 · pick life areas, skippable |
| 16 | Haptic tick at the refresh threshold | Q2 | P2 · at the search threshold |
| 17 | "Lights out" true-black dark mode | Q10 | P4 · OLED black option |
| 18 | Alt-text prompts for images | Q10 | P5 audit |
| 19 | Undo window on send | Q4 | P2 · undo toast on every destructive action |
| 20 | Bookmarks: private keep-for-later | Q4 | P2 · pin a folder |
| 21 | The composer opens with the keyboard already up | Q1 | P2 |
| 22 | Inline media upload starts while you type | Q1 | P2 · parse and preview while typing |
| 23 | A single, recognizable accent color | Q3 | P1 · Budge teal only for action |
| 24 | Algorithmic infinite feed | — | Rejected · chase |
| 25 | Red unread badges | — | Rejected · touches |
| 26 | Public like / view counts | — | Rejected · scores |
| 27 | Engagement-bait notifications ("you're missing out") | — | Rejected · touches, doubt |

## 3. Facebook (26)

| # | Strength | Q | Budge 2 |
|---|---|---|---|
| 1 | Skeleton screens, never blank + spinner | Q1 | P1 rule · anything over 100 ms shows its shape, never a spinner |
| 2 | Reactions were chosen by studying real short comments | Q9 | P3 · check-in choices stay the real outcomes (Done / Not today / Tomorrow) |
| 3 | Reaction picker: hold, slide, items magnify under the finger | Q2 | P3 · the fan magnifies + ticks per choice |
| 4 | Posts queue offline and send later | Q4 | P1 · local-first, nothing needs a network |
| 5 | A comment draft is kept per post | Q4 | P2 · per-folder drafts |
| 6 | "On this day" memories | Q9 | P4 · the three-month reflection engine (before / after, no score) |
| 7 | "Why am I seeing this?" | Q9 | P3 · "Why this?" on every computed suggestion |
| 8 | Chat heads: a floating presence over everything | Q6 | P1 · the orb |
| 9 | Hermes + startup work to open fast on any phone | Q1 | P1 · startup budget |
| 10 | Facebook Lite: small, works on bad networks | Q1 | P1 · no network needed at all |
| 11 | Automatic alt text | Q10 | P5 audit |
| 12 | @-mention autocomplete | Q6 | P2 · "@Gym" in capture files it into a space |
| 13 | A subtle ring for unseen stories | Q8 | P3 · a quiet dot on unseen Updates, never a count |
| 14 | Birthday reminders at the right moment | Q8 | P4 · anchor model |
| 15 | Activity log: see everything you did | Q9 | P4 · "What Budge knows" |
| 16 | Download your information | Q9 | P4 · Export |
| 17 | Delete your account and data | Q9 | P4 · Delete everything |
| 18 | Colored backgrounds for short posts | Q3 | P2 · folder colors |
| 19 | App lock with Face ID (Messenger) | Q9 | P4 · optional |
| 20 | Choose "Most recent" over ranked | Q9 | P2 · Home sort: last touched / color / made |
| 21 | Prefetching the next items before you reach them | Q1 | P3 · tomorrow's plan computed ahead |
| 22 | Groups: shared spaces with others | Q9 | Later · backend (shared Spaces) |
| 23 | Infinite feed + re-engagement pushes | — | Rejected · chase, touches |
| 24 | Red notification jewel with counts | — | Rejected · touches |
| 25 | Public reaction counts | — | Rejected · scores |
| 26 | Engagement-ranked ordering | — | Rejected · chase (Budge orders by computed urgency) |

## 4. Instagram (27)

| # | Strength | Q | Budge 2 |
|---|---|---|---|
| 1 | Upload starts before you tap Share | Q1 | P2 · capture is parsed and staged while typing |
| 2 | Likes and comments appear before the server knows | Q1 | P1 |
| 3 | Double-tap to like, with a burst | Q2 | P3 · double-tap a point = Done, with undo |
| 4 | Stories: tap through, hold to pause | Q2 | P3 · Updates sheets tap through, hold to read |
| 5 | Progress segments across the top of stories | Q3 | P3 · on Updates sheets (position, not score) |
| 6 | Swipe down to dismiss anything full-screen | Q5 | P2 |
| 7 | The camera is one swipe away | Q6 | P2 · capture is one hold away |
| 8 | Close Friends: color says who it's for | Q9 | P2 · Space colors |
| 9 | A grid where every tile is the same shape | Q3 | P2 · folder cards share one geometry |
| 10 | Filters preview live as you slide | Q2 | P4 · Customize previews live |
| 11 | Edit sliders snap with a haptic at zero | Q2 | P4 · sliders have haptic detents |
| 12 | Sound off by default | Q8 | P4 · Budge 2 is silent by default |
| 13 | "You're all caught up" — the feed has an end | Q8 | P3 · Today ends: "That's the day." |
| 14 | Hide like counts | Q8 | P1 rule · nothing scores |
| 15 | Story drafts kept | Q4 | P2 |
| 16 | Long-press the profile tab to switch accounts | Q5 | P2 · long-press Home tab to switch Space |
| 17 | Tab icons fill when active; nothing else decorates the bar | Q3 | P1 |
| 18 | One type family, hierarchy by weight | Q3 | P1 |
| 19 | Dark mode tuned for photos | Q10 | P1 |
| 20 | Mentions autocomplete | Q6 | P2 (with Facebook #12) |
| 21 | Pin posts to the top | Q4 | P2 · pin folders |
| 22 | Images placeholder with their dominant color | Q1 | P2 · a folder card's color shows before its text |
| 23 | Gestures are discoverable by doing (swipe, hold) | Q5 | P2 · empty states teach the gesture |
| 24 | Accessibility: alt text, captions | Q10 | P5 audit |
| 25 | Reels: endless vertical feed | — | Rejected · chase |
| 26 | Explore: personalized discovery feed | — | Rejected · chase |
| 27 | Follower counts on profiles | — | Rejected · scores |

## 5. Things 3 (30)

| # | Strength | Q | Budge 2 |
|---|---|---|---|
| 1 | Magic Plus: drag the + to where the new item belongs | Q6 | P2 · drag Home's + onto a spot to place the new folder there |
| 2 | Quick Entry with natural-language dates | Q6 | P2 |
| 3 | "When": Today / This Evening / Someday, not just dates | Q9 | P3 · Morning / Afternoon / Evening on Today |
| 4 | This Evening section | Q9 | P3 |
| 5 | Upcoming merges what's scheduled into one timeline | Q3 | P3 · Week view |
| 6 | Headings inside projects | Q3 | P2 · folder sections |
| 7 | Checklists inside a to-do | Q3 | P2 · checklist blocks |
| 8 | A check animation that feels finished, not celebrated | Q2 | P3 · check-in Done |
| 9 | Swipe right to schedule, left to select | Q2 | P3 |
| 10 | Tap and drag down to multi-select | Q2 | P2 |
| 11 | Drag-and-drop with a lift, everywhere | Q5 | P2 · folders and points |
| 12 | Whitespace, bold headings, color only with meaning | Q3 | P1 |
| 13 | Logbook: completed things are kept, out of the way | Q4 | P2 · Completed |
| 14 | Deadlines flag gently, never alarm | Q8 | P3 · Updates wording (already Budge's) |
| 15 | Flexible repeats | Q9 | P3 · schedules (ported) |
| 16 | Areas → Projects: two levels, no more | Q3 | P2 · Spaces → folders |
| 17 | Items visibly fly to where they went | Q2 | P2 · moved folders animate to their place |
| 18 | Friendly, illustrated empty states | Q7 | P2 |
| 19 | Undo with shake | Q4 | P2 |
| 20 | Semantic color: star = Today, moon = Evening | Q3 | P1 · symbol + color pairs |
| 21 | First run is a real sample project you can delete | Q7 | P4 · a sample folder, one tap to remove |
| 22 | Calendar events shown read-only in Today | Q9 | Built (backlog 9) · Settings → Show my calendar: Today and Day view, read-only |
| 23 | Share extension / capture from other apps | Q6 | Later · development build |
| 24 | Widgets | Q8 | Later |
| 25 | Seamless sync | Q4 | Later · backend |
| 26 | Tags filter quickly | Q9 | Built (backlog 6) · Spaces and a color filter compose on Home |
| 27 | Reminders import | Q7 | Built (backlog 9) · Settings → Import a Reminders list |
| 28 | iPad keyboard shortcuts | Q5 | N/A · Budge 2 is phone-only (supportsTablet: false) |
| 29 | No account needed to start | Q7 | P1 · no account at all |
| 30 | Project progress pies | — | Rejected · scores |

## 6. Linear (28)

| # | Strength | Q | Budge 2 |
|---|---|---|---|
| 1 | Local-first: the UI reads a local store, sync is background | Q1 | P1 · SQLite is the source of truth |
| 2 | Optimistic UI everywhere | Q1 | P1 |
| 3 | Loads < 200 ms; view changes < 100 ms | Q1 | P1 budgets; P5 measured |
| 4 | Command palette (⌘K) | Q5 | P2 · search doubles as commands ("New space", "Go to Gym") |
| 5 | Menus show each action's shortcut | Q5 | P2 · menus show the gesture for each action |
| 6 | One consistent context menu everywhere | Q5 | P2 |
| 7 | Triage inbox for what arrived | Q8 | P3 · Updates |
| 8 | Theme generated from a few colors (LCH) | Q3 | P1 · tokens derived from the wordmark palette |
| 9 | Dense but calm type | Q3 | P1 |
| 10 | Changelog shipped with care | Q9 | P4 · "What's new" once per update, dismissible |
| 11 | Zero-bugs policy: bugs before features | Q4 | Process · each phase closes its bugs first |
| 12 | Notifications grouped by thing | Q8 | P3 · Updates group by folder |
| 13 | Undo toast for every action | Q4 | P2 |
| 14 | Markdown shortcuts in text | Q6 | P2 · notes |
| 15 | Bulk actions | Q2 | P2 |
| 16 | Filters as composable chips | Q9 | P2 · Space + color chips |
| 17 | Peek with a press | Q5 | P2 |
| 18 | Visible focus states | Q10 | P5 |
| 19 | Empty states teach | Q7 | P2 |
| 20 | Motion: short (150–250 ms), purposeful, no bounce on chrome | Q2 | P1 · motion tokens |
| 21 | Mobile: swipe through the inbox | Q2 | P3 |
| 22 | Fully usable offline | Q4 | P1 |
| 23 | Dark theme first-class | Q10 | P1 |
| 24 | Performance tracked, regressions caught | Q1 | P5 · startup timing check |
| 25 | Opinionated defaults; few settings | Q3 | P4 |
| 26 | The method is written down | Q5 | P0 · this catalogue + the spec |
| 27 | Small, frequent releases | Q4 | Process · phases |
| 28 | Issue status icons fill as work progresses | — | Rejected · scores |

## 7. Superhuman (25)

| # | Strength | Q | Budge 2 |
|---|---|---|---|
| 1 | Every interaction under 100 ms (targets ~50 ms) | Q1 | P1 budget |
| 2 | Onboarding is practice, not a demo | Q7 | P4 · you make your first folder in onboarding |
| 3 | The command palette teaches shortcuts as you use it | Q5 | P2 (with Linear #5) |
| 4 | Inbox Zero: a calm image when you're done | Q8 | P3 · "That's the day." |
| 5 | Split inbox | Q9 | P2 · Spaces |
| 6 | Remind me / snooze | Q9 | P3 · Not today / Tomorrow (ported) |
| 7 | Undo send | Q4 | P2 |
| 8 | Instant local search | Q1 | P2 |
| 9 | Every action ≤ 2 keystrokes | Q5 | P2 rule · ≤ 2 taps to any action |
| 10 | Optimistic everything | Q1 | P1 |
| 11 | Pre-loads the next email | Q1 | P2 · a folder prepares on press-in |
| 12 | Minimal chrome, beautiful type | Q3 | P1 |
| 13 | Contact context in a side panel | Q9 | P2 · a folder shows its space and schedule inline |
| 14 | Every key press gets visible feedback | Q2 | P1 · every touchable has a pressed state |
| 15 | Snippets / templates | Q6 | Built (backlog 9) · save a folder as a template; Capture offers them |
| 16 | Natural-language reminder times | Q6 | P2 |
| 17 | Calendar peek beside mail | Q3 | P3 · peek tomorrow from Today |
| 18 | "What's new" introduced by the product | Q9 | P4 |
| 19 | Speed is the brand: measured and published | Q1 | P5 · numbers in the handoff |
| 20 | Concierge onboarding sets expectations | Q7 | P4 · onboarding says plainly what Budge will and won't do |
| 21 | Consistent behaviour across devices | Q5 | Later |
| 22 | Writing help (AI) | Q9 | Later · "Budge computes; the model talks" |
| 23 | Summaries (AI) | Q9 | Later · same rule |
| 24 | PMF survey ("how disappointed would you be") | Q9 | Later · feedback backend |
| 25 | Read receipts / tracking pixels | — | Rejected · transparency (Budge is never shady) |

## 8. Airbnb (25)

| # | Strength | Q | Budge 2 |
|---|---|---|---|
| 1 | Lottie: rich animation at image cost | Q2 | P1 · Reanimated/Skia for the orb; no heavy assets |
| 2 | Shared-element transitions list → detail | Q2 | P2 (with Apple #5) |
| 3 | One design language system, one component library | Q5 | P1 · `src/ui/` components only |
| 4 | Wishlist heart animates | Q2 | P2 · pin animates |
| 5 | Moments at meaningful points (booking confirmed) | Q9 | P4 · first-run arrival, once, quiet |
| 6 | Category bar with animated icons | Q3 | P2 · Spaces bar with symbols |
| 7 | Flexible-date search | Q6 | P2 · natural language |
| 8 | Total price shown up front | Q9 | P3 · computed facts up front ("Leave by 3:20") |
| 9 | Photo tour organized by room | Q3 | P2 · folder sections |
| 10 | Trip timeline, day by day | Q9 | P3 · Today as one chained agenda |
| 11 | Check-in details arrive just in time | Q8 | P4 · pre-departure anchor |
| 12 | Trip details work offline | Q4 | P1 |
| 13 | Accessibility filters | Q10 | P5 |
| 14 | A custom typeface with character (Cereal) | Q3 | P1 · Budge's faces (Rubik, Fraunces) |
| 15 | Consistent radii and soft shadows | Q3 | P1 tokens |
| 16 | Shimmer placeholders | Q1 | P1 rule (Facebook #1) |
| 17 | Draggable bottom sheets | Q2 | P2 |
| 18 | Search collapses to a pill as you scroll | Q3 | P2 · header collapses |
| 19 | Illustrated empty states | Q7 | P2 |
| 20 | Haptics on date selection | Q2 | P3 |
| 21 | Copy is short and kind | Q8 | P1 · voice rules carried over |
| 22 | Strings ready for every language | Q10 | P1 · all copy in one strings file |
| 23 | Map and list stay in sync | Q5 | P3 · Week and Day share one selection |
| 24 | Wishlists shared with others | Q9 | Later |
| 25 | "Guest favourite" badges | — | Rejected · scores |

## 9. Headspace (25)

| # | Strength | Q | Budge 2 |
|---|---|---|---|
| 1 | Every element serves one feeling (calm) | Q8 | P1 · tone check on every screen |
| 2 | Soft palette, rounded forms | Q3 | P1 |
| 3 | Breathing animation as the first thing you see | Q8 | P1 · the orb breathes |
| 4 | First session is short; value fast | Q7 | P4 |
| 5 | Cut onboarding steps after measuring drop-off | Q7 | P4 · ≤ 3 screens before the board |
| 6 | Reminders at a time you chose | Q8 | P4 · anchor model |
| 7 | Night mode for sleep | Q10 | P1 |
| 8 | Characters carry emotion | Q9 | Later · founder's character art |
| 9 | Today tab: one thing for today | Q3 | P3 |
| 10 | Two speeds of motion: slow for calm, quick for tools | Q2 | P1 · `calm` and `snappy` springs |
| 11 | Friendly rounded type | Q3 | P1 |
| 12 | Explains the why behind each practice | Q9 | Later · the Field Guide |
| 13 | Downloads for offline | Q4 | P1 |
| 14 | One primary action per screen | Q3 | P1 layout rule |
| 15 | Illustrated empty states | Q7 | P2 |
| 16 | Plan shaped by onboarding answers | Q9 | P4 |
| 17 | Mindful notification copy | Q8 | P4 · voice rules |
| 18 | Buddies | Q9 | Later |
| 19 | Follows system dark mode automatically | Q10 | P1 |
| 20 | No spinners; content fades in | Q1 | P1 |
| 21 | Session end is quiet, not a fanfare | Q8 | P3 |
| 22 | Sound design optional | Q8 | P4 · silent default |
| 23 | Accessibility: captions and transcripts | Q10 | P5 |
| 24 | Run streaks | — | Rejected · scores |
| 25 | Upsell ads interrupting the flow | — | Rejected · chase (and breaks Q8) |

## 10. Duolingo (26)

| # | Strength | Q | Budge 2 |
|---|---|---|---|
| 1 | Use it before you sign up | Q7 | P1 · no account at all |
| 2 | Onboarding as a conversation with the mascot | Q7 | P4 · onboarding in Budge's voice, the orb present |
| 3 | Expressive character animation (Rive) | Q2 | P1 · orb states (idle, listening, done) |
| 4 | Bite-size sessions | Q7 | P3 · the first ask stays quarter-mile small (Budge rule) |
| 5 | Immediate feedback with haptic | Q2 | P3 · check-ins |
| 6 | The daily goal is the user's choice | Q9 | P2 · gravity per folder (Budge's own) |
| 7 | Small vector animations instead of video | Q1 | P1 |
| 8 | Bold, rounded custom type | Q3 | P1 |
| 9 | Light, funny copy | Q8 | P4 · "light in delivery, heavy in substance" |
| 10 | Notification timing learned from you | Q8 | P4 · computed from your schedule, not engagement |
| 11 | Step dots inside a short flow | Q3 | P4 · onboarding position dots |
| 12 | One big primary button at the bottom | Q10 | P1 layout rule |
| 13 | Inclusive cast of characters | Q10 | Later · characters |
| 14 | Widget with the mascot's state | Q8 | Later |
| 15 | Path makes the long journey visible | Q9 | Later · sprint → 5K → marathon view |
| 16 | Practice is always one tap away | Q6 | P2 · capture |
| 17 | Strong sound design | Q2 | P4 · optional, off by default |
| 18 | A/B tests every change | Q9 | Rejected · no analytics leave the phone (transparency) |
| 19 | Streaks | — | Rejected · scores |
| 20 | XP and leagues | — | Rejected · scores |
| 21 | Hearts / lives | — | Rejected · scores |
| 22 | Guilt-trip notifications ("Duo is sad") | — | Rejected · doubt, touches |
| 23 | Celebrations with confetti at every lesson | — | Rejected · scores (Budge: the reward is in the efforts) |
| 24 | Friend quests | — | Rejected · scores |
| 25 | Streak freeze purchases | — | Rejected · scores, chase |
| 26 | Re-engagement push escalation | — | Rejected · touches |

## 11. Spotify (25)

| # | Strength | Q | Budge 2 |
|---|---|---|---|
| 1 | Resume exactly where you left off | Q4 | P2 · state restoration |
| 2 | A persistent mini-player: what's playing, always | Q3 | P3 · a "Next up" pill shows the next point |
| 3 | Wrapped: a reflection people love | Q9 | P4 · three-month reflection (before/after, never a score) |
| 4 | Daylist changes with time of day | Q9 | P3 · Home reorders for morning / evening |
| 5 | Colors pulled from the artwork | Q3 | P2 · a Space's color tints its page |
| 6 | Downloads offline | Q4 | P1 |
| 7 | Library filters as chips | Q9 | P2 |
| 8 | Swipe a row to queue | Q2 | P3 |
| 9 | Haptic scrubbing | Q2 | P3 · week and day scrubbing (ported idea) |
| 10 | Home sections by recency | Q9 | P2 · last touched |
| 11 | Instant home from cache | Q1 | P1 |
| 12 | "Because you listened to…" | Q9 | P3 · "Why this?" |
| 13 | Long-press preview | Q5 | P2 |
| 14 | Bold dark aesthetic | Q10 | P1 |
| 15 | Podcast resume position | Q4 | P2 |
| 16 | Collaborative playlists | Q9 | Later · shared Spaces |
| 17 | Discover Weekly: one personal thing, weekly | Q9 | Built (backlog 9) · Sunday look at the week (a touch, only when something is on) |
| 18 | DJ narrates (AI) | Q9 | Later · the model talks rule |
| 19 | Search browse grid | Q3 | P2 |
| 20 | Queue reorder by drag | Q2 | P2 |
| 21 | Car-mode-style large targets when needed | Q10 | P1 · 44 pt minimum targets |
| 22 | Consistent across devices | Q5 | Later |
| 23 | Clear, simple structure (three tabs) | Q3 | P1 · three tabs: Home, Today, Calendar |
| 24 | Autoplay keeps going forever | — | Rejected · chase |
| 25 | Listening minutes leaderboards | — | Rejected · scores |

## 12. Notion (26)

| # | Strength | Q | Budge 2 |
|---|---|---|---|
| 1 | Everything is a block | Q5 | P2 · folder content is blocks (text, heading, checklist, schedule) |
| 2 | "/" inserts any block | Q6 | P2 |
| 3 | Markdown shortcuts | Q6 | P2 |
| 4 | Drag handles reorder blocks | Q2 | P2 |
| 5 | Same data, many views (board, calendar, list) | Q5 | P2/P3 · Home, Today and Calendar read one store |
| 6 | Page icons | Q3 | P2 · folder symbol |
| 7 | Favorites | Q4 | P2 · pins |
| 8 | Offline pages | Q4 | P1 |
| 9 | Quick find with recents | Q1 | P2 |
| 10 | Deep undo history | Q4 | P1 · undo log |
| 11 | Empty page offers next steps | Q7 | P2 |
| 12 | Toggles collapse sections | Q3 | P2 |
| 13 | Block toolbar above the keyboard | Q6 | P2 |
| 14 | Page font choice (Default / Serif / Mono) | Q9 | P4 · typeface (ported) |
| 15 | Small text / full width | Q10 | P4 · text size (ported) |
| 16 | Import from other tools | Q7 | P4 · import Budge's export |
| 17 | Export Markdown / PDF | Q9 | P4 |
| 18 | @today inline dates | Q6 | P2 |
| 19 | Templates | Q6 | Built (backlog 9) · as Things #15 |
| 20 | Sharing and permissions | Q9 | Later |
| 21 | Sync everywhere | Q4 | Later |
| 22 | Version history | Q4 | Later |
| 23 | AI inside the page | Q9 | Later · the model talks rule |
| 24 | Comments | Q9 | Later |
| 25 | Calm default typography | Q3 | P1 |
| 26 | Unlimited nesting of pages | — | Rejected · two levels only (overwhelm is what Budge fights) |

---

## Totals

| App | Strengths | Built P1–P5 | Later | Rejected |
|---|---|---|---|---|
| Apple | 35 | 31 | 3 | 1 |
| X / Twitter | 27 | 23 | 0 | 4 |
| Facebook | 26 | 21 | 1 | 4 |
| Instagram | 27 | 24 | 0 | 3 |
| Things 3 | 30 | 22 | 7 | 1 |
| Linear | 28 | 27 | 0 | 1 |
| Superhuman | 25 | 19 | 5 | 1 |
| Airbnb | 25 | 23 | 1 | 1 |
| Headspace | 25 | 20 | 3 | 2 |
| Duolingo | 26 | 14 | 3 | 9 |
| Spotify | 25 | 19 | 4 | 2 |
| Notion | 26 | 19 | 6 | 1 |
| **All** | **325** | **262** | **33** | **30** |

(Linear #11 and #27 are process rules, counted under "built" because each phase follows them.)
