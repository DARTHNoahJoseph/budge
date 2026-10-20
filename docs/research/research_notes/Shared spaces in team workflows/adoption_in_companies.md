# How collaboration tools get adopted in small companies, and what teams need first

Scope: small companies and teams of roughly 2 to 50 people. Budge 2 is a calm iPhone planner with shareable Spaces capped at 10 members, Sign in with Apple, and a Supabase backend. Researched October 2026.

**How reliable the sources are.** Many of the growth "facts" about Slack, Figma, Notion and Linear come from secondhand growth blogs, not from the companies. The surveys are mostly run by vendors (Asana, Atlassian, RingCentral, Buddy Punch, ExpressVPN, vcita), and each one has an interest in its own answer. Help-center pages from Todoist, Notion and Apple are primary sources and the most reliable here. Each claim below says which kind of source it comes from.

## 1. Bottom-up (product-led) adoption: what triggered team adoption

### Takeaway
In every case, one person starts using the tool. They then share an artifact (a file link, a board, a channel), and that brings in teammates. A team commits once enough shared history or work has piled up that leaving would be costly. The best-known "threshold" numbers are folklore that no primary source confirms, but the pattern behind them holds across every source.

### Cited Findings
- **Slack: the 2,000-message number.** Growth writers often say that once a team has exchanged 2,000 messages, it tends to become a long-term Slack user. Some add a "93% conversion" figure. Neither number traces to a primary Slack source I could find, and a search of Butterfield interviews did not turn either one up — [Rasmus' Newsletter](https://rasmus.beehiiv.com/p/your-magic-metric); [IdeaPlan Slack case study](https://www.ideaplan.io/case-studies/slack-product-led-growth)
- **Slack: conflicting conversion figures.** One go-to-market analysis puts overall free-to-paid conversion at about 4%. For "activated" teams it says the rate rises above 30%. That contradicts the 93% figure, and the difference depends on how "activated" is defined — [Prospeo Slack GTM](https://prospeo.io/s/slack-go-to-market-strategy)
- **Slack: where the paywall sits.** The free tier caps message history. It was designed to bite once a team depends on its past context — [IdeaPlan](https://www.ideaplan.io/case-studies/slack-product-led-growth)
- **Slack: origins.** Slack began as an internal tool at Tiny Speck while the company was building the game Glitch. It became a product after Glitch failed (October 2012). Early press reported 30,000 active teams sending 200 million messages a month — [BusinessOfApps](https://businessofapps.com/?p=60729); [Fast Company](https://www.fastcompany.com/3050294/slacks-workplace-revolution)
- **Figma: invite loop.** A designer shares a file link. The recipient opens it in a browser, comments, and creates a free viewer account, so "every link share was a potential new user acquisition." Viewers are free and only editors pay. A widely repeated claim says 87% of new users were invited by colleagues; it is unverified and comes from a single newsletter — [G-Co Figma case study](https://www.g-co.agency/insights/figma-case-study-how-product-led-growth-made-design-a-team-sport); [Vortex](https://blog.vortexsoftware.com/how-figma-turned-design-sharing-into-a-billion-dollar-growth-engine); [IdeaPlan Figma](https://www.ideaplan.io/case-studies/figma-product-led-growth)
- **Figma: the "aha" moment.** It is described as seeing several cursors moving in the same file at once — [Brand Anatomy](https://brand-anatomy.beehiiv.com/p/the-collaborative-design-playbook-how-figma-scaled-user-acquisition-and-retention)
- **Notion: individual, then team, then company.** The free plan is useful to one person on its own (unlimited pages and blocks for individuals). Templates make starting easier. Power users inside a company introduce Notion to other teams. The strongest sign that an account is ready for sales is several functions working in one workspace. All of these are secondhand sources; the Lenny's Newsletter piece is paywalled — [vmobify](https://vmobify.com/blog/how-notion-grew); [Commsor](https://www.commsor.com/customer-stories/notion); [Synergy Startup](https://synergystartup.substack.com/p/notion-growth-strategy-behind-100m)
- **Notion: scale.** By 2023 Notion had more than 20 million people and "hundreds of thousands of teams" — [Lenny's Newsletter](https://www.lennysnewsletter.com/p/how-notion-builds-product)
- **Linear.** One person starts using it, invites the team, and that team invites others. Linear spent almost nothing on marketing (no referral bonus) and delayed hiring a marketer until about 2022. Growth came from word of mouth among engineering leaders and from founder Karri Saarinen building in public, which grew a pre-launch waitlist past 10,000. Sources disagree on customer counts — [Command AI](https://command.ai/blog/linear-growth-case-study); [Starter Story](https://www.starterstory.com/businesses/linear-the-issue-tracking-tool-you-ll-enjoy-using/growth-channels); [IdeaPlan Linear](https://www.ideaplan.io/blog/how-linear-grew-to-1-billion-with-35k-marketing-spend)
- **Trello.** From April 2024, free Workspaces are capped at 10 collaborators. Standard (about $5 per user per month annually, $6 monthly) removes the cap. These are third-party sources, not an official Atlassian page — [Plaky](https://plaky.com/learn/plaky/trello-pricing); [Activepieces 2026](https://www.activepieces.com/blog/trello-pricing-2026-plans-costs-and-hidden-fees.md)
- **Todoist teams: "workspace moment."** Whoever creates a team becomes its admin automatically. On the free team plan everyone invited is an admin, and separate roles exist only after upgrading to Business — [Todoist Help: Team roles and access](https://www.todoist.com/help/articles/workspace-roles-and-access)

### Inferences
- The thing that triggers adoption is always a shared object the invitee can see right away (a file, a board, a channel), not an invitation to "join a workspace." For Budge, the equivalent is opening a link to a Space and seeing real plans from a teammate.
- Lock-in comes from history building up (Slack's message history, Figma files, Notion pages). For a calm planner, the comparable asset is the team's shared record of plans and finished work. That should be shown gently, as a history, and never as a scoreboard.
- Trello's 10-person free cap matches Budge's 10-member Space cap. That is a reasonable sign that 10 is a familiar, accepted size limit for a free team tier.

### Gaps
- No primary, Slack-published source confirms the 2,000-message or 93% figures. Treat both as folklore.
- I found no published data on what share of Todoist Business teams start from a shared personal project.
- I did not retrieve OpenView PLG benchmark reports (OpenView closed in 2024) or First Round Review primary pieces.

## 2. What small teams need before committing: roles, offboarding, export, sign-in, privacy

### Takeaway
Small teams expect a three-tier model (admin or owner, member, guest) and expect to control who can remove people. Offboarding is the hardest gap even for mature tools: Todoist's help pages do not say what happens to a removed member's tasks, and Notion transfers a departed user's private pages only on Enterprise. Sign in with Apple's Hide My Email feature creates real friction with email-based invites.

### Cited Findings
- **Todoist role model.**
  - *Admin* can delete any project, invite and remove people, change roles, manage guests, edit team settings, delete the team, manage billing, and owns the team workspace's data.
  - *Member* (Business only) can create projects, delete their own projects, and invite people, but cannot remove people, change roles, or manage billing.
  - *Guest* sees only the projects they were invited to. Guests are free, cannot use paid features, and admins can block them with a "Prohibit external guests" setting.
  - A member cannot be changed directly to a guest; they must be removed and then re-invited per project.
  - The help page does not say what happens to a removed member's tasks.
  - Source: [Todoist Help](https://www.todoist.com/help/articles/workspace-roles-and-access)
- **Notion offboarding.**
  - On Enterprise, owners can move a departed ("deprovisioned") user's private pages to another member through Settings > Members > Recently left users. The recipient gets an inbox and email notice.
  - If the person rejoins within 30 days, their private pages, shared pages, and group and teamspace memberships can be restored.
  - Notion's help pages do not say what happens on non-Enterprise plans.
  - Source: [Notion Help: Transfer content from a deprovisioned user](https://www.notion.com/help/transfer-content-deprovisioned-user)
- **Apple Reminders as a baseline.** People who accept a shared list can add, edit, and complete items and see everyone's changes. By default any participant can invite others; the owner can turn that off. Assignment only works in shared lists. Everyone needs an Apple Account with iCloud Reminders turned on — [Apple Support: Share and assign reminders](https://support.apple.com/en-US/105124); [Apple iPhone Guide](https://support.apple.com/en-tm/guide/iphone/iph2a8f9121e/ios)
- **Sign in with Apple and Hide My Email.** Accounts created with Hide My Email get an address ending in @privaterelay.appleid.com. Invites, invoices, and resets sent there often fail to arrive unless forwarding is configured. MiriCanvas tells users to invite workspace members using the relay address, and warns that invites may still go to the main Apple account email — [HiBid/AuctionFlex Help](https://help.auctionflex.com/en/articles/16634084-when-your-bidder-signed-up-with-an-apple-relay-email-hide-my-email); [MiriCanvas Help](https://help.miricanvas.com/hc/en-us/articles/31792756883225--Sign-in-I-signed-up-with-an-Apple-login)
- **SSO is an upper-tier feature.** Basecamp's flat $299-a-month Pro Unlimited plan includes SAML SSO; the per-user Plus plan does not. SSO usually sits in the higher tier — [Temperstack](https://www.temperstack.com/plans/basecamp/); [Tech.co](https://tech.co/project-management-software/basecamp-pricing)
- **Security ranks high for small businesses.** In a 2022 Capterra survey, 55% of SMBs named security as their top priority when buying new types of software, ahead of features and integrations. Purchases typically take 3 to 6 months to evaluate and finalize — [Capterra buying guide](https://capterra.com/resources/software-buying-guide-finding-the-right-software-for-your-company/)
- **Login without a work email.** Connecteam lets frontline staff log in with just a phone number, which shows that many small or deskless teams have no company email — [Connecteam](https://lp.connecteam.com/best-trello-alternative-deskless-aw)

### Inferences
These are suggestions for Budge 2.

- **Roles.** Owner, member, and view-only (guest) are enough for teams of 2 to 50. Todoist shows that "everyone is admin" works on free plans. The first thing teams want to restrict is "who can remove people and delete shared things," not fine-grained permissions.
- **Offboarding.** Budge needs a clear rule, because competitors leave this murky. A suggested rule:
  - Items in a shared Space stay in the Space when someone leaves.
  - Assignments to that person become unassigned, quietly.
  - The leaver's personal (non-Space) items stay with them and are never visible to the team.
  - Optionally, allow a grace period to rejoin, as Notion does with 30 days.
- **Invites.** Use invite links or codes rather than email matching. Hide My Email addresses make email-based invites unreliable. Invite-by-link also works for teams without company email, as Connecteam's phone-number login shows.
- **Separating work and personal.** Apple Reminders proves that shared lists can sit beside private ones in a single identity. Make sure Space owners can never see members' personal Spaces or items.
- **Calm flag.** Do not build admin "activity reports" per member (tasks completed per person, last-active times). They read as monitoring (see section 6).

### Gaps
- I found no primary data on how often small teams need data export or audit logs before buying. Notion and Todoist offer export, but I didn't confirm specifics in this pass.
- I did not confirm Todoist's or Trello's behavior for a removed member's assigned tasks.
- I found no source on how Apple's relay handles B2B team invites specifically.

## 3. Integrations: what is table stakes and what is nice-to-have

### Takeaway
The evidence is mixed. For small and micro businesses, ease of use beats integrations in vendor surveys. Integrations matter more as companies grow past about 10 employees. Calendar and chat integrations come up most in reviews, but I found no rigorous ranking.

### Cited Findings
- In a 2025 vcita SMB survey, 44% ranked ease of use as their top factor, 22% price, and only 16% integrations. This is a vendor survey — [vcita](https://intandem.vcita.com/blog/smb-insights/what-do-smbs-want-in-2025/)
- Codat research found that businesses with 10 to 99 employees and those with 100 or more were significantly more likely to value integrations. Micro businesses valued ease of setup more — [Codat PDF](https://www.codat.io/wp-content/uploads/2023/04/Codat_5-trends-payment-providers-need-to-know.pdf)
- In a 2022 Capterra survey, security outranked integration capabilities as a buying priority for SMBs — [Capterra](https://capterra.com/resources/software-buying-guide-finding-the-right-software-for-your-company/)
- Asana's own research says knowledge workers switch between about 9 to 10 apps, roughly 25 times a day. Asana links this to missed messages and duplicated work, and builds integrations (Slack, Google Chat) in response — [Asana What's New June 2022](https://asana.com/pt/inside-asana/whats-new-june.md); [Computerworld](https://www.computerworld.com/article/1640721/asana-adds-new-integrations-to-help-connect-distributed-teams.html)
- Apple Reminders offers native sharing, assignment, and "Early Reminder" alerts for assigned tasks (iOS 17 and later) without third-party integrations — [Apple Support](https://support.apple.com/en-US/105124)

### Inferences
These are suggestions for Budge 2.

- **Table stakes for an iPhone-first planner:**
  - share sheet (capture from Mail, Safari, or Messages into a Space)
  - Home Screen and Lock Screen widgets
  - read-only calendar overlay (Apple Calendar via EventKit, which also covers Google and Outlook calendars synced to iOS)
  - push notifications that people can tune
- **Nice-to-have later:**
  - Slack or Teams posting
  - email-to-task
  - two-way Google or Outlook sync
- Because micro teams prize ease of setup over integrations, a zero-setup first share matters more than any integration.

### Gaps
- I found no survey that ranks calendar, Slack, and email-to-task integrations against each other for teams under 50.
- I did not retrieve G2 or Capterra review themes for specific apps.

## 4. Pricing and packaging patterns for team features

### Takeaway
The common patterns are: a free tier with sharing and a cap on collaborators (Trello: 10 free), paid seats for editors only with free viewers (Figma), per-seat Business tiers ($5 to $10 per user per month: Todoist, Trello), and flat-rate plans for unlimited users (Basecamp, Connecteam). Guests and viewers are usually free, and SSO sits in a higher tier.

### Cited Findings
- **Todoist.**
  - Business costs about $8 per user per month annually ($10 monthly).
  - Pro costs about $5 per month annually ($7 monthly) after a December 2025 increase.
  - The free plan allows 5 personal projects.
  - Business allows up to 500 team projects and 1,000 members and guests.
  - Guests are free.
  - Sources: [Routine blog](https://routine.co/blog/posts/todoist-pricing); [Morgen](https://morgen.so/blog-posts/todoist-pricing); [Todoist Help](https://www.todoist.com/help/articles/workspace-roles-and-access)
- **Trello.** Free is capped at 10 collaborators per Workspace (since April 2024). Standard is about $5 to $6 per user per month — [Plaky](https://plaky.com/learn/plaky/trello-pricing)
- **Figma.** Viewers are free and editors pay (about $12 to $15 per editor per month on Professional; sources differ) — [G-Co](https://www.g-co.agency/insights/figma-case-study-how-product-led-growth-made-design-a-team-sport)
- **Basecamp.**
  - Free Personal plan: 1 project.
  - Plus: $15 per user per month.
  - Pro Unlimited: $299 a month annually ($349 to $399 monthly; sources differ), unlimited users, SSO.
  - It breaks even with Plus at about 20 to 25 users.
  - Clients and contractors are free.
  - A 3-person team on the flat plan would pay about $100 per user, effectively.
  - Sources: [Tech.co](https://tech.co/project-management-software/basecamp-pricing); [TechRepublic](https://www.techrepublic.com/article/basecamp-review/); [ClickUp review](https://clickup.com/learn/?p=71014)
- **Connecteam.** Free forever for up to 10 users. Paid plans are flat (about $29 for the first 30 users), though its own pages also say "from $5 per user." Sources conflict — [Connecteam](https://lp.connecteam.com/best-asana-alternative-aw); [Taqtics review](https://taqtics.co/retail-operations/connecteam-review/)

### Inferences
- A free 10-member Space matches what the market accepts (Trello and Connecteam both offer 10 free).
- A paid tier could unlock more Spaces per team, roles, or history rather than charging per seat. Per-seat billing adds friction to sharing inside a small team.
- If Budge charges, free view-only guests (as Figma, Todoist and Basecamp do for clients) keep the invite loop working.

### Gaps
- I did not verify any prices on official pricing pages. All of them come from third parties.

## 5. Mobile-first team tools: what works on phones

### Takeaway
Tools built for frontline and deskless teams (Connecteam) put the phone first. They let people sign in with a phone number instead of a work email, keep tasks to a simple create, assign, and remind flow, and add push reminders. Apple Reminders shows that shared lists with assignment on iPhone are already familiar to people. Basecamp's mobile experience was not well covered by the sources I found.

### Cited Findings
- **Connecteam.**
  - Tasks are created "in a few clicks straight from your smartphone," with subtasks, files, and due dates.
  - Each task has its own comment channel, with @mentions and automatic push reminders.
  - Managers can filter tasks by completion status.
  - Login needs only a phone number.
  - Features come as modules (Operations, Communications, HR), so companies pay only for what they use.
  - It claims more than 36,000 companies and "92% adoption," which are vendor figures.
  - Sources: [Connecteam LP](https://lp.connecteam.com/best-trello-alternative-deskless-aw); [Dupple](https://dupple.com/tools/connecteam)
- **Apple Reminders.**
  - Lists are shared through iCloud.
  - People can be assigned and reassigned tasks.
  - Each person chooses whether to be alerted when others add or complete items, and personal alerts are not shared.
  - Family Sharing creates a shared "Family" list automatically.
  - Sources: [Apple Support](https://support.apple.com/en-US/105124); [Apple iPhone Guide](https://support.apple.com/en-tm/guide/iphone/iph2a8f9121e/ios)

### Inferences
- Use cases that fit phones: field and trade crews, retail shift tasks, small studios and agencies with client errands, and family businesses.
- What they need:
  - fast capture
  - assignment
  - a gentle reminder
  - "done" being visible to the people who need it
- What phone users don't need: dense project views.
- Apple Reminders' setting where each person chooses their own completion alerts is a good calm default to copy.

### Gaps
- I found no independent data on Basecamp mobile or Todoist mobile use by teams.
- I found no data on what share of small-team task activity happens on phones versus desktop.

## 6. Why teams abandon tools

### Takeaway
Teams abandon a tool when it creates a second system to keep updated alongside chat and meetings, when setup and required fields make it feel like a "second job," and when notifications pile up. Usage typically falls off after the first week. The evidence is mostly vendor blogs plus vendor-sponsored surveys, but they agree with each other.

### Cited Findings
- **Duplicate work.** Teams drop a system that forces updates in chat and meetings as well as on the board — "eventually the board loses" — [Morningmate](https://morningmate.com/m/blog/why-teams-abandon-task-management-tools)
- **"Second job."** Breeze says the costs it hears about most are setup time, mandatory detail, and the tool feeling like a second job, and argues that resistance is usually rational — [Breeze](https://www.breeze.pm/articles/why-teams-resist-project-management-tools)
- **Week-one drop-off.** People stop using a new tool after the first week as the novelty fades and old habits return — [Breeze](https://www.breeze.pm/articles/week-one-tool-dropoff)
- **Clients force tool switches.** Client demands can push teams off tools they prefer — [The Digital Project Manager](https://thedigitalprojectmanager.com/project-management/the-project-management-tools-pms-had-to-stop-using/)
- **Searching for information (Atlassian State of Teams 2025).**
  - Workers spend about 25% of the week searching for information.
  - Half say teams unknowingly worked on the same things.
  - The survey covered 12,000 knowledge workers in six countries plus 200 Fortune 1000 executives.
  - Atlassian's headline is "over 25%," while press coverage varies from 25% to 27%.
  - Sources: [Unleash](https://www.unleash.ai/artificial-intelligence/atlassian-ai-could-help-workers-stop-wasting-2-4-billion-hours-searching-for-information-every-year/); [Atlassian blog](https://www.atlassian.com/blog/innovation/how-the-atlassian-system-of-work-connects-distributed-teams)
- **Notification overload (RingCentral/Ipsos, 2023).**
  - 55% of U.S. workers agreed "too many apps make it harder to be productive."
  - 49% spend an hour or more a day on notifications.
  - Australian workers ranked app notifications just behind calls and meetings as the biggest disruption.
  - Source: [TechRadar](https://www.techradar.com/pro/workers-are-drowning-in-notifications-from-multiple-collaboration-platforms)
- **Tool fatigue (Lokalise, 2025).** 56% of 1,000 professionals experience tool fatigue every week. This is a vendor survey reported secondhand — [TechRadar](https://www.techradar.com/pro/workers-are-drowning-in-notifications-from-multiple-collaboration-platforms)
- **Monitoring backlash (calm-product flag).**
  - ExpressVPN, January 2025 (1,000 UK employees and 1,000 employers): 85% of UK employers monitor online activity, and 46% of employees say the prospect of monitoring causes stress or anxiety. A related headline says about half would quit if they thought their boss was spying on them — [Freevacy/ExpressVPN](https://www.freevacy.com/news/expressvpn/extensive-research-reveals-scale-and-effects-of-workplace-surveillance/6107); [Workplace Insight](https://workplaceinsight.net/half-of-people-would-quit-their-job-if-they-thought-their-boss-was-spying-on-them-and-they-are/)
  - Buddy Punch, 2025 (500+ U.S. workers): more than 40% say monitoring makes them less productive, and nearly 6 in 10 say they have little or no say in how their tracking data is used — [WFTV syndication](https://www.wftv.com/news/time-tracking-trust-what-todays-employees-really-think/PNN3DPNZXFKQHKU52KFOT3TEYU/)

### Inferences
- Budge's calm position fits the main reasons teams leave a tool:
  - Keep required fields at zero.
  - Make the Space the single place for a small team's plans, rather than one more board to keep in sync.
  - Batch or quiet notifications by default.
- **Calm-product flags.** Avoid these, because they read as monitoring or ranking:
  - per-person completion counts
  - leaderboards
  - "last active" or "seen" timestamps shown to admins
  - manager-only views of individual throughput
  - read receipts on assignments

  Prefer showing what the *Space* has done ("12 things done together this week") over what *people* have done.
- The first week decides whether a team keeps using a tool. The first shared Space should deliver value right away (for example, the invitee sees a real list and finishes one item), not ask for setup.

### Gaps
- I found no independent academic data on how often small teams abandon tools.
- I did not verify the Microsoft Work Trend Index 2025 interruption figure ("275 times a day") from the primary source, so it is excluded.
