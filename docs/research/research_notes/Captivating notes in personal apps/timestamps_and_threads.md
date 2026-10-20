# Timestamps and threads: how conversational apps show when something was written

Scope note: about 17 search/fetch calls. Official help docs for Slack, Linear, Notion, WhatsApp, Hinge, and Instagram did not surface in search. Several platform-specific claims below therefore rest on third-party guides, and are flagged as such. Researched October 2026. Where a source is old, its date is noted, because the behavior may have changed since.

## 1. Hidden and revealed timestamps in consumer chat (iMessage, WhatsApp, Instagram DMs, Hinge)

### Takeaway
iMessage is the canonical "hide by default, reveal on demand" design:
- Per-message times are hidden.
- A centered date/time header appears for the first message of a day, and again after a lull in the conversation.
- Dragging the thread to the left reveals every message's time at once. The times stay visible only while your finger is held down, so it is a peek, not a toggle.

Instagram DMs reportedly copy the same left-swipe peek. Hinge shows only a "Sent" label. Designers hide timestamps to cut clutter in rapid bursts of messages, but they keep a header at gaps so timing never becomes misleading.

### Cited Findings
- **iMessage default:** The Messages app shows the date and time only for the first message on a given day, not for every message. — [How-To Geek](https://www.howtogeek.com/263443/how-to-see-when-a-text-message-was-sent-on-your-iphone/)
- **iMessage reveal gesture:**
  - Swipe left and hold. The exact times appear on the right side of the screen and hide again when you lift your finger. It works in both iMessage and SMS threads. — [iPhone Life](https://iphonelife.com/blog/31961/tip-day-where-did-timestamps-go); [Gadget Hacks](https://ios.gadgethacks.com/how-to/theres-hidden-gesture-show-when-any-message-was-sent-your-iphone-0206181/)
  - The gesture dates from iOS 7 (2013) and still works in current iOS. — [Cult of Mac (iOS 7 beta)](https://www.cultofmac.com/news/see-timestamps-for-imessages-in-ios-7-beta-ios-tips)
- **macOS Messages:** There is no swipe on the Mac. You hover over a message to see its time, and there is no setting to show all timestamps. — [TekRevue](https://www.tekrevue.com/tip/timestamps-messages-mac/)
- **iMessage gap headers:** Apple has not published the rule. Anecdotal estimates put it at roughly 10 to 15 minutes of silence.
  - One MacRumors poster thinks headers appear on the first message after :00 and :30, and that busy threads are split about every 15 minutes. — [MacRumors forum](https://forums.macrumors.com/threads/confused-on-how-messages-works.1210595/)
  - An Apple Support Communities user cites about 15 minutes, unconfirmed. — [Apple Support Communities](https://origin-discussions2-us-dr-prz.apple.com/thread/254157889)
  - Khoi Vinh (2013) observed that Messages showed timestamps only selectively, "usually after a long lull." — [Subtraction.com](https://subtraction.com/2013/09/26/time-stamps-in-ios-7-messages/amp). I could not load the full post because of an SSL error, so this relies on the search-result snippet.
- **Instagram DMs:**
  - **Swipe-left peek:** A tips article says swiping left from the right edge of a thread shows the exact time of every sent and received message. — [Guiding Tech](https://www.guidingtech.com/instagram-dm-tips/). The article is undated, and no official Instagram documentation was found.
  - **"Seen" label:** Reportedly uses a relative time rather than an exact one. — [ContentStudio](https://contentstudio.io/blog/what-does-seen-mean-on-instagram)
  - **Turning off "Seen":** Instagram reportedly began letting users disable "Seen" in 2023. — [AlternativeTo](https://alternativeto.net/news/2023/8/instagram-is-reportedly-going-to-allow-disabling-the-seen-status-in-dms)
- **Hinge:**
  - Sent messages show only "Sent", with no "Delivered", no "Read", and no read timestamp. — [SlashGear](https://www.slashgear.com/1829766/hinge-app-read-receipts/); [GrowthScribe](https://growthscribe.com/are-there-read-receipts-on-hinge/). These are third-party sources, and one forum thread contradicts itself.
  - Hinge has an "Invite to Chat" nudge to remind a match that it is their turn to reply. — [SlashGear](https://www.slashgear.com/1829766/hinge-app-read-receipts/)
  - I found no source describing a tap-to-reveal timestamp in Hinge chats.
- **WhatsApp:**
  - A developer forum describes WhatsApp-style date labels on top of message groups. — [Adalo forum](https://forum.adalo.com/t/i-need-help-with-creating-a-messager/16662)
  - WhatsApp added "search by date" to jump to a given day. — [Social Samosa](https://www.socialsamosa.com/news-2/whatsapp-search-by-date-feature-find-old-messages-4135427)
- **Why bursts are grouped and timestamps hidden:**
  - Stacking rapid messages keeps the UI clean, because each message in a burst does not need its own time. — [Uxcel: Stack messages](https://app.uxcel.com/courses/common-patterns/chat--messaging-best-practices-001/stack-messages-7372)
  - Innovaccer's design system groups messages sent less than 5 minutes apart. It shows a timestamp only on the first message of a group and starts a new group at a 5-minute gap. — [Innovaccer Chat Bubble](https://design.innovaccer.com/components/chatBubble/usage/)
  - MUI X Chat groups consecutive messages from the same author. Its optional time-window grouping defaults to 5 minutes. — [MUI](https://mui.com/x/react-chat/display/message-appearance/)
- **What goes wrong without a gap threshold:** Zed's maintainers stopped grouping messages that were far apart in time, because merging messages sent 2 hours apart produced misleading timestamps. Their fix was a 5-minute threshold. — [Zed commit #4186](https://git.secluded.site/zed/commit/7d1cb8b072c6eeeaee253a7158e323401cb529d5)
- **Counter-pressure from users:** Discord users asked for always-visible times. Discord's answer was a "Compact" display mode. — [Discord community](https://support.discord.com/hc/pl/community/posts/360030111231-Update-to-messages-layout-for-chats)

### Inferences
- Put together, the pattern is: day header, plus gap header after N minutes of silence, plus an on-demand peek at exact times. This gives the "rhythm" of a thread without a number on every line.
  - For dated notes on an idea, entries are likely hours or days apart rather than seconds. So almost every entry would trigger a gap header.
  - A day-level header ("Today", "Tue 14 Oct") with per-entry time revealed on demand is probably the better match.
- iMessage's peek resets on its own when you let go. Nothing stays revealed, which is calm. A tap-to-toggle is more discoverable, but it leaves state behind.
- Hinge's minimal labels and its removal of read receipts are explicitly anti-pressure. Its "Invite to Chat" nudge is a turn-taking pressure mechanic, and it has no analogue in a solo app.

### Gaps
- There is no official Apple documentation of the iMessage gap-header threshold. It is undocumented, and the figures are anecdotes only.
- WhatsApp's per-bubble time (shown at the bubble's bottom right) and its sticky date chip ("Today" / "Yesterday" / date pinned while scrolling) are widely known. However, I found no official or reliable source in this session, so I treat them as unverified.
- I could not confirm Instagram DM behavior from Meta's documentation, or any change to it in 2025–26.
- I found no designer write-up, from Apple or anyone else, that explicitly states why iMessage hides timestamps. The "clutter" rationale is sourced from general chat-pattern guidance, not from Apple.

## 2. Relative vs. absolute time, day grouping, "edited", and system events (Slack, Linear, Notion, GitHub)

### Takeaway
Work tools mostly show relative time ("2h ago") with the absolute time in a tooltip on hover. They mark edits with an "(edited)" label, and some of them show the edit time on hover. They interleave system events (status changes, labels) with comments in one timeline, and often let you filter those events out.

Design guidance agrees on three points:
- Relative time suits fresh, fast-moving content.
- Absolute time suits content you will revisit or reference, explicitly including chat.
- The best hybrid switches from relative to absolute after a threshold (examples range from 7 days to 4 weeks), or shows the absolute time on hover.

### Cited Findings
- **UX Movement guidance:**
  - **Absolute timestamps** are for content people revisit (messages, tasks, documents, events). Write out the month name and avoid numeric dates.
  - **Relative timestamps** are for fast-updating content (news, forums). Their units should adapt to age, for example switching to months after 30 days and to years after 12 months. They should also auto-update.
  - **When to avoid relative:** when users need to reference specific posts or measure time between messages, as in chat, email, and discussions.
  - **Hybrids:** inline "absolute (relative)"; automatic conversion after a set age (the example is 4 weeks); or a hover tooltip with a visual cue such as a dotted underline or clock icon.
  - All of the above — [UX Movement](https://uxmovement.com/content/absolute-vs-relative-timestamps-when-to-use-which/)
- Relative dates carry "warmth and immediacy" when the past is near, and absolute dates bring clarity once it stretches far. — [Mikael Cedergren, "Relative vs absolute time"](https://mikaelcedergren.substack.com/p/relative-vs-absolute-time)
- Maersk's design system recommends absolute timestamps where users must know exactly when something happened. — [Maersk Design System](https://designsystem.maersk.com/content/date-and-time/)
- Adobe's Coral UI shows relative time for items up to 7 days old and absolute dates beyond that. — [Adobe Experience League](https://experienceleaguecommunities.adobe.com/adobe-experience-manager-sites-8/relative-vs-absolute-timeline-in-aem-as-a-cloud-service-31737)
- **Slack edits:** Slack appends "(edited)", and the modification time appears on hover. — [WordPress Trac #36564 (2016)](https://lists.wordpress.org/pipermail/wp-trac/2016-May/297690.html). Old, but consistent with Slack's long-standing behavior.
- **Other tools with the hover pattern:**
  - Discourse shows relative times, and hovering, clicking, or tapping shows the absolute time. — [Discourse Meta](https://meta.discourse.org/t/change-timestamp-format-to-actual-date-and-time/100421?tl=en)
  - In Front, clicking a timestamp toggles between relative and exact. — [Front help](https://help.front.com/en/articles/2289)
  - Intercom shows "31 minutes ago" with the exact time on hover only. Users have filed requests to always show the full date. — [Intercom community](https://community.intercom.com/ideas/show-exact-message-date-time-in-the-inbox-instead-of-only-relative-time-14878)
  - Confluence users complain that the absolute time on hover disappeared. — [Atlassian CONFCLOUD-81682](https://jira.atlassian.com/browse/CONFCLOUD-81682)
  - Jira History shows relative times even in its tooltip, and users file bugs about this. — [Atlassian JRASERVER-69518](https://jira.atlassian.com/browse/JRASERVER-69518)
  - The recurring pain point: once the absolute time is hidden behind relative time, users want it back.
- **GitHub:**
  - Uses `<relative-time>` elements, and userscripts exist to replace them with absolute formats. — [ScriptCat userscript](https://scriptcat.org/zh-CN/script-show-page/4957)
  - Its "edited" label opens an edit-history dropdown. A circa-2020 Refined GitHub issue asks GitHub to show the latest edit time next to "edited", and commenters say GitHub used to show it. — [Refined GitHub #3460 via IssueHunt](https://oss.issuehunt.io/r/sindresorhus/refined-github/issues/3460)
  - GitHub made dashboard activity timestamps clickable permalinks (2018). — [GitHub changelog](https://github.blog/changelog/2018-10-30-recent-activity-timestamps-clickable-on-dashboard)
- **Linear:** Issue pages mix comments with timeline events (status updates, assignments, labels). This is confirmed indirectly by a third-party extension that hides those events and reorders comments. — [extscope listing for "Linear Comment Sorter"](https://extscope.org/extension/ginpmdjnopomjlnkpifjoagbfgdboeed)
- **Comparable tools with mixed timelines:** YouTrack's activity stream shows comments and history in one feed, with filters to show or hide each type. — [YouTrack help](https://www.jetbrains.com/help/youtrack/server/view-issue-updates.html)
- **Personal-journal analogue (Day One):**
  - Entries are timestamped automatically and grouped under date headings in a chronological timeline. — [Day One guide](https://dayoneapp.com/guides/tips-and-tutorials/journal-views-in-day-one-for-ios/)
  - Month headers became sticky while scrolling in version 2023.13.1. — [APKMirror release notes](https://www.apkmirror.com/apk/automattic-inc/day-one-journal/day-one-journal-2023-13-1-release/)
- **Apple platform support:** Foundation's `Date.RelativeFormatStyle` / `RelativeDateTimeFormatter` produce localized output in two styles: "1 week ago" (numeric) and "last week" / "yesterday" (named). `DateFormatter.doesRelativeDateFormatting` swaps in "today" / "tomorrow". — [Apple: RelativeFormatStyle](https://developer.apple.com/documentation/foundation/date/relativeformatstyle.md); [Apple: doesRelativeDateFormatting](https://developer.apple.com/tutorials/data/documentation/foundation/dateformatter/doesrelativedateformatting.md)

### Inferences
- Notes on an idea are revisited and referenced, not consumed as a feed. Guidance therefore favors absolute or named dates ("Today", "Yesterday", "Tue 14 Oct") over counters like "3d ago".
  - Relative counters also read as elapsed-time pressure ("you haven't touched this in 23 days"), which conflicts with a guilt-free app.
  - A sensible split: named-relative labels for near dates ("Today", "Yesterday"), then absolute dates. This mirrors Adobe's 7-day cutoff and Apple's named relative style.
- System events (status changes, moves, renames) can sit in the same thread as quiet, smaller one-liners. Linear and YouTrack show both that this is useful and that people want to hide it. A personal app should keep these events visually subordinate, or collapse them.
- "(edited)" is a trust signal between people. In a solo app it is optional, and it could feel like surveillance of oneself. Showing the original creation time, and making the edit time available on demand, is the calmer choice.

### Gaps
- I found no Nielsen Norman Group article on relative vs. absolute timestamps in this session. If NN/g guidance exists, it was not retrieved.
- Official Slack, Linear, and Notion help-doc descriptions were not retrieved. This affects:
  - Slack's date dividers ("Today", "Yesterday") and the thread "Last reply" relative time
  - Notion's comment timestamps
  - Linear's tooltip format
- I have no current-2026 confirmation of GitHub's "edited" label UI.

## 3. Ephemeral, time-anchored posts (Instagram Notes, BeReal): what makes them low-friction, and what is manipulative

### Takeaway
Both formats remove decisions:
- Notes give you one text field, about 60 characters, one note at a time, and an automatic 24-hour expiry.
- BeReal gives you one prompt a day, one capture, and no filters.

The low friction comes from the constraints. The pressure comes from social mechanics: random alarms, a 2-minute countdown, a public "late" stamp, notifying friends of late posts, disclosing retakes, and needing to post before you can see friends' posts. A calm solo app can borrow the constraints but should drop the pressure mechanics.

### Cited Findings
- **Instagram Notes:**
  - Text is capped at 60 characters, and a note lasts 24 hours. Posting a new note replaces the old one. Notes sit at the top of the DM inbox, and replies arrive as DMs. — [Metricool](https://metricool.com/instagram-notes/); [ContentStudio](https://contentstudio.io/blog/instagram-notes); [BGR](https://bgr.com/tech/how-to-use-notes-instagrams-new-messaging-feature/)
  - Posting a note does not notify followers. — [SocialBu](https://socialbu.com/blog/notes-on-instagram)
  - Music clips and video were reportedly added from late 2023, depending on app version. — [ContentStudio](https://contentstudio.io/blog/instagram-notes)
  - These are all third-party sources. No official Instagram help page was retrieved.
- **BeReal (academic):**
  - A study by Kim, Wolfe, Chordia, Davis, and Hiniker interviewed 29 users aged 13 to 18 (arXiv 2408.02883, 2024).
  - It found that BeReal's randomly timed daily notification and reciprocal posting (you post in order to see others) encourage spontaneous, unstaged sharing and careful curation of the audience.
  - Users valued an "unfiltered view" and a reframed social comparison. Some also found the approach limited, unappealing, or at times "toxic."
  - Source — [arXiv abstract](https://arxiv.org/abs/2408.02883)
- **BeReal mechanics:**
  - The notification gives 2 minutes left to capture, and late posts show how late they are ("x hours late"). — [arXiv PDF](https://arxiv.org/pdf/2408.02883); [The Suffolk Journal](https://thesuffolkjournal.com/39220/opinion/opinion-bereal-or-befake/)
  - Posting late notifies all your friends. — [Dal Gazette](https://dalgazette.com/arts-culture/is-bereal-really-that-real/)
  - Retake counts are disclosed on the post. — [Jordan Hundelt Substack](https://jordanhundelt.substack.com/p/the-lo-fi-reaction-part-iii)
  - These are student and opinion sources.
- I found no research directly measuring the emotional effect of the "late" label. Claims about shame or anxiety rest on opinion pieces. (This conclusion comes from the search results above.)

### Inferences
- **Borrowable, because they reduce friction without pressure:**
  - a single text field
  - a soft length cap (a short "note" invites writing more than a blank page does)
  - a visible "written at" stamp that anchors the thought in time
  - replace-or-append simplicity
  - no audience and no notifications
- **Manipulative or pressure-based (avoid in a calm personal app):**
  - random alarms demanding immediate action
  - countdown timers
  - "late" stamps or any marker of lateness
  - streaks
  - gating content behind posting (reciprocity)
  - retake counters (these judge effort)
  - auto-expiry that destroys the user's own thoughts (loss aversion and FOMO)
  - notifying others
- **Gentler alternative to expiry:** a "fresh" visual treatment for today's note that quietly fades into the archive. This keeps the ephemeral feel without deleting anything.

### Gaps
- No official BeReal help-doc text was retrieved. BeReal features have changed since its acquisition by Voodoo in 2024 (for example, multiple daily BeReals and the RealPeople feature). These changes were not verified in this session.
- No source measured how users feel about the 60-character Notes limit.

## 4. Input placement: bottom-anchored composer vs. inline add; keyboard, send affordance, empty states

### Takeaway
I found little direct, sourced comparison. The available evidence shows journal apps using a "+" button that opens a full editor, plus quick-entry shortcuts. Chat apps use a persistent bottom composer.

### Cited Findings
- **Day One entry creation:**
  - Uses a "+" in a corner rather than a persistent composer: upper right on web and Windows, lower right on Android. Android also has a long-press app-icon shortcut. — [Day One: Creating Entries](https://dayoneapp.com/?p=69603)
  - The macOS app has a system-wide quick-entry menu for jotting ideas without leaving the current app. — [Day One Mac App Store story](https://apps.apple.com/ro/mac/story/id1439628191)
  - The 2012 menubar quick-entry palette was popular for low-friction logging. — [Brett Terpstra (2012)](https://brettterpstra.com/2012/01/16/logging-with-day-one-geek-style/)
  - A Start Sheet for quickly adding media when starting an entry arrived in 2023.14. — [APKMirror](https://www.apkmirror.com/?p=5027103)
- A 2026 Pratt IxD critique of Day One's iPhone app credits its "subtle signifiers" within a clear heading hierarchy. — [Pratt IxD](https://ixd.prattsi.org/2026/09/design-critique-day-one-iphone-app/)

### Inferences
These are not sourced; they are reasoning for the report writer.
- **When a bottom composer fits:** when entries are short and frequent and the newest entry sits at the bottom, like chat. The always-present field lowers the cost of adding one more line, and it keeps the latest context right above the keyboard. The thread must scroll so that the newest entry stays visible above the keyboard.
- **When inline add fits:** when entries are longer or structured, or when the newest entries are shown at the top.
- **Send affordance:** In a personal app a "Send" metaphor may imply a recipient. "Add" or a checkmark avoids that. Disabling the button while the field is empty avoids blank entries.
- **Empty states:** A single gentle prompt inside the field ("What's on your mind about this?") invites a first entry. Avoid counts or "you haven't added a note in X days."

### Gaps
- No HIG, Material, or research source on composer placement or keyboard avoidance was retrieved in this session.
- Specifics such as iOS `keyboardLayoutGuide` / interactive dismissal behavior in Messages were not verified.

## 5. Accessibility of hidden timestamps (VoiceOver) and pitfalls

### Takeaway
Gesture-only reveals (iMessage's swipe-and-hold, the hover on macOS) are invisible to VoiceOver users unless the time is also included in each message's accessibility element. Apple's guidance is to group related content (text plus timestamp) into one element. Custom actions can add extras, but VoiceOver announces them only after it reads the element, so they should not be the only path to the time. Times must also be locale-formatted, or VoiceOver reads them as bare numbers.

### Cited Findings
- **Grouping:** Apple's guidance is to group a title, value, and timestamp so VoiceOver reads them as one unit; Health's heart-rate reading is the example. — [Apple WWDC "Enhance the VoiceOver experience in your app" via cur.at](https://cur.at/RbEkYKq?m=web)
- **Custom actions:** Elements can expose custom actions for extra functionality. — [Create with Swift: Accessibility Actions](https://createwithswift.com/accessibility-actions)
  - A caveat noted on WebAIM: VoiceOver announces that actions exist only after reading the element's (possibly long) content. — [WebAIM discussion](https://webaim.org/discussion/mail_message?id=49621)
- **Labels:** Keep accessibility labels short, because VoiceOver reads them immediately. — [Hacking with Swift](https://www.hackingwithswift.com/quick-start/swiftui/how-to-set-custom-accessibility-labels-and-hints)
- **Time formatting:** VoiceOver can read times as raw numbers. Forcing a 12-hour format as a workaround ignores the user's 12/24-hour preference. — [Apple Developer Forums #124130](https://developer.apple.com/forums/thread/124130)
- **Missing context in a chat app:** In Briar's chat history, VoiceOver read the text and the date/time but not the sender or delivery status. The reporter thought sender and status should be added. — [Briar issue #370](https://code.briarproject.org/briar/briar-desktop/-/issues/370)

### Inferences
- **Pattern:** Visually hide per-entry times, but put the time in each entry's `accessibilityLabel` or `accessibilityValue`, for example "Note, Tuesday 14 October, 3:42 PM: …". Treat the date header as a heading (`.isHeader`) so the VoiceOver rotor can jump between days.
- **Pitfalls:**
  - A swipe-to-reveal that conflicts with VoiceOver's own swipe navigation
  - Timestamps that exist only on hover (iPad pointer, Mac Catalyst)
  - Relative strings that VoiceOver reads ambiguously ("3d")
  - Reduce Motion users who get a sliding reveal animation
- Using Foundation's relative and date formatters keeps spoken output localized.

### Gaps
- No Apple documentation was found that explicitly describes how Messages exposes per-message times to VoiceOver.
