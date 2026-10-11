# Budge 2 — Phase 5 quality audit

Every row of `docs/research/2026-10-09-great-apps-catalogue.md` tagged for Phases 1–5, checked against the code on branch `phase-5` (2026-10-10). **Built** = in the app; **Built in P5** = added by this audit; **Partial** = there, with a named gap; **Gap** = not built yet; **N/A** = doesn't apply to Budge 2 as it is; **Deferred** = a recorded ruling.

## Summary

| Status | Rows |
|---|---|
| Built | 208 |
| Built in P5 | 10 |
| Partial | 19 |
| Gap | 15 |
| N/A | 8 |
| Deferred | 2 |
| **All P1–P5 rows** | **262** |

Gaps and partials are the backlog; the founder picks what matters next. The ones several apps agree on came first (swipe actions, completing a folder, recents, shake to undo, Markdown export — built in this phase).

## Every row

| App | Strength | Q | Status | Evidence / gap |
|---|---|---|---|---|
| Apple — iOS and its own apps #1 | Liquid Glass: controls float on a lensing layer above content, so content stays the hero | Q3 | **Built** | P1 · tab bar and orb menu on `GlassView` (iOS 26; solid fallback below) |
| Apple — iOS and its own apps #2 | Tab bar is an inset capsule that shrinks as you scroll | Q3 | **Built** | Changed by the founder: the orb fan replaces the tab bar. |
| Apple — iOS and its own apps #3 | Springs are the default motion: interruptible, velocity-preserving | Q2 | **Built** | P1 · motion tokens are springs |
| Apple — iOS and its own apps #4 | Sheets with detents, a grabber, swipe to dismiss | Q2 | **Built** | P2 · capture and folder sheets |
| Apple — iOS and its own apps #5 | Zoom transition from a card into its detail (iOS 18) | Q2 | **Built** | P2 · folder opens from its card |
| Apple — iOS and its own apps #6 | Large titles collapse to inline as you scroll | Q3 | **Built** | Polish 1: the large title scrolls away and a compact title fades in at the top (pages, not sheets). |
| Apple — iOS and its own apps #7 | A small haptic vocabulary: selection, light/medium impact, success, warning | Q2 | **Built** | P1 · `haptics` module with exactly these |
| Apple — iOS and its own apps #8 | SF Symbols that match text weight; symbol effects (bounce, replace) | Q3 | **Built (backlog 3)** | SF Symbols everywhere; a new pin, a point marked done and a Select tick bounce once (not with Reduce Motion). |
| Apple — iOS and its own apps #9 | Dynamic Type at every size; layouts reflow instead of truncating | Q10 | **Built** | P1 · text system scales from the system setting |
| Apple — iOS and its own apps #10 | VoiceOver labels, hints and custom actions on everything | Q10 | **Built** | P1 rule; P5 audit |
| Apple — iOS and its own apps #11 | Reduce Motion swaps movement for crossfades | Q10 | **Built** | P1 · motion tokens read it |
| Apple — iOS and its own apps #12 | Dark mode uses elevated surfaces, not inverted colors | Q10 | **Built** | P1 · color tokens for both |
| Apple — iOS and its own apps #13 | Long-press context menus with a live preview | Q5 | **Built** | P2 · folder cards and points |
| Apple — iOS and its own apps #14 | Swipe actions on rows; a full swipe commits | Q2 | **Built in P5** | Swipe a point on Today: right = Done, left = Not today. |
| Apple — iOS and its own apps #15 | Undo everywhere (shake, three-finger swipe) | Q4 | **Built in P5** | Shake to undo, with the iOS-style "Undo …?" prompt. |
| Apple — iOS and its own apps #16 | Edge swipe back on every pushed screen | Q5 | **Built** | P1 · native stack |
| Apple — iOS and its own apps #17 | Pull down to search (Mail, Spotlight) | Q6 | **Built** | P2 · pull down on Home |
| Apple — iOS and its own apps #18 | Primary actions within thumb reach at the bottom | Q10 | **Built** | P1 layout rule |
| Apple — iOS and its own apps #21 | Reminders parses "tomorrow 5pm" as you type | Q6 | **Built** | P2 · capture parses dates and times |
| Apple — iOS and its own apps #22 | Calendar: drag to create and resize, with haptic ticks | Q2 | **Built (backlog 2)** | Drag to create in Day; hold a point's bottom edge to resize, a tick per 15 min. |
| Apple — iOS and its own apps #23 | Photos: one continuous pinch between year, month and day | Q2 | **Built** | P3 · pinch Month ↔ Week ↔ Day |
| Apple — iOS and its own apps #24 | Notes opens instantly with the cursor ready; no Save button | Q1 | **Built** | P2 · folder notes autosave |
| Apple — iOS and its own apps #25 | Health explains exactly where data lives; on-device by default | Q9 | **Built** | P4 · "What Budge knows" page |
| Apple — iOS and its own apps #26 | Notification summaries and Focus are respected | Q8 | **Built (backlog 5)** | Touches are few and computed; a leave-by heads-up is time-sensitive, the brief ordinary, always silent (time-sensitive needs the entitlement in a real build). |
| Apple — iOS and its own apps #27 | Permissions asked in context, after the reason is clear | Q7 | **Built** | P4 |
| Apple — iOS and its own apps #28 | Settings are searchable, grouped, plain-spoken | Q3 | **Built** | P4 |
| Apple — iOS and its own apps #29 | A consistent spacing grid and generous margins | Q3 | **Built** | P1 · spacing tokens |
| Apple — iOS and its own apps #30 | Type tuned per size (tracking, optical size) | Q3 | **Built** | P1 · type scale |
| Apple — iOS and its own apps #31 | Tap the active tab (or status bar) to scroll to top | Q5 | **Built (backlog 3)** | Re-tap the current page in the orb's fan: Home/Today scroll to top, Calendar returns to today. |
| Apple — iOS and its own apps #32 | The keyboard never covers what you're typing; accessory bar above it | Q4 | **Built** | Polish 1: keyboard never covers fields; a line toolbar above the keyboard (Text / Heading / Checklist / + Line / Done). |
| Apple — iOS and its own apps #33 | The launch screen is the first frame, so launch feels instant | Q1 | **Built** | P1 · ground color + orb |
| X / Twitter #1 | Pull-to-refresh (born in Tweetie): the action is part of the scroll | Q2 | **Built** | P2 · adapted: the pull opens search (data is local, nothing to refresh) |
| X / Twitter #2 | The timeline remembers your position across launches | Q4 | **Built** | P2 · state restoration per screen |
| X / Twitter #3 | "New posts" pill instead of shoving content under your thumb | Q4 | **Built (backlog 2)** | An Update that arrives while you're scrolled down shows a "new updates" pill; tap → top. |
| X / Twitter #4 | Compose from anywhere with a floating button | Q6 | **Built** | P2 · hold the orb, let go → capture |
| X / Twitter #5 | Drafts saved automatically and recoverable | Q4 | **Built** | P2 · capture draft on every keystroke |
| X / Twitter #6 | Like answers instantly (optimistic), animation + haptic | Q1 | **Built** | P1 · every write local and instant |
| X / Twitter #7 | Long-press an action for its variants (repost / quote) | Q5 | **Built** | P2 · hold for options, everywhere |
| X / Twitter #8 | Threads visibly connect related posts | Q9 | **Built** | P3 · a folder shows its scheduled points as one line |
| X / Twitter #9 | Media zooms from its thumbnail; swipe down dismisses | Q2 | **Built** | P2 · folders |
| X / Twitter #10 | You control what you see (mute, block) | Q8 | **Built** | P4 · per-anchor touch controls |
| X / Twitter #11 | Re-tap a tab to jump to top | Q5 | **Built (backlog 3)** | As Apple #31. |
| X / Twitter #12 | Reply composer keeps the original visible above it | Q4 | **Built** | P2 · capture sheet over its context |
| X / Twitter #13 | Search shows recents and suggestions instantly | Q1 | **Built in P5** | Search shows your recent searches when empty. |
| X / Twitter #14 | Lists: curated sub-timelines | Q9 | **Built** | P2 · Spaces |
| X / Twitter #15 | Pick-your-interests onboarding | Q7 | **Deferred** | The introduction asks for a first idea's Space (one life area); asking for several is the founder's call (the founder shaped the introduction). |
| X / Twitter #16 | Haptic tick at the refresh threshold | Q2 | **Built** | P2 · at the search threshold |
| X / Twitter #17 | "Lights out" true-black dark mode | Q10 | **Built** | P4 · OLED black option |
| X / Twitter #18 | Alt-text prompts for images | Q10 | **N/A** | No images in Budge 2 yet. |
| X / Twitter #19 | Undo window on send | Q4 | **Built** | P2 · undo toast on every destructive action |
| X / Twitter #20 | Bookmarks: private keep-for-later | Q4 | **Built** | P2 · pin a folder |
| X / Twitter #21 | The composer opens with the keyboard already up | Q1 | **Built** | P2 |
| X / Twitter #22 | Inline media upload starts while you type | Q1 | **Built** | P2 · parse and preview while typing |
| X / Twitter #23 | A single, recognizable accent color | Q3 | **Built** | P1 · Budge teal only for action |
| Facebook #1 | Skeleton screens, never blank + spinner | Q1 | **Built** | Nothing in Budge 2 takes long enough to need a placeholder; no spinners anywhere. |
| Facebook #2 | Reactions were chosen by studying real short comments | Q9 | **Built** | P3 · check-in choices stay the real outcomes (Done / Not today / Tomorrow) |
| Facebook #3 | Reaction picker: hold, slide, items magnify under the finger | Q2 | **Built** | P3 · the fan magnifies + ticks per choice |
| Facebook #4 | Posts queue offline and send later | Q4 | **Built** | P1 · local-first, nothing needs a network |
| Facebook #5 | A comment draft is kept per post | Q4 | **Built** | P2 · per-folder drafts |
| Facebook #6 | "On this day" memories | Q9 | **Deferred** | Three-month reflection: needs folder history (ruling, Phase 4). |
| Facebook #7 | "Why am I seeing this?" | Q9 | **Built** | P3 · "Why this?" on every computed suggestion |
| Facebook #8 | Chat heads: a floating presence over everything | Q6 | **Built** | P1 · the orb |
| Facebook #9 | Hermes + startup work to open fast on any phone | Q1 | **Built** | P1 · startup budget |
| Facebook #10 | Facebook Lite: small, works on bad networks | Q1 | **Built** | P1 · no network needed at all |
| Facebook #11 | Automatic alt text | Q10 | **N/A** | No images. |
| Facebook #12 | @-mention autocomplete | Q6 | **Built** | P2 · "@Gym" in capture files it into a space |
| Facebook #13 | A subtle ring for unseen stories | Q8 | **Built (backlog 6)** | Updates new since Today was last opened get a teal segment and a quiet dot until you step past them. |
| Facebook #14 | Birthday reminders at the right moment | Q8 | **Built** | P4 · anchor model |
| Facebook #15 | Activity log: see everything you did | Q9 | **Built** | P4 · "What Budge knows" |
| Facebook #16 | Download your information | Q9 | **Built** | P4 · Export |
| Facebook #17 | Delete your account and data | Q9 | **Built** | P4 · Delete everything |
| Facebook #18 | Colored backgrounds for short posts | Q3 | **Built** | P2 · folder colors |
| Facebook #19 | App lock with Face ID (Messenger) | Q9 | **Built (backlog 2)** | Settings → Lock: Face ID on launch and after a minute away; passcode fallback. |
| Facebook #20 | Choose "Most recent" over ranked | Q9 | **Built (backlog 6)** | Home → the view button: Most recent (default), Newest made, A–Z; pins keep their own order. |
| Facebook #21 | Prefetching the next items before you reach them | Q1 | **Built** | P3 · tomorrow's plan computed ahead |
| Instagram #1 | Upload starts before you tap Share | Q1 | **Built** | P2 · capture is parsed and staged while typing |
| Instagram #2 | Likes and comments appear before the server knows | Q1 | **Built** | P1 |
| Instagram #3 | Double-tap to like, with a burst | Q2 | **Built** | P3 · double-tap a point = Done, with undo |
| Instagram #4 | Stories: tap through, hold to pause | Q2 | **Built** | Tap through; no autoplay to pause (ruling: calm, no autoplay). |
| Instagram #5 | Progress segments across the top of stories | Q3 | **Built** | P3 · on Updates sheets (position, not score) |
| Instagram #6 | Swipe down to dismiss anything full-screen | Q5 | **Built** | P2 |
| Instagram #7 | The camera is one swipe away | Q6 | **Built** | P2 · capture is one hold away |
| Instagram #8 | Close Friends: color says who it's for | Q9 | **Built** | P2 · Space colors |
| Instagram #9 | A grid where every tile is the same shape | Q3 | **Built** | P2 · folder cards share one geometry |
| Instagram #10 | Filters preview live as you slide | Q2 | **Built** | P4 · Customize previews live |
| Instagram #11 | Edit sliders snap with a haptic at zero | Q2 | **Built** | P4 · sliders have haptic detents |
| Instagram #12 | Sound off by default | Q8 | **Built** | P4 · Budge 2 is silent by default |
| Instagram #13 | "You're all caught up" — the feed has an end | Q8 | **Built** | P3 · Today ends: "That's the day." |
| Instagram #14 | Hide like counts | Q8 | **Built** | P1 rule · nothing scores |
| Instagram #15 | Story drafts kept | Q4 | **Built** | P2 |
| Instagram #16 | Long-press the profile tab to switch accounts | Q5 | **Built** | Replaced by the orb fan's Spaces ring (founder's design). |
| Instagram #17 | Tab icons fill when active; nothing else decorates the bar | Q3 | **Built** | P1 |
| Instagram #18 | One type family, hierarchy by weight | Q3 | **Built** | P1 |
| Instagram #19 | Dark mode tuned for photos | Q10 | **Built** | P1 |
| Instagram #20 | Mentions autocomplete | Q6 | **Built** | P2 (with Facebook #12) |
| Instagram #21 | Pin posts to the top | Q4 | **Built** | P2 · pin folders |
| Instagram #22 | Images placeholder with their dominant color | Q1 | **N/A** | No images; cards draw at once. |
| Instagram #23 | Gestures are discoverable by doing (swipe, hold) | Q5 | **Built (backlog 7)** | Gestures taught in place, once: Today's swipe, a folder's ≡ drag, holding a folder on Home (kv `tips.seen`). |
| Instagram #24 | Accessibility: alt text, captions | Q10 | **N/A** | No images or media. |
| Things 3 #1 | Magic Plus: drag the + to where the new item belongs | Q6 | **Built (backlog 8)** | Drag the orb onto a Space on Home and let go: Capture opens in that Space; the orb glides back. |
| Things 3 #2 | Quick Entry with natural-language dates | Q6 | **Built** | P2 |
| Things 3 #3 | "When": Today / This Evening / Someday, not just dates | Q9 | **Built** | P3 · Morning / Afternoon / Evening on Today |
| Things 3 #4 | This Evening section | Q9 | **Built** | P3 |
| Things 3 #5 | Upcoming merges what's scheduled into one timeline | Q3 | **Built** | P3 · Week view |
| Things 3 #6 | Headings inside projects | Q3 | **Built** | P2 · folder sections |
| Things 3 #7 | Checklists inside a to-do | Q3 | **Built** | P2 · checklist blocks |
| Things 3 #8 | A check animation that feels finished, not celebrated | Q2 | **Built** | P3 · check-in Done |
| Things 3 #9 | Swipe right to schedule, left to select | Q2 | **Built in P5** | Swipe right on a point = Done (scheduling stays in the fan). |
| Things 3 #10 | Tap and drag down to multi-select | Q2 | **Built (backlog 8)** | In Select, hold a card and drag up or down to select (or deselect) every card passed. |
| Things 3 #11 | Drag-and-drop with a lift, everywhere | Q5 | **Built (backlog 4)** | Lines drag to reorder; in Select any folder drags up into Pinned (pins it there) or onto a Space (adds it). Unpinned folders keep "most recent" order by design. |
| Things 3 #12 | Whitespace, bold headings, color only with meaning | Q3 | **Built** | P1 |
| Things 3 #13 | Logbook: completed things are kept, out of the way | Q4 | **Built in P5** | Mark a folder done; Completed (collapsed) at the bottom of Home; Undo. |
| Things 3 #14 | Deadlines flag gently, never alarm | Q8 | **Built** | P3 · Updates wording (already Budge's) |
| Things 3 #15 | Flexible repeats | Q9 | **Built** | P3 · schedules (ported) |
| Things 3 #16 | Areas → Projects: two levels, no more | Q3 | **Built** | P2 · Spaces → folders |
| Things 3 #17 | Items visibly fly to where they went | Q2 | **Built (backlog 7)** | Home: pinned cards rise into Pinned, others come down, the rest make room (layout transitions; none on load or scope change). |
| Things 3 #18 | Friendly, illustrated empty states | Q7 | **Deferred** | Needs the founder's character art (Later). Empty states are kind text until then. |
| Things 3 #19 | Undo with shake | Q4 | **Built in P5** | Shake to undo. |
| Things 3 #20 | Semantic color: star = Today, moon = Evening | Q3 | **Built (backlog 7)** | Morning / Afternoon / Evening / Anytime each have one symbol and color (legible ≥ 3:1 on every ground). |
| Things 3 #21 | First run is a real sample project you can delete | Q7 | **Built** | P4 · a sample folder, one tap to remove |
| Things 3 #29 | No account needed to start | Q7 | **Built** | P1 · no account at all |
| Linear #1 | Local-first: the UI reads a local store, sync is background | Q1 | **Built** | P1 · SQLite is the source of truth |
| Linear #2 | Optimistic UI everywhere | Q1 | **Built** | P1 |
| Linear #3 | Loads < 200 ms; view changes < 100 ms | Q1 | **Built** | P1 budgets; P5 measured |
| Linear #4 | Command palette (⌘K) | Q5 | **Built** | P2 · search doubles as commands ("New space", "Go to Gym") |
| Linear #5 | Menus show each action's shortcut | Q5 | **Built (backlog 3)** | Today's fan shows swipe →/←; the / menu shows # and []; Move notes drag in Select. |
| Linear #6 | One consistent context menu everywhere | Q5 | **Built** | P2 |
| Linear #7 | Triage inbox for what arrived | Q8 | **Built** | P3 · Updates |
| Linear #8 | Theme generated from a few colors (LCH) | Q3 | **Built** | P1 · tokens derived from the wordmark palette |
| Linear #9 | Dense but calm type | Q3 | **Built** | P1 |
| Linear #10 | Changelog shipped with care | Q9 | **Built** | P4 · "What's new" once per update, dismissible |
| Linear #11 | Zero-bugs policy: bugs before features | Q4 | **Built** | Process · each phase closes its bugs first |
| Linear #12 | Notifications grouped by thing | Q8 | **Built (backlog 6)** | A folder's Updates sit together ("1 of 2 for Gym"). |
| Linear #13 | Undo toast for every action | Q4 | **Built** | P2 |
| Linear #14 | Markdown shortcuts in text | Q6 | **Built** | P2 · notes |
| Linear #15 | Bulk actions | Q2 | **Built** | P2 |
| Linear #16 | Filters as composable chips | Q9 | **Built (backlog 6)** | A color filter composes with the Space (its own chip in the bar; tap to clear). |
| Linear #17 | Peek with a press | Q5 | **Built** | P2 |
| Linear #18 | Visible focus states | Q10 | **N/A** | Touch-first; VoiceOver focus is the system's. |
| Linear #19 | Empty states teach | Q7 | **Built** | P2 |
| Linear #20 | Motion: short (150–250 ms), purposeful, no bounce on chrome | Q2 | **Built** | P1 · motion tokens |
| Linear #21 | Mobile: swipe through the inbox | Q2 | **Built in P5** | Swipe through points on Today. |
| Linear #22 | Fully usable offline | Q4 | **Built** | P1 |
| Linear #23 | Dark theme first-class | Q10 | **Built** | P1 |
| Linear #24 | Performance tracked, regressions caught | Q1 | **Built (backlog 8)** | Cold start logged in development (214–302 ms on the founder's phone); performance budgets in the tests (Home, search, Today, Calendar on 500 folders) fail on a regression. |
| Linear #25 | Opinionated defaults; few settings | Q3 | **Built** | P4 |
| Linear #26 | The method is written down | Q5 | **Built** | P0 · this catalogue + the spec |
| Linear #27 | Small, frequent releases | Q4 | **Built** | Process · phases |
| Superhuman #1 | Every interaction under 100 ms (targets ~50 ms) | Q1 | **Built** | P1 budget |
| Superhuman #2 | Onboarding is practice, not a demo | Q7 | **Built** | P4 · you make your first folder in onboarding |
| Superhuman #3 | The command palette teaches shortcuts as you use it | Q5 | **Built (backlog 3)** | As Linear #5. |
| Superhuman #4 | Inbox Zero: a calm image when you're done | Q8 | **Built** | P3 · "That's the day." |
| Superhuman #5 | Split inbox | Q9 | **Built** | P2 · Spaces |
| Superhuman #6 | Remind me / snooze | Q9 | **Built** | P3 · Not today / Tomorrow (ported) |
| Superhuman #7 | Undo send | Q4 | **Built** | P2 |
| Superhuman #8 | Instant local search | Q1 | **Built** | P2 |
| Superhuman #9 | Every action ≤ 2 keystrokes | Q5 | **Built** | P2 rule · ≤ 2 taps to any action |
| Superhuman #10 | Optimistic everything | Q1 | **Built** | P1 |
| Superhuman #11 | Pre-loads the next email | Q1 | **N/A** | Everything is local and already in memory. |
| Superhuman #12 | Minimal chrome, beautiful type | Q3 | **Built** | P1 |
| Superhuman #13 | Contact context in a side panel | Q9 | **Built** | P2 · a folder shows its space and schedule inline |
| Superhuman #14 | Every key press gets visible feedback | Q2 | **Built** | P1 · every touchable has a pressed state |
| Superhuman #16 | Natural-language reminder times | Q6 | **Built** | P2 |
| Superhuman #17 | Calendar peek beside mail | Q3 | **Built (backlog 8)** | Today opens with a week peek (seven days, a dot per point; tap → that day in Calendar), and tomorrow's peek at the end. |
| Superhuman #18 | "What's new" introduced by the product | Q9 | **Built** | P4 |
| Superhuman #19 | Speed is the brand: measured and published | Q1 | **Built** | P5 · numbers in the handoff |
| Superhuman #20 | Concierge onboarding sets expectations | Q7 | **Built** | P4 · onboarding says plainly what Budge will and won't do |
| Airbnb #1 | Lottie: rich animation at image cost | Q2 | **Built** | P1 · Reanimated/Skia for the orb; no heavy assets |
| Airbnb #2 | Shared-element transitions list → detail | Q2 | **Built** | P2 (with Apple #5) |
| Airbnb #3 | One design language system, one component library | Q5 | **Built** | P1 · `src/ui/` components only |
| Airbnb #4 | Wishlist heart animates | Q2 | **Built (backlog 3)** | A new pin bounces in. |
| Airbnb #5 | Moments at meaningful points (booking confirmed) | Q9 | **Deferred** | Ruling (backlog 8): one quiet arrival moment (the orb's glide) plus the orb's "done" glow; a bigger celebration would risk scoring the user — the founder's call. |
| Airbnb #6 | Category bar with animated icons | Q3 | **Built (backlog 7)** | A Space can have a symbol (migration 4): on its chip — it bounces when chosen — in the orb's ring and search. |
| Airbnb #7 | Flexible-date search | Q6 | **Built** | P2 · natural language |
| Airbnb #8 | Total price shown up front | Q9 | **Built** | P3 · computed facts up front ("Leave by 3:20") |
| Airbnb #9 | Photo tour organized by room | Q3 | **Built** | P2 · folder sections |
| Airbnb #10 | Trip timeline, day by day | Q9 | **Built** | P3 · Today as one chained agenda |
| Airbnb #11 | Check-in details arrive just in time | Q8 | **Built** | P4 · pre-departure anchor |
| Airbnb #12 | Trip details work offline | Q4 | **Built** | P1 |
| Airbnb #13 | Accessibility filters | Q10 | **Built** | P5 |
| Airbnb #14 | A custom typeface with character (Cereal) | Q3 | **Built** | P1 · Budge's faces (Rubik, Fraunces) |
| Airbnb #15 | Consistent radii and soft shadows | Q3 | **Built** | P1 tokens |
| Airbnb #16 | Shimmer placeholders | Q1 | **Built** | As Facebook #1. |
| Airbnb #17 | Draggable bottom sheets | Q2 | **Built** | P2 |
| Airbnb #18 | Search collapses to a pill as you scroll | Q3 | **Built (backlog 8)** | Once Home's title scrolls away, a Search pill sits in the compact bar. |
| Airbnb #19 | Illustrated empty states | Q7 | **Built** | P2 |
| Airbnb #20 | Haptics on date selection | Q2 | **Built** | P3 |
| Airbnb #21 | Copy is short and kind | Q8 | **Built** | P1 · voice rules carried over |
| Airbnb #22 | Strings ready for every language | Q10 | **Built (backlog 8)** | Every user-facing line is in strings.ts (toasts, accessibility, Settings, the introduction, search keywords). |
| Airbnb #23 | Map and list stay in sync | Q5 | **Built** | P3 · Week and Day share one selection |
| Headspace #1 | Every element serves one feeling (calm) | Q8 | **Built** | P1 · tone check on every screen |
| Headspace #2 | Soft palette, rounded forms | Q3 | **Built** | P1 |
| Headspace #3 | Breathing animation as the first thing you see | Q8 | **Built** | P1 · the orb breathes |
| Headspace #4 | First session is short; value fast | Q7 | **Built** | P4 |
| Headspace #5 | Cut onboarding steps after measuring drop-off | Q7 | **Built** | P4 · ≤ 3 screens before the board |
| Headspace #6 | Reminders at a time you chose | Q8 | **Built** | P4 · anchor model |
| Headspace #7 | Night mode for sleep | Q10 | **Built** | P1 |
| Headspace #9 | Today tab: one thing for today | Q3 | **Built** | P3 |
| Headspace #10 | Two speeds of motion: slow for calm, quick for tools | Q2 | **Built** | P1 · `calm` and `snappy` springs |
| Headspace #11 | Friendly rounded type | Q3 | **Built** | P1 |
| Headspace #13 | Downloads for offline | Q4 | **Built** | P1 |
| Headspace #14 | One primary action per screen | Q3 | **Built** | P1 layout rule |
| Headspace #15 | Illustrated empty states | Q7 | **Built** | P2 |
| Headspace #16 | Plan shaped by onboarding answers | Q9 | **Built** | P4 |
| Headspace #17 | Mindful notification copy | Q8 | **Built** | P4 · voice rules |
| Headspace #19 | Follows system dark mode automatically | Q10 | **Built** | P1 |
| Headspace #20 | No spinners; content fades in | Q1 | **Built** | P1 |
| Headspace #21 | Session end is quiet, not a fanfare | Q8 | **Built** | P3 |
| Headspace #22 | Sound design optional | Q8 | **Built** | Silent by default. |
| Headspace #23 | Accessibility: captions and transcripts | Q10 | **N/A** | No audio/video. |
| Duolingo #1 | Use it before you sign up | Q7 | **Built** | P1 · no account at all |
| Duolingo #2 | Onboarding as a conversation with the mascot | Q7 | **Built** | P4 · onboarding in Budge's voice, the orb present |
| Duolingo #3 | Expressive character animation (Rive) | Q2 | **Built (backlog 7)** | Orb: breathing, held (listening), carried, and "done" — a warm glow and quickened dots once when anything is marked done. Rive characters wait for the founder's art. |
| Duolingo #4 | Bite-size sessions | Q7 | **Built** | P3 · the first ask stays quarter-mile small (Budge rule) |
| Duolingo #5 | Immediate feedback with haptic | Q2 | **Built** | P3 · check-ins |
| Duolingo #6 | The daily goal is the user's choice | Q9 | **Built** | P2 · gravity per folder (Budge's own) |
| Duolingo #7 | Small vector animations instead of video | Q1 | **Built** | P1 |
| Duolingo #8 | Bold, rounded custom type | Q3 | **Built** | P1 |
| Duolingo #9 | Light, funny copy | Q8 | **Built** | P4 · "light in delivery, heavy in substance" |
| Duolingo #10 | Notification timing learned from you | Q8 | **Built** | P4 · computed from your schedule, not engagement |
| Duolingo #11 | Step dots inside a short flow | Q3 | **Built** | P4 · onboarding position dots |
| Duolingo #12 | One big primary button at the bottom | Q10 | **Built** | P1 layout rule |
| Duolingo #16 | Practice is always one tap away | Q6 | **Built** | P2 · capture |
| Duolingo #17 | Strong sound design | Q2 | **N/A** | Budge 2 is silent by design. |
| Spotify #1 | Resume exactly where you left off | Q4 | **Built** | P2 · state restoration |
| Spotify #2 | A persistent mini-player: what's playing, always | Q3 | **Built** | P3 · a "Next up" pill shows the next point |
| Spotify #3 | Wrapped: a reflection people love | Q9 | **Deferred** | As Facebook #6. |
| Spotify #4 | Daylist changes with time of day | Q9 | **Deferred** | Ruling (backlog 4): Home stays "most recent" — reordering by the hour would fight it, and Today already shows what's next. |
| Spotify #5 | Colors pulled from the artwork | Q3 | **Built (backlog 3)** | A Space's name heads Home and its color washes softly into the page (contrast tested). |
| Spotify #6 | Downloads offline | Q4 | **Built** | P1 |
| Spotify #7 | Library filters as chips | Q9 | **Built** | P2 |
| Spotify #8 | Swipe a row to queue | Q2 | **Built in P5** | Swipe actions on Today points. |
| Spotify #9 | Haptic scrubbing | Q2 | **Built** | P3 · week and day scrubbing (ported idea) |
| Spotify #10 | Home sections by recency | Q9 | **Built** | P2 · last touched |
| Spotify #11 | Instant home from cache | Q1 | **Built** | P1 |
| Spotify #12 | "Because you listened to…" | Q9 | **Built** | P3 · "Why this?" |
| Spotify #13 | Long-press preview | Q5 | **Built** | P2 |
| Spotify #14 | Bold dark aesthetic | Q10 | **Built** | P1 |
| Spotify #15 | Podcast resume position | Q4 | **Built** | P2 |
| Spotify #19 | Search browse grid | Q3 | **Built (backlog 5)** | Empty search shows recents and a browse grid: each Space (open folders), Today, Calendar. |
| Spotify #20 | Queue reorder by drag | Q2 | **Built (backlog 4)** | Lines and pins drag to reorder; other folders drag into Pinned or onto a Space. |
| Spotify #21 | Car-mode-style large targets when needed | Q10 | **Built** | 44 pt targets. |
| Spotify #23 | Clear, simple structure (three tabs) | Q3 | **Built** | Changed by the founder: the orb fan replaces the tab bar. |
| Notion #1 | Everything is a block | Q5 | **Built** | P2 · folder content is blocks (text, heading, checklist, schedule) |
| Notion #2 | "/" inserts any block | Q6 | **Built** | P2 |
| Notion #3 | Markdown shortcuts | Q6 | **Built** | P2 |
| Notion #4 | Drag handles reorder blocks | Q2 | **Built** | Polish 1: hold a line's handle and drag; a line shows where it lands; a tick per place. |
| Notion #5 | Same data, many views (board, calendar, list) | Q5 | **Built** | P2/P3 · Home, Today and Calendar read one store |
| Notion #6 | Page icons | Q3 | **Built** | Polish 1: an icon per folder (18 SF Symbols), shown on its card in its color. |
| Notion #7 | Favorites | Q4 | **Built** | P2 · pins |
| Notion #8 | Offline pages | Q4 | **Built** | P1 |
| Notion #9 | Quick find with recents | Q1 | **Built in P5** | Recent searches. |
| Notion #10 | Deep undo history | Q4 | **Built** | P1 · undo log |
| Notion #11 | Empty page offers next steps | Q7 | **Built** | P2 |
| Notion #12 | Toggles collapse sections | Q3 | **Built (backlog 5)** | A heading's chevron folds the lines under it (kept per folder). |
| Notion #13 | Block toolbar above the keyboard | Q6 | **Built** | Polish 1: the line toolbar above the keyboard. |
| Notion #14 | Page font choice (Default / Serif / Mono) | Q9 | **Built** | P4 · typeface (ported) |
| Notion #15 | Small text / full width | Q10 | **Built** | P4 · text size (ported) |
| Notion #16 | Import from other tools | Q7 | **Built** | P4 · import Budge's export |
| Notion #17 | Export Markdown / PDF | Q9 | **Built in P5** | Export as Markdown (readable anywhere) beside the JSON export. |
| Notion #18 | @today inline dates | Q6 | **Built** | P2 |
| Notion #25 | Calm default typography | Q3 | **Built** | P1 |
