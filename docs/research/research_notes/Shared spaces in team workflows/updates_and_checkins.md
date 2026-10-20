# Updates, check-ins, notes and recognition in shared work (for Budge 2 Spaces)

Scope: how small-group tools keep people informed about shared work without noise or surveillance. Researched October 2026. About 18 searches and fetches. Most product sources are vendor docs or blogs, so treat "it replaced meetings" claims as self-reported.

## Activity and update design: digests vs real-time, unread, catch-up views

### Takeaway
The tools that hold up well do three things. They split "things addressed to you" from "things that happened", deliver the second as a batched digest, and give people a way to park items without faking unread state. Field evidence favours batching a few times a day. Hourly batching barely helped, and turning notifications off entirely raised anxiety and FOMO.

### Cited Findings
- **Basecamp Hey! menu.** Basecamp added "Don't Forget", ported from HEY. You hover a notification in the Hey! menu, tap an icon, and it moves to a "Don't Forget" section. Fried calls the common workaround of re-marking items unread a hack. — [37signals Updates](https://updates.37signals.com/post/new-recurring)
- **Basecamp merge reversed.** A 2020-era Basecamp redesign merged Pings, Hey! and Campfire into one menu. After customers objected, Pings got its own menu back. Direct conversation and ambient activity need different places. — [Signal v. Noise](https://signalvnoise.com/svn3/the-pings-menu-is-back/)
- **Mentions get buried.** A public Basecamp proposal says an important @mention gets lost among "to-do added" and "card moved" items, which makes Basecamp seem noisy. It proposes a "New mentions" section at the top of Hey! and renaming "New for you" to "New activity". I could not confirm whether this shipped. — [Basecamp public doc](https://public.3.basecamp.com/p/4TemZcvY5sEiTrgFqtTpvmMg)
- **37signals on badges and stickiness.** The team avoids notification counts and badges "unless we absolutely can't avoid them". They prefer non-sticky interfaces that let people finish and move on. — [37signals via Goodreads blog mirror](https://www.goodreads.com/author_blog_posts/20086693-how-we-achieve-simple-design-for-basecamp-and-hey)
- **Linear Pulse (April 2025).** A feed of project and initiative updates with three tabs: "For me" (projects you subscribe to or belong to), "Popular" and "Recent". An AI summary arrives in your Linear Inbox daily or weekly, set per user, and there is an audio version, "Daily Pulse". Admins enable it, and it is on all plans. — [Linear changelog](https://linear.app/changelog/2025-04-16-pulse)
- **Pulse on mobile (November 2025).** Pulse reached iOS and Android, with comments and emoji reactions on updates and a project activity indicator. — [Linear changelog](https://linear.app/changelog/2025-11-13-pulse-on-mobile)
- **Custom Pulse feeds.** Linear lets users build custom feeds for a subset of project and initiative updates. — [Linear Monitor page](https://linear.app/monitor)
- **GitHub's two classes.** GitHub sorts notifications into *participating* and *watching*.
  - Participating: you were @mentioned, assigned, or you opened or commented on the thread.
  - Watching: activity in repositories you watch.
  - Custom watch settings filter by event type. — [GitHub Docs](https://docs.github.com/en/enterprise/2.14/user/articles/about-notifications); [subscriptions](https://docs.github.com/en/subscriptions-and-notifications/how-tos/managing-subscriptions-for-activity-on-github/viewing-your-subscriptions)
- **Notion.** The Inbox collects workspace updates grouped by page. Each page has its own Updates tab listing its changes. "Follow this page" opts you into edit alerts in the sidebar and by email. — [Notion Help](https://Notion.com/help/updates-and-notifications); [Notion guide](https://www.notion.com/en-gb/help/guides/tips-to-keep-your-teams-notion-pages-up-to-date)
- **Batching field experiment.** Fitz, Kushlev et al. 2019, *Computers in Human Behavior*: randomized, 237 participants, 2 weeks.
  - Notifications batched 3 times a day (9am, 3pm, 9pm) left people more attentive, more productive, in a better mood, less stressed and more in control.
  - Hourly batching gave few benefits.
  - No notifications at all gave few benefits and more anxiety and FOMO.
  - Outcomes were self-reported and short-term. — [Springer Nature community summary](https://communities.springernature.com/posts/batching-notifications-can-improve-attention-well-being-and-productivity); [Duke Scholars](https://scholars.duke.edu/publication/1402953); [Georgia Tech Work21](https://work21.gatech.edu/?p=402)
- **Cost of interruptions.** Gloria Mark found 81.9% of interrupted work was resumed the same day, on average after 23 min 15 s, with about two other tasks in between. People interrupted themselves almost as often as others did. The underlying peer-reviewed work is CHI 2005 and CHI 2008 ("The Cost of Interrupted Work"). — [Gallup interview](https://news.gallup.com/businessjournal/23146/too-many-interruptions-work.aspx); attribution caveat in [thisandthat.chat](https://www.thisandthat.chat/pt-br/blog/fragmented-attention-statistics/)

### Inferences
- **Two lanes, matching Budge's plan.**
  - A small direct lane for things that need you: a point assigned to you, or a note that names you.
  - A digest lane for ambient activity, for example "Sam added Groceries and 3 steps to Weekend trip".
  - The Basecamp and GitHub history shows that mixing the lanes buries mentions.
- **Digest timing.** A per-user daily or weekly digest (as in Linear) or a few fixed times a day (Fitz) fits the evidence. Real-time pushes for ambient edits do not.
- **No unread counts.** Skip numeric badges on Updates. Use a quiet "new since you last looked" marker on folders instead, so viewing a folder settles it, with no "mark all read" chore.
- **A "keep for later" action.** Something like Don't Forget avoids the fake-unread hack.

### Gaps
- I found no first-party design write-up for Figma's or Google Docs' "changed since you last viewed" views. Searches returned nothing usable, so their exact behaviour is unverified here.
- I found no designer-authored rationale from Linear about Inbox noise choices beyond the Pulse changelog.

## Written check-ins and async stand-ups

### Takeaway
Recurring written questions (Basecamp Automatic Check-ins, Geekbot, Range) are credibly reported to replace status meetings and leave a skimmable record. All of that evidence is self-reported by vendors or customers. Practitioners note the failure modes: muted bots, "management reads it and engineers ignore it", and mood dashboards that can become monitoring. For a calm shared-space app the transferable part is the asynchronous, skimmable record, not a mandatory recurring question.

### Cited Findings
- **Basecamp's own check-ins.** 37signals asks "What did you work on today?" daily at 5pm, "What are you planning on working on?" on Monday mornings, and "Learned anything new lately?" monthly. The feature supports daily, weekly or monthly schedules, chosen people, a set time of day, comments on answers, and a digest roll-up. It is pitched as a replacement for status meetings that "keeps a permanent record". — [Signal v. Noise](https://signalvnoise.com/svn3/what-did-you-learn-at-work-today); [Basecamp feature page (now 404)](https://basecamp.com/features/automatic-check-ins)
- **Wildbit.** Wildbit replaced weekly video meetings with automated check-ins in Basecamp and Slack and reports "a huge impact at reducing meetings". — [Wildbit blog](https://wildbit.com/blog/fewer-meetings-courtesy-of-automated-check-ins)
- **Social prompts.** Users also run non-work prompts such as "What are you reading?", and some treat their answers as a personal diary. — [Zeldman](https://zeldman.com/2017/02/18/automatic-check-ins-old-personal-web/)
- **Hill charts as status without asking.** In Basecamp hill charts, a person drags a dot from "unknown" through "known" to "done". The status is "human generated, not computer generated". Snapshots let others see progress without "peppering the team with questions", and others can comment on or Boost an update. — [Signal v. Noise](https://signalvnoise.com/svn3/new-in-basecamp-see-where-projects-really-stand-with-the-hill-chart); [Basecamp](https://basecamp.com/hill-charts); [Shape Up](https://Basecamp.com/shapeup/4.0-appendix-01)
- **Range.** Each check-in opens with a red/yellow/green mood plus an optional emoji or note. Managers can view a team dashboard and get Slack or Teams alerts when a teammate shares a feeling. "Flags" cover blockers, help requests and thanks. — [Range FAQ](https://faq.range.co/en/articles/6742544-share-your-mood-in-a-check-in); [Range mood sharing](https://www.range.co/product/mood-sharing); [Range check-ins](https://www.range.co/product/check-ins)
- **Muted bots.** A competitor's founder says their 9am standup bot was muted by half the team and became a channel "management checked and engineers ignored". This is one anecdote from a vendor of an alternative. — [Product Hunt (Surfboard)](https://www.producthunt.com/p/surfboard-2/surfboard-3)
- **Labour cost.** A competitor notes async standups are labour-intensive and rely heavily on human input. — [Stepsize](https://www.stepsize.com/blog/geekbot-alternatives-comparing-async-daily-standup-software)
- **Analytics as a selling point.** A review of StandIn advertises it as deliberately *not* surveillance-style analytics, which implies some tools in the category do offer that. — [Makerstack](https://makerstack.co/reviews/standin-review/)
- **Pricing.** Geekbot is free up to 10 users, then $2.50 per active participant per month. Status Hero is about $3 per user per month. — [Stepsize](https://www.stepsize.com/blog/geekbot-alternatives-comparing-async-daily-standup-software)

### Inferences
- In a friends, family or small-group Space, a recurring "what did you do?" question would read as obligation or reporting to a boss.
- The calmer equivalent is that notes and steps already *are* the record. The digest summarises them, and nobody is asked to report.
- If a prompt ever exists it should be:
  - opt-in per Space;
  - social or reflective rather than accountability-shaped;
  - free of "who hasn't answered" lists.
- Mood or red-yellow-green dashboards that alert someone else about a person's feelings are a clear surveillance risk for Budge. Avoid them.

### Gaps
- I found no independent (non-vendor) study measuring whether async check-ins actually reduce meeting time.
- I found no data on Friday or 15Five specifics, and no independent critique of Geekbot or Status Hero beyond anecdotes.

## Per-item notes and comments: author and time, mentions, reactions as acknowledgement

### Takeaway
Lightweight acknowledgement sharply cuts follow-up chatter: emoji reactions in Slack, Boosts in Basecamp. The evidence is company-reported, not controlled. The design lesson from Basecamp Boosts is that an acknowledgement must stay attached to the item, be visible to the group, and *not* generate a notification of its own. Mentions belong in a separate high-priority lane.

### Cited Findings
- **Slack's reactions.** After launching emoji reactions, Slack saw fewer internal messages; before them, "messages begot more messages: replies, questions, acknowledgment". Reactions replaced an informal five-replies-per-thread cap. Teams settled on conventions such as :eyes: for "I'm on it" and ✅ for "done". This is company-reported (2016 blog), not research. — [Slack blog](https://slack.com/intl/en-in/blog/productivity/some-of-the-ways-we-use-emoji-at-slack)
- **Basecamp Boosts.** Boosts are reactions of up to 12 characters, emoji included, attached to the original item. 37signals calls them "a low-ceremony way to share support or say something without triggering noisy notifications". They are now available on Campfire chats and Pings too. — [37signals Updates](https://updates.37signals.com/post/new-in-basecamp-direct-replies-boosts-on-campfires-and-pings); [Basecamp Learn](https://basecamp.com/learn)
- **Criticism of Boosts.** One opinion piece says a Boost alerts only the recipient, so teammates can't see it, and each Boost sent a separate email. A Discourse user found Boosts more fatiguing than plain reactions. — [BlitzMetrics](https://blitzmetrics.com/?p=97086); [Discourse Meta](https://meta.discourse.org/t/testing-boosts-on-meta/399835/78?tl=en)
- **Mentions as a separate class.** GitHub treats @mentions and assignments as "participating" notifications, distinct from "watching" activity. — [GitHub Docs](https://docs.github.com/en/enterprise/2.14/user/articles/about-notifications)
- **Comments on updates.** Linear Pulse and Basecamp hill-chart and check-in updates support comments and reactions on the update itself, which keeps discussion attached to the thing. — [Linear](https://linear.app/changelog/2025-11-13-pulse-on-mobile); [Signal v. Noise](https://signalvnoise.com/svn3/new-in-basecamp-see-where-projects-really-stand-with-the-hill-chart)

### Inferences
- **Notes stay flat and dated.** Budge's dated notes with author and time match the Basecamp and Linear pattern. Flat, dated notes per folder suit small groups better than nested threads, though this is an inference with no direct source.
- **One "seen it" reaction per note.**
  - It sits on the note and is visible to the Space.
  - It never notifies anyone and never rolls into the digest as its own line.
  - Optionally it appears in the digest as a count ("2 people reacted").
- **Mentions or assignment go in the direct lane, once.** Later edits to the same note should not re-notify.

### Gaps
- I found no peer-reviewed study quantifying how much reactions reduce follow-up messages. Slack's claim is anecdotal.
- I found no sourced material on "resolve comment" conventions (Google Docs, Figma) within this budget.

## Handoffs, assignment and polite nudging

### Takeaway
I found little direct design writing on nudge etiquette within this budget. The strongest relevant pattern is Basecamp's: status shown on the item by the person doing the work (hill charts, check-ins), so others don't need to ask "how's it going?". Asking is the step that turns into nagging.

### Cited Findings
- **Status without asking.** Hill charts exist so people can see where work stands "without peppering the team with questions", and the status is set by a human rather than computed. — [Signal v. Noise](https://signalvnoise.com/svn3/new-in-basecamp-see-where-projects-really-stand-with-the-hill-chart)
- **Calm-by-default communication.** 37signals argues against "fear of missing out" culture. In their view, real-time chat breeds constant partial attention, and people *should* be missing out on most things. — [Quartz excerpt of *It Doesn't Have to Be Crazy at Work*](https://qz.com/work/1412529/fomo-is-not-a-useful-concept-at-work) (page returned 403 to fetch; summary via search snippet)
- **Thanks and help in check-ins.** Range "Flags" let people mark a blocker, ask for help, or say thanks inside a check-in, rather than via a separate ping. — [Range check-ins](https://www.range.co/product/check-ins)

### Inferences
- Assignment of a scheduled point should notify the assignee once, worded plainly, for example "Sam asked you to take Pick up cake (Sat)".
- Reassigning should tell both people once.
- Nudges, if they exist at all, should come from the system, should be time-based near the point's date, and should go only to the assignee. They should never say "Sam is waiting on you".
- Sender-triggered "remind them" buttons risk passive aggression and are best omitted. This is inference, not sourced.

### Gaps
- I found no sourced research or design posts on "waiting on" states or polite reminder wording (e.g. Asana or Linear reminders). This needs a follow-up search.

## Recognition: celebrating completed shared work

### Takeaway
Gallup and Workhuman link high-quality recognition to much lower turnover and loneliness. Their emphasis is on recognition that is specific and personal, not volume. Product celebrations work when they are rare, surprising and opt-in (Asana's unicorn shows up at random, not on every task).

### Cited Findings
- **Gallup and Workhuman, September 2024.** The study followed more than 3,400 employees from 2022 to 2024.
  - Those who got high-quality recognition in 2022 were 45% less likely to have left by 2024.
  - 55% of U.S. employees get no recognition, or none meeting any of the five "pillars".
  - Meeting one pillar went with 2.9 times the likelihood of engagement.
  - Meeting four or more pillars went with 66% lower odds of daily loneliness and 4.4 times the odds of strongly agreeing their job gives purpose. — [Business Wire](https://www.businesswire.com/news/home/20240918942631/en/New-Workhuman-and-Gallup-Research-Finds-Recognition-in-the-Workplace-Could-Prevent-45-of-Voluntary-Turnover); [Gallup PDF](https://gallup.com/file/analytics/650651/Gallup-Workhuman-Human-Centered-Workplace-Press-Release.pdf); [NPR/OPB](https://www.opb.org/article/2024/09/19/want-to-keep-good-workers-praise-them-a-new-study-finds/)
  - Workhuman sells recognition software, so it has a commercial interest in these findings.
- **Asana celebrations.**
  - They began as an April Fool's joke, and three more creatures joined in 2016.
  - They do not appear on every completion; finish a few tasks in a row and one *might* appear.
  - They are an opt-in display setting.
  - Google Design frames the surprise as what keeps them delightful. — [Asana blog](https://asana.com/inside-asana/new-celebrations); [Google Design](https://design.google/library/namaste-deadlines-asana-productivity); [Zapier](https://zapier.com/blog/asana-celebrations/)

### Inferences
- When a shared folder or checklist is completed, a single gentle group moment fits the evidence (quality and surprise over volume): "Weekend trip: all done 🎉", visible to the Space.
- Recognition should be about the shared thing, not per-person tallies such as "Sam did 12 steps".
- Leaderboards or "top contributor" lines would break the "never score or compare people" rule.

### Gaps
- I found no 2025–2026 Gallup or Workhuman follow-up.
- I found no research directly on performative or "forced" kudos, such as public kudos channels. This needs a follow-up.

## Privacy and trust: what members should see about each other

### Takeaway
Read receipts and presence indicators create social pressure and anxiety in the research available, and users want control over them. Microsoft's 2020 Productivity Score reversal shows per-person activity metrics read as surveillance even when not intended that way. Budge should show *what* changed and *who* wrote it, never *who looked*, *when someone was last active*, or per-person counts.

### Cited Findings
- **Read-but-unanswered.** Kato, Ozawa and Kato, ACHI 2018: a survey of 213 female Japanese college students found negative feelings arise sooner when a message is read but unanswered than when it is unread. — [ACHI 2018](https://personales.upv.es/thinkmind/ACHI/ACHI_2018/achi_2018_9_10_20029.html)
- **Avoidance and checking.** Lynden and Rasmussen 2017, mixed methods: read receipts were tied to avoidance strategies, more frequent app checking, and anxiety. — [MedieKultur/JMCC](https://tidsskrift.dk/mef-journal/article/view/28781)
- **Tunable receipts.** Hoyle et al. (likely CHI 2017) surveyed both senders and recipients on privacy and anxiety in messaging and motivate tunable read receipts. The venue is not stated on the PDF. — [Hoyle PDF](https://www.cs.oberlin.edu/~rhoyle/papers/hoyle-chi17.pdf)
- **Wanting control.** A UVA undergraduate thesis found even low-anxiety users feel distress under read-receipt pressure, and most want control over the feature. This is student work and lower weight. — [UVA Libra](https://libraetd.lib.virginia.edu/public_view/cv43nx68f)
- **Silence as power.** A 2026 conceptual paper frames read receipts as a "micro-power" practice and links prolonged silence to anxiety. — [Information & Media](https://journals.vu.lt/IM/en/article/view/46449)
- **Workplace FOMO.** Budnick, Rogers and Barber 2020 (*Computers in Human Behavior*) found workplace FOMO is distinct from general FOMO and predicts burnout and more message-checking. — [Southern CT bibliography](https://libweb.southernct.edu/authors/bibliography/785QUPP7)
- **Presence as a social cue.** Commentary argues an "online" dot becomes a social signal of availability and makes delays read as statements. This is opinion. — [The Friday Times, Sept 2026](https://thefridaytimes.com/15-Sep-2026/green-dot-never-clocks-permanent-availability-became-social-obligation)
- **Implicit status.** Reader highlights from *It Doesn't Have to Be Crazy at Work* say status should be implicit and that pressure to broadcast whereabouts should ease. The exact book wording is not verified. — [Goodreads highlight](https://www.goodreads.com/notes/39674332-it-doesn-t-have-to-be-crazy-at-work/15846022-madeleine/cbfb2c7d-2893-4148-84d0-93fff7a719fb)
- **Microsoft Productivity Score (November 2020).**
  - It exposed per-employee data on 73 measures, such as email frequency and camera use.
  - A privacy researcher called it a "full-fledged workplace surveillance tool".
  - On 1 December 2020 Microsoft removed user names and moved to organisation-level aggregates.
  - The underlying data collection continued. — [PCWorld](https://www.pcworld.com/article/3599142/microsoft-tweaks-its-productivity-score-removing-employee-names-to-preserve-privacy.html); [ITPro](https://itpro.com/software/microsoft-office/357961/microsoft-to-anonymise-productivity-score-feature-after-user); [RCP Mag](https://rcpmag.com/Articles/2020/12/01/Microsoft-Productivity-Score-Privacy.aspx)
- **Range's mood alerts.** Managers can be alerted when a teammate shares a mood. This is a feature design that could be read as monitoring, though Range frames it as support. — [Range mood sharing](https://www.range.co/product/mood-sharing)

### Inferences
- **Show:** the author and date on each note and step, who added or completed something (inside the digest), and who a point is assigned to.
- **Don't show:**
  - read receipts or "seen by" on notes;
  - last-active or online indicators;
  - per-person completion counts, streaks or stats;
  - "hasn't opened this Space in X days".
- An opt-in "seen it" reaction is the acknowledgement path, because the member chooses to signal it rather than being observed.

### Gaps
- I found no venue-verified CSCW paper on presence or awareness pressure in small shared workspaces within this budget. An ACM DL search on "awareness" and "read receipts" would strengthen this section.
- I found no research specific to family or friend shared to-do apps, as opposed to workplace or messaging.
