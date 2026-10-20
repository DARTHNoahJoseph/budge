# Collaboration features of shared-task and shared-project apps (2–10 person groups)

Researched 2026-10-20. Sources are mostly official help centers and vendor announcements. Independent review and Reddit sentiment turned out to be thin and low quality in search, so user-sentiment claims are marked as weaker evidence. Several apps on the brief (Monday, FamilyWall, OurHome, Linear cycles, Asana's digest, ClickUp notifications) got little or no primary-source coverage in this pass and are listed under Gaps.

## 1. Which collaboration primitives does each app have?

### Takeaway
Apps fall into three tiers. **Lightweight shared lists** (Apple Reminders, TickTick, Google Keep, Apple Notes, Cozi, Any.do Family) offer invite, edit and sometimes one assignee, and little else. **Mid-weight personal-plus-sharing** (Todoist) adds comments, mentions, per-event notifications and an activity log. **Team tools** (Asana, Trello, Linear, Basecamp, Notion, ClickUp, Monday) add roles, inboxes, watching/subscription models, check-ins and workload views, and the workload/capacity views are the main source of per-person comparison. Basecamp is the clearest example of collaboration designed around calm (scheduled check-ins, Work Can Wait quiet hours, a single Hey! inbox).

### Cited Findings
**Apple Reminders (shared lists)**
- Share flow: open a list, tap Share, then pick a contact or an app (Messages, Mail). Invitees who accept can add, delete and complete items. — [Apple Support 105124](https://support.apple.com/en-US/105124)
- Assignment only works after the list is shared. You tap the Assignment button and pick "the person" (the wording implies a single assignee). To change it you tap the assignee, then Reassign or Remove Assignment. — [Apple Support 105124](https://support.apple.com/en-US/105124)
- Time and location alerts you set are personal: "notifications you set on your reminders aren't shared." In iOS 17 and later, an Early Reminder can alert ahead of an assigned task's due time. — [Apple Support 105124](https://support.apple.com/en-US/105124)
- Under Manage Shared List, each person can turn alerts on or off for items added and items completed by others. On Mac, the assignee is notified when a reminder is assigned to them, and assignment notifications can be muted. — [Apple Support 105124](https://support.apple.com/en-US/105124); [Apple Reminders Mac guide](https://support.apple.com/guide/reminders/remnf1ce7672/mac)
- Invitees need iOS 13+ to see lists created on iOS 13+. No member limit is published. — [Apple Support 105124](https://support.apple.com/en-US/105124)

**Apple Notes (shared notes)**
- Three change views: "Show All Activity" (edit history plus when people accepted the invite), "Show Highlights" (edits marked in the margin with the editor's name and date), and "Show Updates" (changes since your last visit). — [Six Colors, Mar 2026](https://sixcolors.com/post/2026/03/how-to-view-edits-in-notes/); [iPhoneLife](https://iphonelife.com/content/view-edit-history-shared-notes)
- Limits: deletions don't appear to be marked, there is no rollback, the Activity view sits apart from the text, and "seen" state reportedly doesn't sync across devices. — [Six Colors](https://sixcolors.com/post/2026/03/how-to-view-edits-in-notes/)

**Google Keep**
- Collaborators can be added and edits sync in real time. I found no source describing an activity log, highlights or version history. — [ExpertBeacon comparison](https://expertbeacon.com/google-keep-vs-apple-notes-an-in-depth-comparison-for-2024/)

**Todoist (shared projects)**
- Per-event notifications for shared projects, each settable to email, push or both: comments mentioning you; tasks assigned to you; a task you created or assigned being completed or uncompleted; project archived; invite accepted or declined; collaborator left; collaborator removed. Workspace events are separate. — [Todoist Help: Manage notifications](https://www.todoist.com/help/articles/manage-your-notifications-in-todoist-QxQGXkMu)
- Desktop/web alerts have one on/off toggle that works independently of email and mobile settings. Mobile notifications are on by default. — [Todoist Help](https://www.todoist.com/help/articles/manage-your-notifications-in-todoist-QxQGXkMu)
- Daily options: a daily digest email ("personalized productivity stats and today's tasks"), plus a Morning overview and an Evening review push at a time the user picks. — [Todoist Help](https://www.todoist.com/help/articles/manage-your-notifications-in-todoist-QxQGXkMu)
- An activity log, filterable by date, person, project and action, was added for teams in 2016. The vendor framed it as "an unfiltered feed," while notifications are "condensed alerts." I found no current help page confirming its present form. — [TechCrunch, Jun 2016](https://techcrunch.com/2016/06/28/todoist-gets-serious-about-business-with-new-collaboration-features/)
- Karma: points for completed tasks, daily and weekly goals (defaults 5 and 25), streaks, and points lost when tasks are 5+ days overdue. It can be paused. — [Todoist Help: Karma](https://todoist.com/help/categories/features/productivity-and-karma)

**Asana**
- Every task has exactly one assignee and can have many collaborators. The creator and assignee are added as collaborators automatically. Collaborators get notified of updates, but the task does not appear in their My Tasks. — [Asana Guide: Understanding tasks](https://asana.com/ru/guide/help/tasks/understanding-tasks); [Asana Help: assign tasks](https://help.asana.com/s/article/assign-tasks-to-teammates)
- A forum moderator gave the reason for one assignee: ensuring "it's always clear who's responsible." — [Asana Forum](https://forum.asana.com/t/notifications-and-reminders/64375/2)

**Trello**
- Watching a card notifies you about comments, edits, upcoming due dates, moves and archives. Watching a list or board also covers new cards. Some alerts arrive whether or not you watch: being mentioned, being added to a card/board/Workspace, or being assigned a checklist item. — [Trello Help: Watch a card, list, or board](https://support.atlassian.com/trello/docs/watching-cards-lists-and-boards/)
- Being added as a card member auto-watches the card. Commenting ticks a "watch" box by default. — [Atlassian Community](https://community.atlassian.com/forums/Trello-questions/Notifications/qaq-p/1191312)

**Linear**
- Inbox: you are auto-subscribed to issues you create, are assigned to or are mentioned in. Notifications can be snoozed (H), toggled read/unread (U), marked all read, and read ones bulk-deleted. You can set personal reminders on issues and documents, and they land in the Inbox. — [Linear Docs: Inbox](https://linear.app/docs/inbox)
- A Priority inbox tab (Sept 2026) separates items needing attention from ones that can wait. Linear picks the defaults and users can customize them. — [Linear changelog 2026-09-03](https://linear.app/changelog/2026-09-03-priority-inbox)
- Retention conflict: the docs page says the Inbox holds up to 2,000 open notifications, while a search snippet of the notifications doc said 500. — [Linear Docs: Inbox](https://linear.app/docs/inbox); contradicted by [Linear Docs: Notifications](https://linear.app/docs/notifications.md)
- Triage is a separate inbox for issues coming from outside the team, with accept, decline, mark-duplicate and snooze actions. "Triage responsibility" assigns a rotating person to handle it (2023). — [Linear Docs: Triage](https://linear.app/docs/triage); [Linear changelog 2023-10-12](https://linear.app/changelog/2023-10-12-triage-responsibility)

**Basecamp**
- Automatic Check-ins ask the team a question on a schedule (for example Monday mornings) and save all answers to one log, to "cut back on meetings." — [Basecamp Features](https://basecamp.com/features)
- Hill Charts show uphill (figuring it out) and downhill (executing). Positions are set by hand, not computed. — [Basecamp Features](https://basecamp.com/features); [ClickUp review of Basecamp](https://clickup.com/blog?p=8108)
- Activity is per-topic, attributed and time-stamped. The Lineup shows projects on a timeline with "who is working on what." Client mode controls per project what clients see. — [Basecamp Features](https://basecamp.com/features)
- Hey! menu: one in-app inbox for messages, assignments and similar. To-do lists can be opted into "notify me when someone adds a to-do." — [Signal v. Noise](https://m.signalvnoise.com/svn3/author/scott-upton/)
- Work Can Wait: you set work hours and days, and outside them Basecamp sends no email, push or in-app notifications. — [Signal v. Noise: notification controls](https://m.signalvnoise.com/new-better-control-over-email-and-phone-notifications-in-basecamp-3/)
- Basecamp merged Pings into Hey!, then brought Pings back as its own menu after customers objected. — [Signal v. Noise: the Pings menu is back](https://m.signalvnoise.com/svn3/the-pings-menu-is-back)

**Notion**
- Teamspaces belong to a workspace. Members and guests are separate roles, and guests are added per page. Sub-pages inherit access by default. Teamspace owners can remove someone from one teamspace while they stay in the workspace. — [Notion Help: Intro to teamspaces](https://www.notion.com/en-gb/help/intro-to-teamspaces); [Notion Help: Manage members & guests](https://www.notion.com/en-gb/help/add-members-admins-guests-and-groups)

**ClickUp / Monday**
- ClickUp's Multiple Assignees setting is on by default on all plans. A task with several assignees still has one shared start and due date. — [ClickUp Help: Multiple Assignees](https://help.clickup.com/hc/en-us/articles/6309029762583-Multiple-Assignees); [ClickUp feedback board](https://feedback.clickup.com/feature-requests/p/core-workflow-per-assignee-start-due-dates-for-multi-assignee-tasks)
- ClickUp's Workload view flags people as under, at or over capacity. Monday has a dashboard Workload widget showing capacity per person. (Source is a vendor comparison page.) — [ConsultEvo](https://consultevo.com/clickup-measure-workload-capacity/); [ClickUp Learn](https://clickup.com/learn/topic/operations/tools/features/workload-views/)

**TickTick**
- Premium: a list can be shared with up to 29 members, per the current App Store listing. Free: 1 extra member per shared list. An older TickTick blog post gave 19 members for Premium. — [App Store](https://apps.apple.com/app/ticktick-todo-task-list/id626144601); [TickTick blog](https://blog.ticktick.com/?p=92)

**Any.do**
- The Family plan gives a shared family space for up to 4 members, a shared grocery list and shared projects, and members can assign tasks to each other. WhatsApp reminders (including one reminder shared by a group chat) require Premium. — [SoftwareOne listing](https://platform.softwareone.com/product/anydo/PCP-9002-7983); [Digital Trends](https://qa2.www.digitaltrends.com/news/whatsapp-tasks-and-reminders-integrated-through-anydo)

**Cozi**
- Shared to-do and shopping lists, plus assigning chores. Change notifications and extra reminders are behind Cozi Gold. (Aggregator sources only.) — [Kimola review analysis](https://kimola.com/reports/explore-in-depth-user-feedback-analysis-on-cozi-family-organizer-app-store-us-148390)

**Things 3**
- No sharing. Reviews call it "unapologetically single-user" and list no collaboration as a con. No official Cultured Code explanation was found, and forum talk of collaboration in the 3.23 beta was called sarcasm by a later poster. — [The Digital Project Manager](https://thedigitalprojectmanager.com/es/tools/resena-things-3/); [iMore](https://www.imore.com/apps/things-3-is-the-king-of-productivity-apps-so-do-we-even-need-a-things-4); [MacPowerUsers forum](https://talk.macpowerusers.com/t/things-3-23-beta/46209)

### Inferences
- Budge's planned primitive set (shared folders, notes, checklists and scheduled points, with one assignee per point) sits between Apple Reminders and Todoist. That is the right weight class for 2–10 people.
- Basecamp's Check-ins, Work Can Wait and hand-set Hill Charts are the closest precedent for "calm" collaboration. They report status in people's own words instead of computing scores.
- Things' refusal to share is probably a deliberate scope choice that protects a single-user mental model. Inferred: no primary source was found.

### Gaps
- Primary-source detail for Monday, FamilyWall, OurHome, Linear cycles, and Asana's inbox/digest design was not gathered.
- Google Keep's change-tracking: no source found.
- Apple Reminders has no published member limit, and Apple's support page doesn't confirm whether there is an "Assigned to Me" smart list.

## 2. How assignment works, and how apps show what changed

### Takeaway
One assignee is the norm wherever ownership matters: Asana by design, Apple Reminders in effect, Linear. Multi-assignee (ClickUp) introduces ambiguity, such as one shared due date and double-counted workload. For "what changed," the best models are a scoped inbox (Linear, Basecamp Hey!, Todoist Unread tab) and Apple Notes' "Show Updates since last visit." Nobody found offers a real accept/decline step for assignments. Linear's triage accept/decline applies to incoming issues, not to assignments.

### Cited Findings
- Asana: one assignee, many collaborators. The assignee gets an inbox notification, and collaborators are notified but not "on the hook." — [Asana Help](https://help.asana.com/s/article/assign-tasks-to-teammates); [usecarly guide](https://www.usecarly.com/blog/how-to-add-a-collaborator-in-asana/)
- Apple Reminders: assign, reassign, or remove so the item belongs to no one. — [Apple Support 105124](https://support.apple.com/en-US/105124)
- ClickUp: several assignees share one start/due date. The Workload view only reads the Assignee field, which pushes teams to add "supporters" as assignees. — [ClickUp feedback](https://feedback.clickup.com/feature-requests/p/see-workload-based-on-custom-fields)
- Trello: assignment means card "members" (which auto-watch) and checklist-item assignees. — [Trello Help](https://support.atlassian.com/trello/docs/watching-cards-lists-and-boards/)
- Couples apps like CouplesDo let a task be assigned to one person or left open for "whoever gets to it first." — [App Store: CouplesDo](https://apps.apple.com/us/app/couplesdo/id6758944472)
- Remember The Milk's household pattern: one shared list, repeating chores, a tag for the person responsible, and a Smart List per person. — [RTM blog](https://blog.rememberthemilk.com/post/759389756916367360/tips-tricks-tuesday-using-shared-lists-to-work)
- What changed:
  - Todoist has Notifications and Unread tabs plus mark-all-read. — [Todoist Help](https://www.todoist.com/help/articles/manage-your-notifications-in-todoist-QxQGXkMu)
  - Linear has unread toggles, "show unread first" and snooze. — [Linear Docs](https://linear.app/docs/inbox)
  - Apple Notes has Show Updates and Highlights. — [Six Colors](https://sixcolors.com/post/2026/03/how-to-view-edits-in-notes/)
  - Basecamp has a per-topic attributed Activity timeline. — [Basecamp](https://basecamp.com/features)

### Inferences
- Budge should keep a point to one assignee, or "anyone." The "unassigned or anyone" state (Apple's Remove Assignment, CouplesDo's "whoever") matters for families.
- A quiet "new since you last looked" marker per Space or folder (like Apple Notes' Show Updates) fits a calm app better than a notification inbox. Apple's lack of cross-device sync for that state is a known flaw to avoid, since Budge has a server.

### Gaps
- Accept/decline of assignments: no app in the sources offers it. Unconfirmed for Cozi, FamilyWall and OurHome.
- Exact "Assigned to me" views for Apple Reminders and TickTick were not confirmed.

## 3. Notification design

### Takeaway
Defaults lean noisy, and control over them comes late. Trello's watch model notifies on almost everything and historically had no per-action control. Todoist went per-event and per-channel. Linear added a machine-chosen Priority tab in 2026. Basecamp fixed the problem with time (Work Can Wait). Apple lets each member choose "added" and "completed" alerts per shared list, and personal alerts are never shared. The direction across products is fewer, scoped notifications plus quiet hours and digests.

### Cited Findings
- Trello (2018 support reply): "Trello doesn't have a way to select specific actions for members to be notified on." The fix offered was to unwatch, and email frequency can be changed. — [Atlassian Community](https://community.atlassian.com/forums/Trello-questions/Notifications/qaq-p/1191312)
- Todoist: per-event email/push choices, a separate desktop toggle, mobile on by default, and an optional daily digest plus morning/evening pushes. — [Todoist Help](https://www.todoist.com/help/articles/manage-your-notifications-in-todoist-QxQGXkMu)
- Linear: the Priority tab (Sept 2026) splits "needs attention" from "can wait." You can't choose which notifications reach the Inbox, only filter and snooze them. — [Linear changelog](https://linear.app/changelog/2026-09-03-priority-inbox); [Linear Docs](https://linear.app/docs/inbox)
- Basecamp Work Can Wait: no email, push or in-app notifications outside set hours. — [Signal v. Noise](https://m.signalvnoise.com/new-better-control-over-email-and-phone-notifications-in-basecamp-3/)
- Apple Reminders: per-list toggles for "added" and "completed" alerts, while personal timed alerts stay personal. — [Apple Support 105124](https://support.apple.com/en-US/105124)
- Asana user complaint: collaborators don't get all the notifications assignees get (anecdotal). — [Asana Forum](https://forum.asana.com/t/do-subtask-assignees-get-notifications-for-updates-to-the-parent-task/123602)
- Any.do markets WhatsApp reminders as more reliably seen than push. This is a vendor claim. — [Any.do blog](https://www.any.do/blog/?p=8370)

### Inferences
- Calm defaults for Budge: notify only on (a) being assigned a point and (b) an assigned point coming due, both on by default. "Someone added or completed something" should be off by default or a per-Space opt-in, following Apple's per-list toggles. Add a quiet-hours window like Work Can Wait, and keep reminders personal (Apple's model).
- Todoist's digest bundles "productivity stats," which Budge should not copy. A digest that lists only what changed in your Spaces would fit.

### Gaps
- No quantitative data (for example, opt-out rates) on notification overload was found. The Reddit and App Store complaint searches returned little.

## 4. Onboarding a group and member departure

### Takeaway
Invite flows are mostly "share sheet or email to a contact, then the invitee accepts." Apple uses Messages/Mail, and CouplesDo uses an invite code. Departure is handled explicitly only in team tools: Todoist notifies on "collaborator left/removed," and Notion hides a removed member's private pages and prompts an ownership transfer. Consumer apps document departure poorly.

### Cited Findings
- Apple: share via a contact or Messages/Mail, the invitee accepts, then gets add/delete/complete rights. — [Apple Support 105124](https://support.apple.com/en-US/105124)
- Apple Notes' Activity view records when each person accepted the invitation. — [Six Colors](https://sixcolors.com/post/2026/03/how-to-view-edits-in-notes/)
- Todoist has notification events for invite accepted/declined, collaborator left and collaborator removed. — [Todoist Help](https://www.todoist.com/help/articles/manage-your-notifications-in-todoist-QxQGXkMu)
- Notion: a removed member loses access right away, and their Private pages are hidden but come back if they're re-invited. Admins are prompted to transfer owned pages. Leaving a workspace removes all access, and guides suggest exporting first. — [Torii guide](https://www.toriihq.com/articles/how-to-remove-member-notion); [Notion Help](https://www.notion.com/en-gb/help/add-members-admins-guests-and-groups); [TheBricks](https://thebricks.com/resources/how-to-leave-a-workspace-in-notion)
- CouplesDo pairs partners with an invite code. — [App Store](https://apps.apple.com/us/app/couplesdo/id6758944472)
- Basecamp client mode decides per project what outside invitees see. — [Basecamp](https://basecamp.com/features)

### Inferences
- When someone leaves a Space, Budge needs a rule for their assigned points: go back to unassigned, or go to the owner. It also needs to decide whether their content stays (Notion keeps it). Telling others with a single quiet line, as Todoist does, is enough.
- The invitee's first run should open straight into the shared Space with clear attribution of who invited them. No source documented good first-run designs.

### Gaps
- First-run experience for invitees in Apple Reminders, Todoist, Cozi and FamilyWall was not documented in the sources found.
- What happens to an Apple Reminders assignee's tasks when they leave a list is undocumented.

## 5. Which features users credit with making shared projects work (or fail)

### Takeaway
Evidence is weaker here: mostly vendor rationale and scattered forum posts, not systematic reviews. Recurring themes are clear single ownership (Asana), regular lightweight status rituals instead of meetings (Basecamp Check-ins), per-person filtered views of shared recurring chores (the RTM pattern), and notification control. Failure modes are notification noise (Trello, Basecamp's Pings merge backlash), sync glitches (Cozi), and ambiguity from multiple assignees (ClickUp). Per-person scoring and capacity tools exist (Todoist Karma, ClickUp/Monday workload, the Toodo "heart") and are the features that conflict with Budge's principles.

### Cited Findings
- Clear ownership: "always clear who's responsible" (Asana's reason for single assignees). — [Asana Forum](https://forum.asana.com/t/notifications-and-reminders/64375/2)
- Rituals over meetings: Automatic Check-ins. — [Basecamp](https://basecamp.com/features)
- Household success pattern (an anecdote from the author): repeating chores, a tag per person, per-person Smart Lists. — [RTM blog](https://blog.rememberthemilk.com/post/759389756916367360/tips-tricks-tuesday-using-shared-lists-to-work)
- A couples-app maker says shared notes, Notion and Reminders "felt like work." — [Toodo on Hunted](https://www.hunted.space/product/toodo-the-shared-couple-to-do-list)
- Cozi complaints: sync problems between devices, no search, no color-coding (aggregated NLP reviews: 20% positive, 30% negative). — [Kimola](https://kimola.com/reports/explore-in-depth-user-feedback-analysis-on-cozi-family-organizer-app-store-us-148390)
- Basecamp customers pushed back when Pings were merged into Hey!, a sign that separating direct pings from general activity matters. — [Signal v. Noise](https://m.signalvnoise.com/svn3/the-pings-menu-is-back)

**Features that conflict with a calm app that never scores or compares people:**
- Todoist Karma: points, levels, streaks, and penalties for overdue tasks. — [Todoist Help](https://todoist.com/help/categories/features/productivity-and-karma)
- Todoist's daily digest includes "personalized productivity stats." — [Todoist Help](https://www.todoist.com/help/articles/manage-your-notifications-in-todoist-QxQGXkMu)
- ClickUp Workload (under/at/over capacity per person) and Monday's per-person Workload widget. — [ConsultEvo](https://consultevo.com/clickup-measure-workload-capacity/); [ClickUp Learn](https://clickup.com/learn/topic/operations/tools/features/workload-views/)
- Todoist's activity log filterable by person, which can act as a per-person audit trail. — [TechCrunch](https://techcrunch.com/2016/06/28/todoist-gets-serious-about-business-with-new-collaboration-features/)
- Toodo's shared "heart" that fills when both partners finish their halves. This is a soft score that exposes who hasn't finished. — [Hunted](https://www.hunted.space/product/toodo-the-shared-couple-to-do-list)
- Basecamp's Lineup "who is working on what" is borderline. It shows allocation, not performance.

### Inferences
- Features worth adopting: one assignee (or "anyone"), a quiet "new since you looked" marker, per-Space alert toggles that default to off, quiet hours, an attributed activity trail per folder with no per-person filter or counts, and possibly an optional Check-in-style prompt.
- Avoid: per-person completion counts, streaks, capacity bars, and any "X finished 8, Y finished 2" summary, even in a digest.

### Gaps
- No rigorous review corpus (Verge, MacStories, Zapier) on what makes shared lists succeed was retrieved. Searches for Reddit sentiment returned vendor content. A follow-up targeting r/productivity, r/todoist and App Store reviews of Reminders sharing would strengthen this section.
