# How leading journaling and note-taking apps make capturing and returning to notes inviting

Scope: Day One, Apple Journal, Apple Notes, Bear, Things 3, Craft, Reflect, Obsidian, Logseq, Todoist, and Linear. The aim is to inform a per-idea "Notes" section in a calm iPhone planner that never scores the user. Research date: 2026-10-20. Many help pages (Apple support, The Sweet Setup) did not render or returned 403 errors, so some mechanics rest on secondary coverage. Those points are flagged.

## 1. Capture speed, input location, autosave, and how entries are dated, grouped and timed

### Takeaway
The fastest apps get you to a blinking cursor from a system surface (a Control Center or Lock Screen control, a widget, or a daily page that already exists) and ask for nothing but text. Things 3 says only a title is required. Logseq makes a page for today at midnight so there is always somewhere to type. Dating is automatic everywhere. Apps group entries by day page (Logseq, Obsidian, Craft, Reflect) or by timeline, calendar and map (Day One, Apple Journal). Journal apps add a calendar with dots on the days you wrote.

### Cited Findings
- **Logseq:** "Every day at midnight a new Journals page is created with that day's date". The day's page is both where you capture and how entries get dated. — [Logseq forum](https://discuss.logseq.com/t/how-to-get-started-with-logseqs-journals-page/8432)
- **Obsidian:** The core Daily Notes plugin makes one file per day, and the date is the file name. When you link from a daily note, "the backlink shows the date because it is the name of the daily note file itself." One blogger who tried a single running file instead found "'Daily' doesn't tell me the date … a big drawback." — [Jamie Rubin, Practically Paperless ep. 22](https://jamierubin.net/?p=21610); [Obsidian forum](https://forum.obsidian.md/t/one-single-massive-daily-note-instead-of-a-note-per-day/31660/13)
- **Obsidian vs Logseq:** By default, Obsidian shows one daily file at a time. Getting Logseq's continuous scrolling stream of days takes a plugin. — [Obsidian forum](https://forum.obsidian.md/t/is-it-possible-to-include-backlinks-in-a-note-embed/38910); [Obsidian vs Logseq 2026](https://www.atlasworkspace.ai/blog/obsidian-vs-logseq)
- **Craft:** You reach daily notes through a Calendar view in the sidebar. A reviewer describes each one as a document whose title is the date, linkable with `[[` or `@`. Calendar events can be dragged into a daily note to become meeting pages. — [Craft support: Daily notes](https://support.craft.do/en/plan-and-do/daily-notes); [The Sweet Setup: Craft vs NotePlan](https://thesweetsetup.com/comparing-crafts-new-daily-note-features-to-noteplan-3/)
- **Reflect:** Built around daily notes plus Google/Outlook calendar sync and automatic backlinks. Users call the automatic backlinking "a standout aspect". — [Software Advice: Reflect](https://www.softwareadvice.com/note-taking/reflect-profile/); [klickreflex: Pros and cons of Reflect](https://klickreflex.substack.com/p/pros-and-cons-of-reflect-notes-app)
- **Things 3:** A task can carry a title, notes, dates, tags and a checklist, but "you only really need to add a title — everything else is optional." In a checklist, adding an item "drops you directly into the next item without needing to 'add' it again." — [softwarehow Things 3 review](https://softwarehow.com/?p=5620); [Curtis McHale](https://curtismchale.ca/2019/02/11/this-is-not-a-complete-review-of-things-3)
- **Apple Notes:** A Control Center control (optionally on the Lock Screen) opens a note. You choose "Always Create New Note" or "Resume Last Note", and a password timeout can be required. Newer iOS versions offer a "Quick Note" control, though the name and availability vary by iOS version (unverified for iOS 26). — [iPhone Life](https://iphonelife.com/content/how-to-write-notes-directly-lock-screen-iphone); [macmyths](https://macmyths.com/how-to-add-notes-to-the-iphone-lock-screen/)
- **Day One timeline, calendar and Today:** Day One has a Timeline (renamed "List" in newer guides), a calendar view, and a Today view that "summarizes where you've been and what you've done." Its iOS widgets (Today, On This Day, Daily Prompt, Streak) go straight into writing, and tapping a date in the Streak widget "starts an entry for that day." — [Day One App Store listing](https://apps.apple.com/us/app/day-one-2-journal-notes/id1044867788); [Day One: Introducing widgets](https://dayoneapp.com/blog/introducing-widgets/); [Day One widgets guide](https://dayoneapp.com/?p=2118)
- **Apple Journal (iOS 18):** Insights include a calendar view, and the calendar shows "purple dots below the days you have journaled." Search covers "media type, text that was written, dates, activities." — [9to5Mac iOS 18 Journal](https://9to5mac.com/2024/09/19/ios-18-brings-much-needed-features-to-journal-app/); [Aditya Darekar, one year with Journal](https://adityadarekar.substack.com/p/one-year-with-the-apple-journal-app)
- **Apple Journal (iOS 26):** Adds multiple journals ("for different aspects of life"), inline images within the text, a Map view of entries by where they were written, better search, recovery of deleted entries, and iPad/Mac versions. — [9to5Mac, June 2025](https://9to5mac.com/2025/06/17/apples-journal-app-is-coming-to-ipad-and-mac-with-big-upgrades/); [TechRadar](https://www.techradar.com/phones/ios/apple-journal-is-finally-coming-to-the-ipad-and-mac-with-6-new-features-and-they-could-be-the-reason-i-switch-from-notes)
- **Bear:** Users praise "the ability to quickly jot down notes and file them with the tag system". One forum user argues tags "become limited for capturing quick notes once the library becomes big," which supports deferring organization. Bear 2.0 has no folders and organizes entirely by tags. Bear 2.7 (March 2026) redesigned the TagCons tag icons. — [G2 Bear reviews](https://www.g2.com/products/bear); [Bear community](https://community.bear.app/t/how-to-end-all-competitors-now-and-forever/10004); [Curtis McHale Bear 2.0](https://curtismchale.ca/2023/08/01/bear-2-0-first-look); [AlternativeTo, March 2026](https://alternativeto.net/news/2026/3/markdown-note-taking-app-bear-2-7-revamps-tagcons-and-adds-tag-management-option-on-macos)

### Inferences
- The pattern that works is a destination that already exists. Logseq's page for today, Things' optional notes field and Notes' "Resume Last Note" all let the user type without first creating and naming a container. For a per-idea Notes section, the input should be visible and focusable on the idea's own screen, not behind a "New note" sheet.
- All of these apps date entries automatically. Apps with per-day units (Logseq, Obsidian) show the date as a header rather than a time on each line. For a planner, grouping notes under quiet day headers ("Today", "Mon 12 Oct") with a small time on each note follows the dominant convention.
- Calendar-with-dots views (Journal, Day One) work as a gentle trace of activity. Their tone is closer to "here's where you've been" than to scoring, as long as no streak number sits next to them.

### Gaps
- Exact tap counts to the first keystroke were not published for any app. Apple's own Journal support pages ("Write in your journal", "Build a journaling habit") returned only navigation in fetches.
- I could not confirm autosave behavior from primary sources. Every app studied appears to autosave with no Save button, but that comes from general knowledge, not a cited source.
- I could not confirm the current iOS 26 "Quick Note" Control Center control for iPhone.

## 2. Resurfacing: On This Day, memories, backlinks, daily-note rollups, search

### Takeaway
Resurfacing works best when it rides along with something the user already opens: a widget, the daily page, or the item itself. Day One's On This Day widget, Logseq's "linked references" at the foot of each day's page, and Reflect/Obsidian backlinks all bring old notes back without a push notification. Apple Journal is the main app that leans on notifications (schedules, streak reminders, "new suggestions ready").

### Cited Findings
- **Day One On This Day:** The widget "shows entries from the current date in the past," and tapping it opens the On This Day view. On macOS the "More" panel groups the Daily Prompt with "On This Day" and Streaks. — [Day One widgets guide](https://dayoneapp.com/?p=2118); [Day One daily writing prompts](https://dayoneapp.com/guides/daily-writing-prompts/)
- **Logseq:** "The Journals page also functions as an area to resurface notes. In the linked references of each day's Journals page you'll see the mentions of that day's date." So a note that mentions a future date shows up on that day. Logseq can reference or embed a single bullet, not just a whole page. — [Logseq forum](https://discuss.logseq.com/t/how-to-get-started-with-logseqs-journals-page/8432); [It's FOSS](https://itsfoss.com/comparison/obsidian-vs-logseq/)
- **Reflect:** Users praise its "handy feature to easily create or decline unlinked mentions". Reflect suggests connections and the user accepts or declines them. — [klickreflex](https://klickreflex.substack.com/p/pros-and-cons-of-reflect-notes-app)
- **Things 3:** Search is system-wide and covers notes as well as task titles. — [The Digital Project Manager](https://thedigitalprojectmanager.com/tools/things-3-review/)
- **Apple Journal:** Search (iOS 18) works by media type, text, date and activity. iOS 26 adds Map view and better search. Insights add stats such as longest streak and "longest writing gap". — [9to5Mac](https://9to5mac.com/2024/09/19/ios-18-brings-much-needed-features-to-journal-app/); [AppleInsider](https://appleinsider.com/inside/ios-18/tips/how-to-use-search-and-other-new-features-in-the-ios-18-journal-app/%3Ca%20href=)
- **Apple Journal notifications:** You can set a journaling schedule "based on time and day of the week", turn on streak reminders, and get alerts when new journaling suggestions are ready. — [9to5Mac](https://9to5mac.com/2024/09/19/ios-18-brings-much-needed-features-to-journal-app/); [App Store listing](https://apps.apple.com/app/journal/id6447391597)

### Inferences
- An attached note already has its resurfacing hook, because it reappears every time the idea is opened. The useful extras would be passive: a "from last time" peek on the idea, or an "On this day" style line ("You wrote about this 3 weeks ago") shown only in context, never pushed.
- The Logseq date-mention pattern (a note mentioning a date shows up on that date) fits a planner well. A note referring to a scheduled day could appear quietly on that day.
- Search over note text, as Things does, is a baseline expectation.

### Gaps
- I found no published data on how often users actually open On This Day or backlinks, or on how much that improves retention.

## 3. Prompts and empty states

### Takeaway
Day One gives everyone the same Daily Prompt each day, tucked under "More". You can shuffle it, answer it again or dismiss it, and turn it off in Settings. In 2025 it added themed Prompt Packs. Apple Journal's suggestions come from on-device activity (photos, places, workouts) plus reflection prompts. Reviewers call Journal's prompts "generic" and say its Moments "cherry-picked highlights from my camera roll", and some are uneasy that it draws on so much of the phone. Prompts are liked when they are optional, lightweight and easy to skip.

### Cited Findings
- **Day One Daily Prompt:** "Each date has one scheduled Daily Prompt, and everyone gets the same prompt on the same date," with seasonal prompts such as end-of-month. On iPhone you reach it via "More…". You can long-press for "Answer Again" or Recent Prompts. On Android, "Shuffle picks from recent days' prompts that you haven't answered yet." Web has "Dismiss Today's Prompt", and prompts can be turned off in Settings. — [Day One guide](https://dayoneapp.com/guides/daily-writing-prompts/)
- In the widget, prompts already answered "will have faded text". The prompt is a quiet signal, not a badge. — [Day One widgets](https://dayoneapp.com/?p=2118)
- **Day One Prompt Packs:** Release 2025.17 added "Prompt Packs", a library of themed prompts. — [Day One App Store](https://apps.apple.com/us/app/day-one-2-journal-notes/id1044867788)
- **Apple Journal suggestions:** Reviewers found the reflection prompts "much more generic than I'd like" and "more of a gratitude journal", though one said they were "nothing too taxing but enough to make even a small entry". Moments "usually just cherry-picked highlights from my camera roll". One reviewer said that how much the app "connects to so many aspects of my phone does give me some hesitation." — [Tom's Guide](https://www.tomsguide.com/opinion/i-tried-apples-journal-app-for-a-week-heres-what-i-found); [WhistleOut](https://www.whistleout.com.au/MobilePhones/News/apple-journal-app-review); [Android Authority](https://androidauthority.com/apple-journal-vs-journey-day-one-3380137)
- **Journaling Suggestions API (WWDC23, iOS 17.2+):** A system picker shows moments (workouts, places, trips, photos), and "only suggestions explicitly added by the user will be shared with an app". There are no per-category permission prompts. iOS 18 (WWDC24) added State of Mind data and third-party media. — [Apple tech talk 111384](https://developer.apple.com/videos/play/tech-talks/111384); [9to5Mac iOS 17.2](https://9to5mac.com/2023/12/11/ios-17-2-includes-all-new-journal-app-heres-how-it-works/); [WWDC24 10209](https://developer.apple.com/videos/play/wwdc2024/10209/)
- **Blank page and perfectionism:** Commentators name blank-page paralysis, waiting for inspiration, and feeling that a missed day is a failure as common reasons people stop. These are blog and podcast opinions, not research. — [Habitbox](https://habitbox.app/blog/how-to-start-journaling); [arekore](https://arekore.app/en/lifestyle/journal-habit-tips-en); [Journaling Guy podcast](https://www.castfox.net/podcast/the-journaling-guy-podcast-6622187/episode/why-most-people-stop-journaling-and-how-to-make-it-stick-2280469)

### Inferences
- For a per-idea Notes section, the best "prompt" is probably contextual placeholder text tied to the idea ("What happened with this?", "Anything you noticed?") rather than a generic daily prompt. Day One's model of a single, skippable prompt that fades once used is a good tone reference.
- Pulling in system context (photos, location) is double-edged. Reviewers find it impersonal or intrusive. If Budge uses it, attachments should be explicitly picked by the user, as the JournalingSuggestions picker does.

### Gaps
- I found no published A/B or usage data on prompt effectiveness from Day One or Apple.

## 4. Notes attached to a thing (task, project, issue) vs free journaling

### Takeaway
Per-item notes come in two forms. One is a single editable description: the Things 3 notes field, or a Todoist task description (up to 16,384 characters). The other is an append-only chronological history: Todoist comments with files and audio, and Linear's timeline, where the newest item is at the top, comments are prominent and system events stay visually quiet. Users of Linear-style timelines want to hide system events so only the discussion remains. A planner idea benefits from both: a short "about" description plus dated notes over time.

### Cited Findings
- **Things 3:** Notes and a checklist sit inside each to-do, and everything except the title is optional. Reviewers like checklists for multi-step tasks and groceries. Things has no nested tasks. — [softwarehow](https://softwarehow.com/?p=5620); [Curtis McHale](https://curtismchale.ca/2019/02/11/this-is-not-a-complete-review-of-things-3); [Digital Project Manager](https://thedigitalprojectmanager.com/tools/things-3-review/)
- **Todoist:** Each task has a description you can edit, up to 16,384 characters. It also has comments, which "are listed chronologically… You can't manually change their order". Comments support file attachments, audio recordings, emoji, and forwarding by email to a per-task address. — [Todoist: add a task description](https://www.todoist.com/ja/help/articles/add-a-task-description-in-todoist-rOryWIHn); [Todoist: comments and files](https://todoist.com/help/articles/205348311-Comments-and-Files)
- **Linear-style timeline:** The comment composer sits at the top, activity runs newest first, and only comments are highlighted while event names stay quiet. A Chrome extension exists to reverse comment order and "hide timeline events (status updates, assignments, labels, etc.)", which shows demand for a timeline of notes only. — [openstatus: four iterations of an incident timeline](https://www.openstatus.dev/blog/four-iterations-of-an-incident-timeline); [Linear Comment Sorter](https://chromewebstore.google.com/detail/ginpmdjnopomjlnkpifjoagbfgdboeed)
- **Craft:** Notes attach to a day and to calendar events (meeting notes made from events), which links free journaling to things. — [The Sweet Setup](https://thesweetsetup.com/comparing-crafts-new-daily-note-features-to-noteplan-3/)

### Inferences
- Single-field notes (Things) suit reference material. Dated, append-only notes (Todoist and Linear) suit "what happened over time". For an idea that lives for weeks, a stack of short dated notes, newest at the top or bottom, is more inviting than one growing document, because adding a note never means editing earlier ones.
- Keep system events (status changes, reschedules) out of the notes stream, or make them very faint. That is the pattern users ask for in Linear.

### Gaps
- I found no published data on what share of tasks carry notes or comments in Things, Todoist or Asana, or on what increases their use. Asana's help center was not reached.

## 5. Rich content on a phone: photos, voice, links, checklists

### Takeaway
On phones, photos and voice are the rich types these apps invest in. Apple Journal moved photos inline in iOS 26. Day One records audio for up to 3 hours, with transcription limited to 10 minutes. Todoist comments take audio and files. Checklists matter when a note is really steps (Things). Links mostly matter in the desktop knowledge tools.

### Cited Findings
- **Apple Journal (iOS 26):** "Images can now be added inline with your entry's text". Before that, media sat in a separate area. Journal on iPad supports handwriting with Apple Pencil. — [9to5Mac](https://9to5mac.com/2025/06/17/apples-journal-app-is-coming-to-ipad-and-mac-with-big-upgrades/); [TechRadar iPadOS 26](https://www.techradar.com/tablets/ipad/ipados-26-adds-the-iphones-journal-app-to-ipad-and-i-think-it-makes-total-sense)
- **Day One audio:** A Premium feature. Recordings run up to 3 hours, and transcription is limited to 10-minute recordings, needs internet, and is iOS only. — [Day One audio recording guide](https://dayoneapp.com/guides/audio-recording/)
- **Todoist:** Comments can include files (5 MB attachments per one help article) and audio recordings. — [Todoist help](https://todoist.com/help/articles/205348311-Comments-and-Files); [Todoist task view](https://todoist.com:443/help/articles/use-the-task-view-to-manage-tasks-in-todoist-eDeRDO0C)
- **Things checklists:** Valued for multi-step tasks, and Return moves straight to the next item. — [Curtis McHale](https://curtismchale.ca/2019/02/11/this-is-not-a-complete-review-of-things-3)
- **Voice journaling caution:** One indie developer's informal test of voice journaling found people felt capture was work and lacked a reason to return. This is anecdotal. — [Indie Hackers](https://www.indiehackers.com/post/i-tested-a-voice-journaling-app-idea-on-our-own-tool-the-result-was-uncomfortable-4f58c4d8fb)

### Inferences
- For a v1 Notes section on a planner idea, text plus a photo is the highest-value pair. A voice note with on-device transcription is a strong second. Checklists probably overlap with the planner's own sub-steps.

### Gaps
- I found no data ranking how often each rich-content type is used on phones.

## 6. Published data on what drives retention of journaling and notes habits

### Takeaway
Hard data is thin. The best-documented findings come from adjacent logging apps. Only 3% of 190,000 food-journal downloads were used past one week, and social comparison drove people away rather than retaining them. A student survey found that more than half had tried and abandoned journaling, mostly because they forgot or lacked time. Apple and Day One both ship streaks, but I found no published evidence that streaks improve retention. Commentators say the feeling that a missed day is a failure is a reason people quit.

### Cited Findings
- **Food journaling:** Only 3% of 190,000 downloads of a food-journal app led to use beyond one week. Among 141 current and lapsed users, social features backfired: some quit when friends stopped, others because friends' success made them feel behind. — [Big Think, on Felicia Cordeiro's research](https://bigthink.com/ideafeed/why-so-many-people-quit-food-logging-apps-in-the-first-week)
- **Student survey (n=158):** More than half had tried to form a journaling habit and given up. The main reasons were forgetting and lack of time. — [Daily Princetonian, 2018](https://dailyprincetonian.com/article/2018/02/journal-entries)
- **General apps (2016 Localytics):** 23% of users abandon an app after one session. This data is dated. — [App Developer Magazine](https://appdevelopermagazine.com/app-user-abandonment-numbers-drop-slightly-year-to-year/)
- **Streak features in the leading apps:** Day One has a Streak widget and calendar, and in 2025 fixed "streak miscalculations". Apple Journal has daily and weekly streaks, longest-streak and longest-gap stats, and streak reminders. — [Day One widgets](https://dayoneapp.com/?p=2118); [APKMirror Day One 2025.19](https://www.apkmirror.com/apk/automattic-inc/day-one-journal/day-one-journal-private-diary-2025-19-release/); [AppleInsider](https://appleinsider.com/inside/ios-18/tips/how-to-use-search-and-other-new-features-in-the-ios-18-journal-app/%3Ca%20href=)
- **Choice of weekly streaks:** Apple Journal lets users switch between daily and weekly streak views. That softens the daily pressure, but it is still a scoring device. — [Aditya Darekar](https://adityadarekar.substack.com/p/one-year-with-the-apple-journal-app)
- **Weak source, unverified:** A claimed UXCam 2026 figure of 4% average day-30 retention, and 12–18% for top productivity apps. — [LearnPath blog](https://learnwithpath.com/blog/how-to-track-study-progress-without-abandoning-the-app)

### Inferences
- "Forgetting" is the most-cited reason for quitting, and attached notes answer it structurally: the note lives where the user already goes, on the idea. This argues for placement over reminders.
- Given the brief (no scoring, no guilt), streaks, longest-gap stats and streak reminders, which both leaders ship, should be deliberately left out. Calm alternatives are passive cues: a date trail and "last noted 5 days ago" as plain fact.

### Gaps
- I found no Day One or Apple published data on retention drivers, and no peer-reviewed study on digital journaling-app retention specifically.
- Apple's "Build a journaling habit" support page did not render, so the exact streak rules (what counts as a break) are unconfirmed.
