# The science of small-group coordination on shared work, and what technology does to it

Scope: groups of 2–10 sharing projects, notes, checklists, scheduled points and per-person assignment, as in a calm iPhone planner. Evidence grades: **Strong** (meta-analysis or large, replicated body of work), **Moderate** (well-cited primary studies or field studies, limited replication or mostly cross-sectional), **Weak/contested** (practitioner lore, single small studies, vendor claims, or conflicting results). Each Inferences block says how the finding fits the app's two rules: it never scores or compares people, and it stays calm (no ping per edit).

## 1. Awareness and coordination (CSCW: workspace awareness, articulation work, coordination costs)

### Takeaway
The founding CSCW work argues that awareness works best when it comes passively from the shared artefact itself (seeing changes in the workspace) rather than from separate "announce what you did" messages. The useful kinds of awareness are who is present or involved, what changed and who changed it, and what is intended next. The evidence is moderate: it is foundational and heavily cited, but it rests mostly on qualitative studies and lab groupware studies, often of real-time co-editing.

### Cited Findings
- **Moderate.** Dourish & Bellotti (CSCW 1992) argue that awareness is usually supported by separate active mechanisms, which burden the person who has to provide the information, assume the recipient will find it relevant, and are hard to get at. In their study of a shared editor, awareness that came *passively through the shared workspace* ("shared feedback") let groups move between close and loose collaboration and hand out work on the fly. — [Dourish & Bellotti 1992 PDF](https://www.dourish.com/publications/1992/cscw92-awareness.pdf); [AcaWiki summary](https://acawiki.org/Awareness_and_Coordination_in_Shared_Workspaces)
- The paper received the CSCW Lasting Impact Award in 2016, which marks it as foundational. — [CSCW 2016](https://cscw.acm.org/2016/program/lastingimpact.php)
- **Moderate.** Gutwin & Greenberg (2002, *CSCW Journal* 11(3–4):411–446) define workspace awareness in three parts: the elements of knowledge involved, the perceptual mechanisms that keep it up to date, and the ways people use it in collaboration. — [Gutwin & Greenberg PDF](https://collablab.northwestern.edu/CollabolabDistro/nucmc/GutwinGreenberg_FrameworkWorkspaceAwareness.pdf); [EUSSET record](https://dl.eusset.eu/items/b46e156f-ecac-4ca6-9044-4fd37666d421/full)
- The elements, as summarised by a secondary source, are **Who** (presence, identity), **What** (authorship, action, intention, artefact) and **Where** (location, gaze, view, reach). This table is attributed to their 1999 version, so verify it against the original before citing. — [EduTech Wiki: Awareness](https://edutechwiki.unige.ch/en/Awareness)
- **Moderate (conceptual).** Schmidt & Bannon (1992, *CSCW Journal* 1(1–2):7–40) argued that CSCW should support "articulation work", the extra work of dividing, allocating, coordinating, scheduling and meshing individual activities, rather than just "groups". The term is usually credited to Anselm Strauss, though the secondary sources differ on the exact attribution. — [Pure UL record](https://pure.ul.ie/en/publications/taking-cscw-seriously-supporting-articulation-work/); [AcaWiki](https://acawiki.org/Taking_CSCW_seriously)
- **Moderate.** Transactive memory systems (shared knowledge of "who knows or does what", from Wegner) are positively linked to team outcomes. A 2026 meta-analysis of 44 lab studies (103 effect sizes) found r = .44. Self-report measures inflate the effect (r = .77, against about .38–.39 for observer-rated or embedded measures). — [Fausett et al., SJSU record](https://scholarworks.sjsu.edu/faculty_rsca/6943)
- A 2020 meta-analysis (Zhou & Pazos) found the link stronger for affective outcomes than for performance outcomes. — [Emerald](https://www.emerald.com/insight/content/doi/10.1108/TPM-05-2020-0036/full/html)

### Inferences
- **Fits a calm app well.** Dourish & Bellotti's central point is that awareness should be *in the artefact*, not pushed as messages. That supports designs such as subtle "changed since you last looked" markers, an avatar on an item showing who owns it or last touched it, and a quiet per-Space activity history, all instead of notifications.
- Gutwin & Greenberg's "What" category includes *intention* as well as completed action. The planner's existing "scheduled points" and assignees act as intention signals ("Sam will do this Thursday"), which is the forward-looking awareness that pure change logs miss.
- Articulation work is overhead. A good shared Space should make allocating and rescheduling cheap (one tap to assign or reassign) rather than adding a separate status-reporting duty.
- The transactive memory evidence supports making "who owns what" glanceable, while the self-report inflation is a reason not to overclaim the size of the effect.

### Gaps
- Most awareness research studies *real-time* co-editing in lab or desktop groupware. I found no strong evidence specific to *asynchronous* mobile task lists for families or friends.
- I did not find quantitative estimates of coordination cost by team size for 2–10 person groups. The Brooks's-law-style "n(n−1)/2 channels" argument is commonly cited but is not an empirical finding I could source.

## 2. Clear ownership vs diffusion of responsibility

### Takeaway
Social loafing is one of the most robust findings in group psychology (strong). It shrinks when individual contributions can be *identified*, when the task is meaningful, and when the person believes their effort matters. The bystander effect is also meta-analytically robust (strong), but that evidence comes from emergencies, not shared lists, so applying it to unassigned shared tasks is an inference. The specific value of one named owner (Apple's DRI, RACI) rests on practitioner accounts only (weak).

### Cited Findings
- **Strong.** Karau & Williams (1993, *JPSP*) meta-analysed 78 studies and found social loafing robust across tasks and populations. The strongest moderators were evaluation potential, expectations about co-workers' performance, task meaningfulness and culture. Loafing was smaller among women, in Eastern cultures, and on complex or meaningful tasks. — [Wikipedia: Social loafing](https://en.wikipedia.org/wiki/Social_loafing); [Simply Psychology](https://www.simplypsychology.org/social-loafing.html)
- **Strong (theory backed by the meta-analysis).** Their Collective Effort Model holds that people work hard in groups only when they expect their effort to make a difference to a valued outcome. Because one person often cannot see their own effect on a group result, expectations fall in groups. — [Wikipedia: Social loafing](https://en.wikipedia.org/wiki/Social_loafing)
- **Strong (in its original domain).** Fischer et al. (2011, *Psychological Bulletin* 137(4):517–537) pooled more than 7,700 participants and 105 independent effect sizes and found an overall bystander effect of g = −0.35. The effect was weaker in clearly dangerous emergencies. — [Uni Regensburg record](https://epub.uni-regensburg.de/64801/)
- **Weak (practitioner account).** Apple reportedly assigns a "Directly Responsible Individual" (DRI) to every task so that one person always answers for a result, according to Lashinsky's *Inside Apple* (2012), a journalistic book based on interviews. I found no independent empirical evaluation. — [Hachette, Inside Apple](https://shop.hachettebookgroup.com/products/inside-apple-3); [iCulture](https://www.iculture.nl/nieuws/inside-apple-over-bedrijfscultuur-van-apple-vanaf-25-januari-in-de-winkel/)
- **Moderate.** Google's Project Aristotle lists "Structure & clarity" (clear roles, goals and plans) and "Dependability" among its five team dynamics. — [Google re:Work guide](https://rework.withgoogle.com/intl/en/guides/understand-team-effectiveness)

### Inferences
- **The core design implication fits the app.** An *assignee* field (one named person per item, optional) attacks the main loafing moderator, identifiability, without any scoring. A visible "unassigned" state is a natural place where diffusion of responsibility would show up.
- **Tension with "never compare people".** Karau & Williams found that *evaluation potential* reduces loafing, but evaluation is exactly what the app avoids. The calmer lever with the same evidence base is *identifiability plus meaning*: show who owns each item, never rank or tally it. Making a contribution visible to the group is different from evaluating it.
- Single ownership is supported mainly by analogy (loafing and bystander research) and practitioner lore (DRI, RACI). Describe it as "well-grounded by analogy", not "proven". RACI as a formal matrix is probably too heavy for households and friend groups.
- Bystander research suggests that an item visible to "everyone" in a Space may be less likely to be picked up than one assigned to one person. This is inference only (see Gaps).

### Gaps
- I found no controlled study of the bystander effect or social loafing specifically in *shared digital to-do lists* (for example, completion rates of assigned vs unassigned items). That is the key missing evidence.
- I found no empirical study of RACI or DRI outcomes.

## 3. Transparency and progress visibility (progress principle, visual boards, surveillance risks)

### Takeaway
Seeing progress on meaningful work is linked to better motivation and mood (moderate: one large diary study, influential but not replicated as a whole). Kanban and visual-board benefits are mostly asserted rather than rigorously shown (weak). Visibility tipping into *monitoring* reliably raises stress without improving performance (strong: meta-analysis). The design line runs between "the work is visible" and "the person is watched".

### Cited Findings
- **Moderate.** Amabile & Kramer analysed about 12,000 daily diary entries from 238 people on 26 project teams in seven companies. Of all the events that could improve inner work life (emotions, motivation, perceptions), *making progress in meaningful work*, even a small win, came first. People were most intrinsically motivated and happiest on progress days. — [HBR Store: The Progress Principle](https://store.hbr.org/product/the-progress-principle-using-small-wins-to-ignite-joy-engagement-and-creativity-at-work/10106); [MindTools summary](https://www.mindtools.com/?p=57468)
- **Moderate.** Setbacks had an outsized negative effect on inner work life compared with progress. More than 28% of minor events triggered major reactions. — [Concepts: Progress principle](https://concepts.dsebastien.net/concept/progress-principle/); [GRF CPA summary](https://www.grfcpa.com/resource/surprise-little-wins-motivate-employees-best/)
- **Weak.** A systematic mapping study of Kanban in software engineering (Ahmad et al. 2018, *JSS*) screened 382 studies down to 23 primary studies. It found the literature mostly descriptive, with little rigorous evidence, so the real benefits are hard to judge. — [Lero record](https://lero.ie/bibliography/kanban-in-software-engineering-a-systematic-mapping-study/); [Oulu repository](https://oulurepo.oulu.fi/handle/10024/24626)
- **Strong.** Ravid et al.'s meta-analysis of electronic performance monitoring (*Personnel Psychology*, about 94 samples and about 23,000 people) found monitoring associated with higher worker stress however it was configured, and *no* evidence that it improves performance. Transparent, less invasive monitoring was linked to better attitudes. — [Microsoft Research](https://www.microsoft.com/en-us/research/?p=678669); [Ravid et al. PDF](https://www.Gwern.net/doc/sociology/technology/2022-ravid.pdf)
- The publication date of Ravid et al. differs across sources (2020 conference version, 2022 PDF revision, 2023 citation). — [Microsoft Research PDF](https://microsoft.com/en-us/research/uploads/prod/2020/07/NFW-Ravid-et-al.pdf)
- **Moderate.** Dourish & Bellotti's "shared feedback" lets people see others' work and judge their own progress against the group's. — [Dourish & Bellotti 1992](https://www.dourish.com/publications/1992/cscw92-awareness.pdf)

### Inferences
- **The progress principle fits the app strongly**, applied at the *Space or project* level: completed checklists, a gentle "3 of 7 done" for a project, and a satisfying moment when something is ticked off. All of these celebrate *the work moving*, not *who moved it most*.
- **The monitoring meta-analysis directly supports "never score people".** Per-person completion counts, "last active" timestamps, or "X hasn't opened this in 5 days" would be monitoring-like signals. The best evidence links them to stress with no performance gain.
- Showing "who completed this" on a single item is an *authorship* awareness cue (Gutwin & Greenberg) and is low risk. Aggregating those cues into per-person totals turns them into monitoring.
- Because setbacks weigh heavily, an app should avoid loud "overdue" or red failure states in shared views. This fits the "one urgency" calm design.
- Treat claims that visual boards themselves improve throughput as unproven. The plausible mechanism is awareness and progress visibility, not the board format.

### Gaps
- I found no rigorous study that isolates the progress principle at *team* level (shared progress visibility) as distinct from individual progress.
- I found no peer-reviewed evidence on monitoring-like features in *non-employment* groups (families, friends). The Ravid evidence is from workplaces with power asymmetry, so applying it to households is an inference.

## 4. Async vs sync communication: interruptions, notifications, meetings, status updates

### Takeaway
Interruptions are frequent, and people compensate by working faster at the cost of more stress (moderate to strong across several studies). Notifications are kept largely for *passive awareness*, and delivering them at natural breakpoints reduces their cost (moderate). Daily stand-ups are polarising and often perceived as wasteful (moderate). For written async check-ins vs stand-ups I found no head-to-head experimental evidence.

### Cited Findings
- **Moderate.** Mark, Gonzalez & Harris (CHI 2005) observed 24 information workers. 57% of "working spheres" were interrupted, and most interrupted work was resumed the same day only after more than two other activities in between. — [Mark et al. CHI05 PDF](https://www.interruptions.net/literature/Mark-CHI05-p321-mark.pdf)
- **Weak/contested.** The popular "23 minutes to refocus" figure is a rounded public version of this research. The paper reports a resumption lag of about 25 minutes 26 seconds, and it measured *return to the task*, not regained concentration. — [Silicon Canals](https://siliconcanals.com/t-work-interruptions-23-minutes-275-pings-organisational-focus/); [ScienceBlog](https://scienceblog.com/t-23-minutes-return-focus-after-interruption/)
- **Moderate.** Mark, Gudith & Klocke (CHI 2008) found that interrupted people finished tasks faster with no loss of quality, but reported significantly more stress, frustration, time pressure and effort. — [Mark et al. CHI08 PDF](https://www.ics.uci.edu/~gmark/chi08-mark.pdf)
- **Moderate.** Iqbal & Horvitz (CSCW 2010) did a two-week field study of email notifications. People valued them mainly for *passive awareness*, not as triggers to switch tasks. With notifications off, some people self-interrupted more to check, while others focused better. — [Iqbal & Horvitz CSCW 2010 PDF](https://www.erichorvitz.com/shamsi_iqbal-eric_horvitz_cscw_2010.pdf)
- **Weak (unverified secondary quote).** An earlier Iqbal & Horvitz (CHI 2007) paper is quoted as finding about 10 minutes spent on alert-triggered switches, plus another 10–15 minutes before returning to focused work. I could not verify this against the original. — [Intelligent notification survey, arXiv](https://arxiv.org/pdf/1711.10171)
- **Moderate.** Iqbal & Bailey (CHI 2008) found that holding notifications until task breakpoints reduced frustration and reaction time compared with immediate delivery. — [Iqbal CHI08 PDF](https://www.interruptions.net/literature/Iqbal-CHI08.pdf)
- **Moderate.** Stray, Moe & Sjøberg observed 102 daily stand-ups and interviewed 60 members of 15 teams. Stand-ups were often hard to run well, and many members had negative experiences, which the authors link to lower job satisfaction, trust and well-being. — [arXiv 1808.07650](https://arxiv.org/pdf/1808.07650.pdf)
- **Moderate.** A survey of 221 developers found average neutrality with polarised views: junior developers were most positive, while seniors and members of large teams were most negative. — [SINTEF record](https://sintef.no/en/publications/publication/1468920)

### Inferences
- **"No ping per edit" is well supported.** Interruptions cost stress even when output holds, and much of a notification's value is awareness, which can be delivered passively in the workspace (Dourish & Bellotti) without interrupting.
- Iqbal & Horvitz's finding that some people *self-interrupt more* without notifications is a caution. A calm app should still give a *reliable place to look*, such as an in-app "what changed in this Space" view or a digest, so users don't compulsively check.
- Breakpoint and batched delivery is the evidence-backed middle ground. For a planner, natural breakpoints might be a daily digest, the moment a user opens the Space, or only events addressed to *you*, such as being assigned an item or reaching a scheduled point.
- Asynchronous written status that comes from the artefact (checked items, assignees, dates) fits the stand-up evidence: it gets the awareness benefit without the meeting cost.

### Gaps
- I found no controlled comparison of synchronous stand-ups vs asynchronous written check-ins.
- I did not retrieve rigorous meeting-load studies (for example Rogelberg's work) within this budget.
- The interruption research uses knowledge workers on desktops. Evidence on mobile notifications for *household or friend* coordination was not found.

## 5. Psychological safety, recognition and comparison (leaderboards)

### Takeaway
Psychological safety is reliably linked to learning behaviour and performance (strong: meta-analysis, though mostly cross-sectional so causality is not established). Project Aristotle is an influential but internal, non-peer-reviewed corporate study (moderate/weak). Evidence on leaderboards and gamified comparison at work is mixed: the clearest harms are to engagement, well-being and felt pressure rather than proven performance losses (weak to moderate). That pattern supports the app's no-comparison rule.

### Cited Findings
- **Moderate (foundational).** Edmondson (1999, *ASQ* 44(2)) studied 51 teams in a manufacturing company. Team psychological safety, "a shared belief that the team is safe for interpersonal risk taking", was associated with learning behaviour, and learning behaviour mediated the link to team performance. — [Edmondson 1999 PDF, MIT-hosted](https://web.mit.edu/curhan/www/docs/Articles/15341_Readings/Group_Performance/Edmondson%20Psychological%20safety.pdf); [Harvard DASH](https://dash.harvard.edu/entities/publication/13a7b031-0fdd-45ec-a7e0-2b80e2bc679f)
- **Strong (correlational).** Frazier et al. (2017, *Personnel Psychology* 70(1):113–165) meta-analysed 136 independent samples (more than 22,000 individuals, nearly 5,000 groups). Psychological safety predicted task performance and citizenship behaviour beyond related constructs such as leader relations and engagement. Most included studies were cross-sectional. — [MD-SOAR record](https://mdsoar.org/handle/11603/4275); [PsychSafety field guide](https://explore.psychsafety.com/n/frazier-et-al-2017/); [ScienceForWork](https://scienceforwork.com/blog/psychological-safety/)
- **Moderate/weak (internal corporate study).** Google's Project Aristotle names five dynamics: psychological safety, dependability, structure & clarity, meaning, and impact. Psychological safety is described as foundational. Composition variables such as colocation, extroversion, individual performance, workload, seniority, team size and tenure were reportedly *not* significantly linked to effectiveness. — [Google re:Work](https://rework.withgoogle.com/intl/en/guides/understand-team-effectiveness)
- **Weak.** The widely shared figure that psychologically safe teams outperformed others by 27% comes from secondary articles, and I found no primary source for it. — [Mindset Online](https://mindsetonline.com/google-project-aristotle-180-teams-psychological-safety/)
- **Moderate.** A field study of gamified work among telemarketing staff (*Journal of Business Research*, 2021) found negative effects on engagement and well-being, moderated by willingness to participate. Low-satisfaction staff reported more stress, and some feared public shaming. — [UNamur research portal](https://researchportal.unamur.be/en/publications/uncovering-the-dark-side-of-gamification-at-work-impacts-on-engag)
- **Weak (contested).** A small lab study (n = 34) found no link between leaderboard position and physiological stress (heart-rate variability) or performance. — [Sustainability 2021, RePEc](https://ideas.repec.org/a/gam/jsusta/v13y2021i12p6608-d572210.html)
- **Weak.** A survey experiment (n = 156) found that a public leaderboard raised motivation *and* perceived pressure and social comparison. Separate work suggests that negative leaderboard feedback can be worse than no feedback at all. — [EdUHK repository](https://repository.eduhk.hk/en/publications/the-winner-takes-it-all-effects-of-leaderboard-based-feedback-on-/); [Hawaii ScholarSpace](https://scholarspace.manoa.hawaii.edu/signposting/describedby/7e2be796-8a77-4ac2-bfe5-8b851f39af88)

### Inferences
- **The no-comparison rule is well justified.** Leaderboards reliably raise *pressure and comparison* and can harm engagement and well-being for lower performers, while performance benefits are unproven. In families and friend groups, where "lower performers" are partners or children, the comparison cost likely matters even more (inference).
- Psychological safety in a shared planner probably means *low-cost ways to say "I can't" or "I'm stuck"*: unassigning yourself without fuss, no public "overdue" shaming, and no visible "seen but didn't act" signals. This is a design inference from the construct, not tested.
- Recognition that fits the evidence and the calm rule is *acknowledging the work* (an item shows who did it, a project shows it's finished) rather than tallies or streaks. Aristotle's "dependability" and "structure & clarity" map onto assignees and dates more than onto praise mechanics.

### Gaps
- I found no rigorous study of *appreciation features* (thanks, kudos) in small shared-task tools, or of whether they turn into pressure.
- Psychological safety research is workplace-based. Its application to households is unstudied in the sources I found.

## 6. Household and family shared labour: mental load and shared lists

### Takeaway
Daminger (2019) gives the best-grounded breakdown of the "mental load" into four stages: anticipate, identify options, decide, monitor. Women do more of the anticipating and monitoring, while deciding is more evenly shared (moderate: qualitative interviews, small elite sample). I found no peer-reviewed evidence that shared list apps actually redistribute this labour. Plausibly, lists make the *execution* and *decision* stages shareable while the *anticipation* and *monitoring* stages stay with whoever creates and checks the list.

### Cited Findings
- **Moderate (qualitative).** Daminger (2019, *American Sociological Review* 84(4):609–633), based on interviews with 35 couples (70 individuals), defines cognitive labour as anticipating needs, identifying options, deciding among them, and monitoring progress. — [Harvard Kennedy School Inequality program](https://inequality.hks.harvard.edu/publications/cognitive-dimension-household-labor); [JSTOR Daily](https://daily.jstor.org/the-gendered-labor-of-noticing-and-anticipating)
- **Moderate.** Women did more cognitive labour overall, especially anticipation and monitoring, while decision-making was more evenly shared. — [Cornell Evidence-Based Living](https://evidencebasedliving.human.cornell.edu/blog/women-carry-most-of-the-mental-load-of-running-a-household); [JSTOR Daily](https://daily.jstor.org/the-gendered-labor-of-noticing-and-anticipating)
- **Weak (non-peer-reviewed).** A Cardiff University student project notes that many apps aim to split *physical* chores more equally but don't address the invisible mental load. — [Cardiff project archive](https://pats.cs.cf.ac.uk/!archive_desc?p=1025)
- **Weak (vendor commentary, commercial interest).** Vendor commentary argues that most shared tools make information easier to share without changing *who is expected to notice, update and act*. — [memx blog](https://memx.app/blog/mental-load-family-ai-memory/)
- **Weak (unverified).** A Life360 survey cited secondarily claims US parents spend 17 hours a week coordinating family schedules. I could not verify the original. — [Children's Mercy](https://www.childrensmercy.org/parent-ish/2025/06/mental-load/)

### Inferences
- Mapping Daminger's stages onto features:
  - **Anticipate:** whoever adds items is doing it. Anyone in the Space adding items, plus recurring or scheduled points, can move some anticipation from a person to the system.
  - **Identify:** notes attached to items.
  - **Decide:** comments or notes.
  - **Monitor:** assignees and completion states. Visible ownership lets monitoring become "glance at the Space" rather than "remember and nag".
- **Risk:** if one person creates every item and assigns every task, the app can *formalise* rather than reduce that person's load, because they become the list manager. Neutral attribution such as "added by" could show this imbalance to the couple without scoring it. This is a sensitive area, and any such signal must avoid becoming a comparison, which the app forbids. The safer path is to make *self-assignment* and *adding items* equally easy for everyone.
- Reminders sent by the app (scheduled points) rather than by a partner may reduce the interpersonal cost of monitoring ("nagging"). This is plausible but untested in the sources found.

### Gaps
- I found no peer-reviewed CHI/CSCW study measuring whether shared family list apps change the distribution of cognitive labour. A targeted ACM DL search ("family coordination", "household management app", "mental load CHI") is recommended.
- Daminger's sample is small and relatively affluent. Her 2025 book (*What's on Her Mind*, about 100 couples) was seen only in a secondary mention and not verified.
