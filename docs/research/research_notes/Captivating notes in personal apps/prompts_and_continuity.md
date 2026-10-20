# Prompts and continuity: how habit, mood and reflection apps ask for short notes and keep people coming back

Scope note: research done 2026-10-20 with about 18 tool calls. Primary sources are Duolingo's own blogs, Apple Support, Headspace, Yale, peer-reviewed papers (JCR, OBHDP, JMIR, CHI EA). Much of the app-behaviour detail for Finch, Daylio, Stoic and Streaks comes from App Store listings, reviews and community posts, and is flagged where weaker. I found nothing usable on Reflectly or Bearable (see Gaps).

## 1. When and how apps ask for a note (trigger, length, format, skippability)

### Takeaway
The calm pattern is the same across the best mood and reflection apps. A tap-level marker (mood, quadrant, emotion word) comes first, then optional context tags, then an optional free-text, photo or voice note. Prompts arrive either on a user-chosen schedule or at a natural bookend (morning or evening), not on every open. The written note is almost never required, and it is placed after the marker so the marker counts as a complete entry on its own.

### Cited Findings
- **Apple State of Mind (Health / Mindfulness, iOS 17+, watchOS 10+):**
  - There are two log types, "Log how you're feeling right now" (a momentary emotion) and "Log how you've felt overall today" (a daily mood).
  - You set the feeling on a slider or with the Digital Crown, then optionally add descriptive words and "the biggest factors" affecting you. — [Apple Watch User Guide](https://support.apple.com/en-bw/guide/watch/log-your-state-of-mind-apd7de0f5610/11.0/watchos/11.0)
  - The iPhone scale runs from Very Unpleasant to Very Pleasant with Neutral in the middle. — [WhistleOut iOS 17 mental health guide](https://www.whistleout.com/CellPhones/Guides/ios-17-mental-health-features)
  - Reminders are opt-in, during the day and at end of day, and Apple suggests logging at least twice a day. — [Apple Watch User Guide](https://support.apple.com/guide/watch/apd7de0f5610/watchos)
  - On iPhone the history lives under Health > Browse > Mental Wellbeing > State of Mind, charted by week, month, 6 months or year. It can be set against daylight, sleep, exercise and mindful minutes. — [Apple Watch User Guide](https://support.apple.com/guide/watch/apd7de0f5610/watchos)
- **How We Feel (Yale Center for Emotional Intelligence, nonprofit, led by Marc Brackett):**
  - Check-ins follow a user-built schedule of reminders, as many per day as you want. — [Reysu newsletter review](https://reysu.beehiiv.com/p/howwefeel)
  - First you pick one of four Mood Meter quadrants by energy and pleasantness, coloured yellow, red, blue and green. Then you pick a specific emotion word. — [Yale Medicine](https://medicine.yale.edu/news-article/the-how-we-feel-app-helping-emotions-work-for-us-not-against-us/)
  - After that come optional context tags (what you were doing, who with, where) and an optional note, photo or voice memo. A reviewer says a check-in takes about 10 seconds. — [Reysu](https://reysu.beehiiv.com/p/howwefeel); [The Black and White](https://theblackandwhite.net/82061/opinion/emotional-regulation-a-look-into-the-how-we-feel-app/)
  - Home Screen widgets are used to support consistency. — [Reysu](https://reysu.beehiiv.com/p/howwefeel)
  - Data stays on the device unless the user opts in to share anonymised check-ins for research. — [Reysu](https://reysu.beehiiv.com/p/howwefeel)
- **Daylio:**
  - The entry is a mood tap plus icon-based activities chosen from a large icon/emoji library, so the app is built around minimal writing.
  - A note, writing templates, up to 3 photos or a voice memo are optional additions. — [Wikipedia: Daylio](https://en.wikipedia.org/wiki/Daylio); [IntuitionLabs profile](https://intuitionlabs.ai/software/telepsychiatry-digital-mental-health/mood-tracking-and-journaling/daylio)
  - Daylio also uses a daily streak, push notifications and achievements. Source quality is moderate: a third-party profile. — [IntuitionLabs](https://intuitionlabs.ai/software/telepsychiatry-digital-mental-health/mood-tracking-and-journaling/daylio)
- **Stoic:**
  - The app is built around morning and evening routines, preparing for the day in the morning and reflecting on it in the evening.
  - It serves daily prompts, and the evening includes a habit tracker so actions are reviewed alongside the reflection.
  - Newer AI features add "personalized reflections, writing analysis, and smart notifications". — [App Store: Stoic](https://apps.apple.com/us/app/journal-habit-tracker-stoic/id1312926037?l=pt-BR)
  - A third-party review says the daily questions come from three sets, two of them paywalled. — [MobileSyrup](https://mobilesyrup.com/?p=634178)
- **Finch:**
  - Reflections are guided check-ins. If you choose a sad face, the app can follow up and ask you why, which a user credits with helping them name feelings. — [user blog, chiltonm](https://chiltonm.bearblog.dev/everyone-i-know-is-addicted-to-the-bird-app/)
  - Reviewers describe the journaling and check-ins as aimed at motivation and calm, not treatment. — [Headway review](https://makeheadway.com/blog/finch-app-review/)
- **Duolingo (action-first, no note):** a single lesson is the unit that extends the streak (see section 2). Duolingo shows that a minimal action, not a reflection, can carry continuity. — [Duolingo blog: Improving the streak](https://blog.duolingo.com/improving-the-streak)

### Inferences
- Three triggers dominate:
  - a user-chosen schedule (How We Feel, Apple State of Mind reminders)
  - a time-of-day bookend (Stoic morning/evening, Apple "overall today")
  - right after an action (Stoic's evening habit review; Finch's follow-up after a mood tap)
- The "momentary vs whole day" split in Apple's design fits a planner well. A note on a single completed task is "momentary". An end-of-day note is "overall".
- Making the marker the complete entry and the note an optional extra is the consistent low-pressure pattern. A follow-up question appears only when the marker suggests there is something to say (Finch's sad-face follow-up). That is a model for "touch only when meaningful".

### Gaps
- I could not confirm the current (2026) Daylio reminder defaults, Headspace or Calm post-session reflection prompts, or Reflectly's and Bearable's prompt flows. The searches returned nothing usable for Reflectly or Bearable.
- Third-party guides disagree on where Apple State of Mind logging happens (Watch Mindfulness app vs iPhone Health). Both appear to exist, but I did not verify the current iPhone flow on an Apple page.

## 2. Continuity mechanics: streaks, freezes, pixels, pauses, totals; data and criticism

### Takeaway
Duolingo's own data shows streaks drive retention, especially when the bar to extend them is low (one lesson) and there is a safety net (freezes). Independent experiments show that a broken streak demotivates more than an equal gain motivates, and that reminders about broken streaks make users feel like failures. The calmer alternatives that exist in shipping apps are pausing (Finch), forgiving rules (Streaks' 2-Day Rule, freezes), total-day counts (Ten Percent Happier's "Mindful Days"), whole-year calendars (Year in Pixels), and reframing the number as "encouragement rather than judgment" (Headspace).

### Cited Findings
- **Duolingo, lowering the bar.** Separating the streak from the daily goal, so that one lesson extends it, gave:
  - +3.3% relative day-14 retention
  - +1% daily active learners
  - +10.5% daily learners on a streak within 20 days (+19% for new learners)
  - "over 40%" more learners on a 7+ day streak
  - The trade-off was that fewer learners hit their daily goals.
  - Learners on a 7-day streak are 2.4x more likely to come back the next day. — [Duolingo blog: Improving the streak](https://blog.duolingo.com/improving-the-streak)
- **Duolingo, safety net and celebration:**
  - Allowing up to 2 equipped Streak Freezes raised daily active learners by +0.38%, and the post says it did not lead to more days off.
  - A milestone animation raised new-learner 7-day retention by +1.7%.
  - 7-day streakers are 3.6x more likely to finish a course.
  - Freezes are refilled with gems (400 gems in a screenshot, with the copy "Protect your 3 day streak!"). That is a monetised loss-aversion surface. — [Duolingo blog: How the streak builds habit](https://blog.duolingo.com/how-duolingo-streak-builds-habit)
  - Duolingo openly says many learners are "highly averse to losing" their streak, and that the motivation changes with streak length. — [Duolingo Making: how streaks keep learners committed](https://making.duolingo.com/how-streaks-keep-duolingo-learners-committed-to-their-language-goals)
- **Independent experimental evidence (Silverman & Barasch):**
  - Breaking a streak is "especially demotivating": people lose the behaviour and also feel they failed the goal. The authors explain this through loss aversion.
  - Streaks raise commitment most for difficult goals.
  - Reminders about broken streaks can make users feel like they are failing.
  - Even "fixed" streaks still motivate.
  - Published in Journal of Consumer Research (doi 10.1093/jcr/ucac029) and Organizational Behavior and Human Decision Processes (doi 10.1016/j.obhdp.2023.104281). — [Earth.com summary](https://www.earth.com/news/streaks-can-be-a-powerful-tool-for-motivation)
- **HCI evidence (Renfree et al., CHI EA 2016, "Don't kick the habit"):** reminders and streaks support repetition but create dependency on the app. Users often abandon the app and then drop the behaviour too. — [Northumbria research portal](https://researchportal.northumbria.ac.uk/en/publications/dont-kick-the-habit-the-role-of-dependency-in-habit-formation-app/)
- **Lapsing as normal (Epstein et al., UbiComp 2016):** a survey of 141 people who had lapsed in Fitbit use found three use patterns and four perspectives on lapsing. I could not extract the full text. — [UW PDF](https://homes.cs.washington.edu/~jfogarty/publications/ubicomp2016.pdf)
- **Headspace's own framing:**
  - The streak should be "a form of encouragement rather than judgment". The article adds "We all miss days, and that's okay".
  - You "lose none of the benefits of meditation when we lose the run streak".
  - It tells of people crying over an unintended break, and of one member at about 1,500 days who reset to zero on purpose to stop fixating.
  - It warns the streak can become "a reminder of days missed". — [Headspace: Building a meditation practice](https://www.headspace.com/articles/building-a-meditation-practice)
- **Calm** still describes a consecutive-day streak next to total mindful minutes in the Profile tab. The page is undated. — [Calm Help Center](https://support.calm.com/hc/en-us/articles/115005140414-Daily-Calm)
- **Ten Percent Happier** shows "Mindful Days", a total count of days practised, next to a streak the user can set to weekly or daily. That is a total-count alternative and a looser cadence. The source was a search-result snippet; the support page now returns 404. — [Ten Percent Happier support (via search)](https://support.tenpercent.com/article/114-mindful-days-statistics-in-your-app-profile)
- **Finch "App Pause":**
  - Users pick a pause length, and the streak is kept and resumes only when they manually unpause.
  - The team defended it as pressure relief for people who are struggling. Some community members called it a recipe for avoidance. — [r/finch team comment (mirror)](https://lr.in.psf.lt/r/finch/comments/1k1ik78/app_pause/mnn7niv/?context=3)
  - Reviewers say a skipped day in Finch "feels more like a pause than a failure". — [Headway review](https://makeheadway.com/blog/finch-app-review/)
- **Streaks (Crunchy Bagel):**
  - Missing a task resets the counter to zero. — [Headway review of Streaks](https://makeheadway.com/blog/streaks-app-review/)
  - A "2-Day Rule" allows a miss on negative tasks, and the "2" indicator now appears only after an allowed miss. — [App Store: Streaks](https://apps.apple.com/jo/app/id963034692)
- **Year in Pixels (Daylio and others):** one coloured dot per day across the whole year, exportable as an image. Gaps simply show as empty cells, not as a broken count. — [Wikipedia: Daylio](https://en.wikipedia.org/wiki/Daylio); [App Store: Year in Pixels – Mood Analyser](https://apps.apple.com/py/app/year-in-pixels-mood-analyser/id1493145094?l=en-GB)
- **Reminders and adherence (clinical):**
  - A 2026 JMIR Mental Health meta-analysis (77 studies, 17,123 participants, mood monitoring in depression and bipolar disorder) found that reminders were associated with lower adherence and higher attrition.
  - The authors warn this may be confounded by longer follow-up in the studies that used reminders.
  - Digital monitoring had lower attrition than analogue methods. — [JMIR Mental Health 2026;e83765](https://mental.jmir.org/2026/1/e83765)

### Inferences
- **Pressure tactics to flag:**
  - monetised streak protection ("Protect your 3 day streak!")
  - escalating loss-framed reminders
  - milestone fire animations that raise the stakes of the count
  - broken-streak reminders, which Silverman & Barasch link to feelings of failure
- **Mechanics a no-scoring calm planner can borrow without the anxiety:**
  - total days or total entries, never consecutive
  - a calendar or pixel view where an empty day is simply blank
  - a weekly cadence instead of daily
  - pause by default, so there is nothing to protect
  - Duolingo's lesson that the minimum unit should be tiny. That suggests any check-off with no note required.
- The Renfree dependency finding is a reason not to make continuity depend on the app nagging. Cue the note from the user's own action (completing a habit) rather than from a timer.

### Gaps
- I found no evidence that Calm or Headspace removed streaks. That is unconfirmed, and possibly not true.
- I could not verify the often-repeated claim of a "2021 Computers in Human Behavior study on streak guilt". It came only from vendor blogs, so do not cite it.
- I could not extract the Epstein et al. design recommendations on lapsing and welcome-back flows (PDF text unreadable).
- I found no primary source on Duolingo's current "streak repair / earn back" mechanics or on welcome-back screens in 2026.

## 3. Markers and tags on entries: do quick markers increase note-taking? How are they shown?

### Takeaway
The leading mood apps make the marker (mood colour, quadrant, emoji, activity icon) the entry and the note optional. They show history as colour: Year in Pixels grids, Mood Meter quadrant colours, Apple's pleasant-to-unpleasant charts. I found no controlled evidence that markers increase written notes, only design convergence and reviewer reports that sub-10-second check-ins sustain use.

### Cited Findings
- Daylio entries are built from a mood plus icon activities, "built around minimal writing", with notes and photos optional. History is shown as a colour-coded Year in Pixels. — [Wikipedia: Daylio](https://en.wikipedia.org/wiki/Daylio)
- How We Feel uses the four Mood Meter colours to encode energy and pleasantness, then specific emotion words. The aim is a more nuanced emotion vocabulary. — [Yale Medicine](https://medicine.yale.edu/news-article/the-how-we-feel-app-helping-emotions-work-for-us-not-against-us/); [Reysu](https://reysu.beehiiv.com/p/howwefeel)
- Apple pairs the valence slider with optional descriptive words and "biggest factor" tags, and charts the results over time against health data. — [Apple Watch User Guide](https://support.apple.com/guide/watch/apd7de0f5610/watchos)
- Pixels: Mood Tracker offers custom tags for activities, habits, medication and gratitude, plus notes, on a year grid. — [App Store: Pixels](https://apps.apple.com/us/app/id1668460700)
- A reviewer says a How We Feel check-in takes about 10 seconds. — [Reysu](https://reysu.beehiiv.com/p/howwefeel)

### Inferences
- For a planner, a single optional marker on a habit or task note (a small mood or emoji icon) gives a glanceable timeline without asking for prose. Notes then become an occasional extra layer, not a duty.
- Colour-only timelines must not read as a score. Avoid red for "bad days" or anything that implies a grade, given the constraint that nothing scores the user.

### Gaps
- I found no study measuring whether adding quick markers raises the rate or length of free-text notes. This should be presented as design convention, not evidence.

## 4. Prompt wording: open vs specific questions

### Takeaway
The evidence is thin and mostly practitioner-level. It leans toward specific, concrete, short prompts ("one good thing today", "why?" after a low mood) over a blank "How was your day?", and toward rotating prompts so answers do not go stale. Rigorous comparisons of prompt wording in apps were not found.

### Cited Findings
- **Three Good Things trial.** In a school study of about 600 children aged 8–11, a week of "Three Good Things" left them happier after the week and three months later than a control group who journaled generally about their day. That is a specific prompt beating an open one. — [Berkeley GGIE handout](https://ggie.berkeley.edu/wp-content/uploads/2019/04/GGIE_Three_Good_Things_for_Students.pdf). The study details come through the search summary; the primary paper was not checked.
- **Practitioner advice (lower quality):**
  - "Write specifically, not broadly" is described as the most important instruction.
  - Unchanging lists go stale ("within a few weeks the three things are the same three things").
  - Short entries of genuine specificity beat long rote ones. — [Lifestack blog](https://lifestack.ai/blog/gratitude-journal); [Templacity](https://templacity.com/planning/gratitude-journal-prompts/)
- **Shipping apps use structured, specific prompts:**
  - Stoic: daily rotating prompts tied to morning and evening. — [App Store: Stoic](https://apps.apple.com/us/app/journal-habit-tracker-stoic/id1312926037?l=pt-BR)
  - Apple: "how you're feeling right now" vs "how you've felt overall today", then factors. — [Apple Watch User Guide](https://support.apple.com/en-bw/guide/watch/log-your-state-of-mind-apd7de0f5610/11.0/watchos/11.0)
  - Finch: a "why?" follow-up after a sad face. — [chiltonm blog](https://chiltonm.bearblog.dev/everyone-i-know-is-addicted-to-the-bird-app/)

### Inferences
- For notes on habits and tasks, specific contextual questions tied to the action probably work better than a blank field. Examples: "Anything worth remembering about this?" or "What made it easier today?". Keep the prompts few and rotating, and keep the field skippable with no penalty.

### Gaps
- I found no JMIR or CHI study comparing open and specific journaling prompts on entry rate or quality in apps.
- I could not verify Reflectly's AI prompt approach or its outcomes.

## 5. What users say feels supportive vs naggy

### Takeaway
"Naggy" comes from escalating, guilt-framed reminders, a sad mascot, and loss of a count, with Duolingo as the archetype. "Supportive" comes from forgiveness (pausing, "missing days is okay"), quick optional check-ins, and follow-ups only when relevant (Finch, How We Feel).

### Cited Findings
- **Duolingo users** describe the owl's notifications as starting friendly and becoming "guilt-laden". One says the sad-owl icon makes them feel "guilty enough to open the app", and another says a broken streak makes them "physically anxious". These are anecdotal accounts from blogs and student press. — [Desirability Lab](https://desirabilitylab.com/backfill/backfill-2024-302-duolingo-streak-mechanics); [NNHS Northstar](https://nnhsnorthstar.com/22332/opinions/dastardly-duolingo-addressing-the-birds-reign-of-terror/)
- **Duolingo's "sick" app icon** drew user concern and coverage about how to change it. — [Outlook India](https://outlookindia.com/international/us/duolingos-new-sick-app-icon-why-users-are-concerned-and-how-to-change-it-explained)
- **Headspace** acknowledges that users cry or get furious over broken streaks, and tells them to ignore the streak if it causes anxiety. — [Headspace](https://www.headspace.com/articles/building-a-meditation-practice)
- **Finch** reviewers and users praise the softened guilt ("a pause rather than a failure") and the pause feature. A minority call pausing a route to avoidance. — [Headway](https://makeheadway.com/blog/finch-app-review/); [r/finch mirror](https://lr.in.psf.lt/r/finch/comments/1k1ik78/app_pause/mnn7niv/?context=3)
- **Clinical meta-analytic signal:** reminders were associated with lower mood-monitoring adherence. — [JMIR Mental Health 2026](https://mental.jmir.org/2026/1/e83765)

### Inferences
- **Calm-planner guardrails:**
  - no mascot sadness or icon changes on absence
  - no loss-framed copy
  - at most one optional reminder, set by the user
  - a welcome back that shows what is there, not what was missed
- Silverman & Barasch's point that broken-streak reminders feel like failure argues against any "you missed X days" message at all.

### Gaps
- I did not systematically mine App Store reviews or Reddit for How We Feel, Daylio, Bearable or Reflectly. The sentiment above is anecdotal and weighted toward Duolingo.
