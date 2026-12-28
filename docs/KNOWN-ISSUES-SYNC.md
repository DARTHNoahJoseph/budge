# Whole-Budge sync and shared Spaces: known issues

Moved here from AI station part 2's build notes on Dec 28, 2026, after the final review. None has to be fixed before part 2 ships (the final
reviewer looked at each). The task that comes right after shipping ("R79" in the notes) starts with **6** and **8**, then the deleted ideas
that come back. "He" is Ed, the made-up person in the examples.


Read from top to bottom on the final code (Dec 25). I ran the main steps of each again, on this version and on `b0599eb`, where there's a script or a short way to do it. "(Read.)" means I went by the code, or by a run from an earlier round. "Before" is `b0599eb`, the app without this task. The numbers are the old ones, so notes elsewhere still fit. 3 is settled, 14 went with F2, and 16 is in 10 now. Rarer forms, with their steps and seeds, are in "The older list" below.

**Who can hit it:**
- **Anyone:** ordinary use on two of his phones, where one hasn't heard of the other yet.
- **Signal:** a connection also has to drop, or two phones sync, at a bad moment.
- **Two places:** only with an idea that he has privately and that's also in a shared Space.
- **Off:** only if he turns whole-Budge sync off, or off and on.

A, B and C are his phones. Olive is the other person. Mine, Attic and Den are his own Spaces; he shares Yard and Club with her.

### Something private can be read by others

None of these happens without him sharing something himself.
- **He shares a whole Space.** *Anyone.* Every idea in it is shared, also with what his other phones wrote there and send later.
- **What had synced goes along with an idea he shares.** *Anyone.* Also if the phone he shares it on hadn't shown it yet.
- **An idea that was shared already.** *Anyone.* What he wrote in it and hadn't sent goes along when it moves to another shared Space.
- **He shares a Space of his own that shows his private version because he had put hers there.** *Two places.* 1. Trip is in Yard, and his own version in Mine. A hasn't synced since hers came back, and shows hers. 2. On A he puts hers in Attic, and leaves Yard. 3. Attic on A shows his own version now. 4. He shares Attic. (12 of 96 cases of `q8`.)
- **8. An idea of his that he puts in Club, while hers with the same origin is in Yard.** *Two places,* or an ordinary idea that he puts in Club on one phone and in Yard on the other. His phone shows one idea in both. Which version it shows can differ by phone, and taking it out of one puts the version that phone shows over the other.
  **If Club is no longer shared, or is deleted, what he had put only in Club goes to Yard, and people in Yard who weren't in Club can read it.** His screen said Yard too, but he never put it there himself. The same before. (Seeds 9661228 and 68121.)

### A deleted idea comes back

First for the later task (R79). No words are lost.
- **He deletes a Space and then an idea from it, before his other phone has heard.** *Anyone.* 1. Trip is in Mine on A and B. 2. On A he deletes Mine and then Trip, or the other way round. A syncs. 3. B syncs, and Trip is back, in no Space. The same before. If A syncs between the two deletes it stays deleted.
- **He deletes an idea on A, and has something on B that hasn't synced: he moved it, or wrote in it.** *Anyone.* It's back, for that. Also if he put it in a second Space on B, synced or not. The same before. If B's move had synced, it stays deleted now; before, his phones showed different things.
- **Worse than before:** *Anyone.* 1. Trip is in Attic. 2. A moves it to Mine and syncs. 3. B, which hasn't heard, deletes Trip and the Space Mine. 4. It's back on both, in no Space. Before, it stayed deleted.
- **He turns sync off and on again on B, and deletes Trip while it's off.** *Off.* If A hasn't heard, A sends it up again. The same before.
- **He deletes an idea and taps Undo.** *Anyone.* It's back, as he asked. A line written on another phone meanwhile doesn't show on this one until it changes. The same before.
- **Private words he deleted, when a Space is deleted with them.** *Two places.* He deletes his private version on A, and Mine, and B had a line that hers never had: his version is back on both phones, private. It can be back twice, once with that line and once without. (F3; ordinary run `pf` 2018. Read; I didn't look for the cause.)
- **Once after the update,** if a phone's first sync is the one that hears of such a delete.

### Words can be lost

- **1. He has moved the same idea to two different places on two phones.** *Anyone.* 1. Trip is in Mine on A and B. 2. On A he moves it to Attic and changes a line. On B, which hasn't heard, he moves it to Den and changes the same line. 3. Both sync. Both show B's words. A's are only on the server. 4. If he moves it to Attic again, A's words are gone.
  - It's the same if he moves it to Den on B and deletes the Space Mine on A. The phones show one idea, but the server has two copies. A title or a changed line of A's can then be on the server only, with no phone showing it. (`t24`: two copies in all 50 cases, before too.)
  - A line or time he deletes on one of them can stay on a third phone. (Seed 9710095.)
  - His phones have put it in Mine and in Attic, with a line only in Mine's. On B he moves that one to Den just as he deletes Den on A: that line is gone.
- **9. A phone that hasn't heard sends its older version over a newer one.** *Anyone.* The same before.
  - 1. Trip is in Mine on A and B. 2. On A he changes a line, a title or a tick, and A syncs. 3. B, which hasn't heard, had moved Trip to Club, and syncs. B's older line counts. A new line isn't lost. (Seed 9710069.)
  - A phone brings back a deleted idea for an unsent line, or its answer was lost and it sends the same again: its older title or line goes over what's newer.
- **10. He turns sync on again on a phone, and had changed an idea there while it was off.** *Off.* For an idea of his own the server's version counts. A changed line or a title is only in the backup that turning sync on makes. A new line, a time or a check-in can stay on that one phone, also when it's his own version of an idea she still has in Yard. The same before.
  - If another phone has made his version an idea of its own meanwhile, both are kept whole. Except if nothing says so yet when that phone turns sync on: then it's as for any idea of his own. 102 of 432 cases, for a title, a changed line or a deleted line.
  - With sync off he took the idea out of a shared Space into a new one of his own: a title or changed line can be gone if A syncs between that phone's first two syncs. (Read; 24 of 96 cases in round 4, 64 before.)
  - If he shares the Space Mine itself before that phone turns sync on, anything he wrote there can be lost, but only if the server is slow just then.
- **11. He writes a line on B just as A moves the idea or deletes its Space.** *Signal:* only if B sends it between A's read and A's write. Then only B shows it, and if the idea then becomes two, it's gone. (`t27`: 14 of 66, 39 before.)
  - *Worse than before:* if Olive adds a line just as he takes the idea out of their Space on B, and only A had heard of it, A shows it and B doesn't. (Read.)
  - **An AI's note is worse off (m-2):** one that lands in the second between a phone's read and its write of a move is on no phone, though the AI was told it was added. **Must be fixed in part 3, before any AI can connect.**
- **12. He writes on B in a Space that A has deleted.** *Signal:* B's read has to fail and its write get through. The server refuses it, and it's gone. The same before.
  - B's change can also land just before the Space itself is deleted, and go with it. Changed lines and titles were lost before, too. **If the idea is in Yard as well, a new line is worse now:** it used to stay on that phone. (`t35`.)
  - A line changed on B as it moves the idea to no Space: A's version wins if A, not having heard, deletes the Space.
  - A check-in never brings a deleted idea back. It goes with it.
- **13. He deletes an idea on B, offline, that he writes in on A.** *Anyone.* When both have synced it's gone everywhere, with the new line. He did delete it. The same before. If he also moved it on A, A used to keep it, and B didn't show it. (`w6`: 38 of 135.)
- **2. He writes on one phone at the very moment another makes an idea two.** *Two places, signal.* What's written between that phone's read and its write can be lost. (Read.)
- **4. A makes an idea two, and B loses its signal in the middle of that.** *Two places, signal.* If hers then goes to Mine, or Mine is deleted, B's unsent change to his own goes to hers. (Read.)
- **5. He deletes the Space his private version is in, on a phone that hasn't heard of the two.** *Two places.* His words stay. But if he had taken hers out of Yard into a Space of his own by then, his version goes over hers.
  - **And one loses his:** A makes the two, is cut off before the old copy goes, and he then deletes that Space on A itself. If B or C still shows his version, it's kept. If he has no other phone, it's gone. *Two places, signal.* Before, it depended on where A was cut off. (An ordinary idea can get here too, if he puts it in Club on A while B moves it.)
- **15. A makes the two and is cut off, and he takes hers out of Yard before the others have heard.** *Two places, signal.* C, with something unsent for his version, writes it over hers. His words are all there; what was new in hers is gone, if Olive hasn't got it. (4 of 842.)
- **17. He adds a line to hers, and leaves Yard before it has synced.** *Anyone:* what he hasn't sent for a shared idea is gone when he leaves its Space. The same before. *Two places:* also if another phone was cut off while it made the two. Before, it was kept then. (Read.)
- **18. Two of his ideas say exactly the same, and he turns sync off and on.** *Two places, off.* What he had just typed in one can go back to the older words there. It's still in the other. (Read.)
- **6. He's removed from Yard in the middle of moving his own idea there.** *Signal.* The move deletes his copy in Mine, the write to Yard is refused, and every word is gone. The same before. (Read.)
- **7. He puts his version back in Yard, and Olive has had hers back by Undo meanwhile.** *Anyone.* His is written over hers. The same before. (Read.)

### Something extra, or in the wrong place; no words lost

- **He shares the Space Mine on a phone while sync is off there.** *Off.* His other phones then show two Spaces called Mine, the private one and the shared one, with the same ideas in both. The same before. If he also writes in one of those ideas on that phone before sync is on again, that idea can become two. Before, it stayed one.
- **He gets a second, private idea when he shares one that his other phone had something unsent for.** *Anyone.* Decided by the founder on Dec 24. 1. Trip is in Mine. 2. On B he moves it to Club. 3. On A, which hasn't heard, he has written, changed or deleted something, also if he took that back, or has a note half written. 4. Trip is in Club, and he has A's version as a private idea. (`y3`: 24 of 64. `vs`, with Mine deleted: 13 of 72.) Also if B only deleted a line and the Space Mine.
- **He gets a second, private idea when he turns sync on again and that phone's version says something else.** *Two places, off.* Claude's call (R127), in line with the founder's rule for unsynced words. Also if the phone was only behind.
- **B moves an idea to Yard, and A, which hasn't heard, deletes the Space it was in.** *Anyone.* He also has it as it was, private, in no Space. (`t24`: 48 of 50. Before, his phones showed different ones.)
- **Olive stops sharing Yard, or he leaves it, just as he takes the idea out.** *Anyone.* He has two, one with the unsent line of the other phone. **Worse than before,** when it was one. (`t22`)
- **A phone's read fails, or comes just before another phone's move, and its write gets through.** *Signal.* The idea is back where it was as well. From or to a shared Space that's two ideas now. Before, it was one that said different things on different phones. (`t12`, `t20`.)
- **Two private ideas that say the same.** *Two places.* He deletes a Space on a phone that hasn't heard of the two; turns sync off just as another phone makes them; one request fails at a bad moment; or he deletes a Space where another phone had just put the new idea and a third has it already (F1). Also seen when B's syncs keep being cut off and it then deletes the Space. (Seed 9671961, new; the same without F1 and F2. I read its steps, not the cause.) Before, there was one, that mixed the two or lost words.
- **He deletes his private version just as another phone makes the two.** *Two places.* It's back, as the private one.
- **S4.** *Two places, off.* He moves the idea to Attic on C and changes nothing else. After sync is on again, C shows it in Attic and Mine, the others in Mine.
- **After an idea becomes two he sees two with similar names, and nothing says why.** *Two places.* A pin stays with the shared one. (Read.)
- **He's removed from a Space, and two phones have unsent work in it.** *Signal.* One can end with that Space twice, and tries to send it at every sync. Before, the plain steps did it every time. (Read.)
- **Phones can show the same idea in different Spaces,** if one deleted it and another had put it in two. *Anyone.* (Read.)

### One phone lacks something, or keeps something, until it changes

*Anyone,* and the same before unless it says otherwise.
- **Long chains of moves and Space deletes, with signal cut (m-3).** *Two places, signal.* One phone can keep a line the others lack: 12 of 800 random runs in the final review. Never lost on the phone he typed it on. The cause isn't known.
- **A deleted line stays on a phone that hadn't heard,** if its Space is then deleted, or the idea moved. (Seeds 9650934, 900594.) If he then changes that line, it's back everywhere.
- **A line or time he takes out of an idea he has just moved,** if it came in after the move and his write failed, stays on the other phone. (`t37`: 12 of 32, 29 before.)
- **A line that another phone wrote in an idea someone had deleted,** and that a third phone brings back, doesn't show on the first. (Read.)
- **Hers can lack a line he deleted from his own version.** *Two places.* Only on one phone, until that line changes. (`x5`. Before, that phone didn't show hers at all.)
- **A check-in of a time that was made and taken away before it synced** stays on that phone only. (Seed 8503474.)
- **Undo of a deleted line does nothing he can see,** if the idea has left that phone since. (Read.)
- **She takes a time back with Undo just as he moves the idea.** *Signal.* The time before her Undo stays. **Worse than before** for her if she's in the Space it goes to: her own phone used to keep the right one. (`t41`; seed 8391438, by the millisecond.)
- **An idea can end where one phone put it, not where he put it last.** *Signal.* (Seed 9651305.) A deleted idea can be back on Olive's phone only, in her own Yard. (Seed 9631003.) A deleted one can be back on his. (Seed 8700249.) (Seeds only; I haven't looked for the causes of the first two.)

### Slower

- **A row the server always refuses makes every sync of that phone a full read** (finding 9; for the final review). If it's in an idea that's to become two, then stopping sharing, turning sync off and deleting a Space wait for it, and the app only says "offline".
- **The server has to be updated first.** On one without `live_since` this app makes more second ideas than it needs to. Nothing is lost.

An AI that only knows the old id (finding 6) went to Task 5.

## The older list

Known issues as they stood on `f2a34c4`, kept for the rarer forms, the steps and the seeds. **Where it differs from the list above, the one above counts.** Number 14 is fixed, and seeds 9600729 and 8900981 pass now. "This round" means round 5 or earlier.

This is the whole list now, after "The last fix (N1)". "Same on `b0599eb`" means I ran it there. **Worse** marks what `b0599eb` does better. Number 3 is
settled and gone, and 13 and 14 are new; the other numbers are as they were. `t12` and so on are scripts in the scratch folder `t4b6/probes`.

### Private words that can still reach a shared Space

Only what he does himself, or what had synced. Each is in the table at the top.
- **He shares a Space itself.** Every idea that lives in it is shared, with what his other phone hadn't sent for it yet.
- **He shares a Space of his own that shows his version because he had put hers there.** 1. Trip is in Yard, and his own version in Mine. A hasn't synced since hers came back, and shows hers. 2. On A he puts hers in Attic too, his own, and leaves
  Yard. 3. Attic on A shows his version now. 4. He shares Attic. His version is in it. On the phone where he left Yard, Attic showed it before; another phone that hasn't heard never showed it, and shares it all the same. (12 of the 96 cases of `q8`; the same on `a68c18f`.) If his version was already an idea of its own when he left Yard, it stays private. I can't tell the two
  kinds of "in Attic" apart without that: he can have put his own version there on B.
- **What had synced goes along,** also if the phone that shares the idea hadn't shown it yet.
- **An idea that was shared already** (R118): what's unsent goes along when it moves to another shared Space.

### First for the later task (R79): deleted ideas that come back

**A Space and an idea from it, both deleted before his other phone has heard.** Ordinary use, and same on `b0599eb`.
1. Trip is in Mine, on phones A and B.
2. On A, delete the Space Mine and then Trip, or Trip and then Mine. Sync.
3. B hasn't heard. It syncs, and Trip is back, in no Space.

One order is fixed this round (N3): delete Mine, *sync*, then delete Trip. The rest isn't: Mine and everything in it is gone from
the server by then, so nothing says that Trip was deleted.

**He deletes an idea on one phone, and had just done something to it on the other.** Same on `b0599eb`. Trip is in Mine on A and B.
- *On B he puts it in Attic too.* On A, which hasn't heard, he deletes it. It's back, in Attic. Also if B had sent that already.
- *On B he moves it to where it already is, or writes in it, not sent yet.* It's back, for that.
- *On B he puts it in Attic too, or moves it there. On A, which hasn't heard, he deletes the Space Mine, and later Trip.* The delete
  goes to Attic, but the copy is in no Space. It's back. (Seeds 600001, 600085, 604390.)
- *On B he makes the Space Shed and moves it there, and B's sync fails.* On A, which hasn't heard, he deletes it. It's back, in
  Shed. (Seed 1103435.)
- *O2. **Worse than `b0599eb`.*** 1. Trip is in Attic on A and B. 2. A moves it into Mine and syncs. 3. B, which hasn't heard, deletes Trip and
  the Space Mine, and syncs. 4. A syncs. Trip is back on both phones, in no Space. On `b0599eb` it stays deleted, unless hers is back by
  then. (Ordinary runs 28 and 994.) A, which still shows Trip, can't tell this from the idea in N6, which nobody deleted.
- *On B he turns sync off and on again, and deletes Trip while it's off, or deletes Mine and then Trip after.* If A hasn't heard, A
  sends it up again. (Seeds 500907, 501075, 502802.)
- *He deletes Trip, that phone syncs or tries to, and he taps Undo.* It's back, as he asked, but a line written on another phone
  meanwhile doesn't show on this one until it changes. Whether the delete got there or not makes no difference. (Seeds 300479,
  1402978, 1403867.) The same when Olive deletes a shared idea and one of his phones,
  whose answer was lost, sends it again. (Seed 904339.)

**Two copies of his own, and one in a Space that's deleted.** His phones have put Trip in Mine and in Attic at once, with a line
that's only in Mine's. On B he moves that one to Den just as he deletes Den on A. Trip stays in Attic, without that line. On
`b0599eb` Trip goes from both phones, though it's still live in Attic on the server.

**An idea deleted in the way N3 fixes can still come back once** if the phone's first sync after the update is the one that hears
of it, or if another write on the server had begun before it and landed later.

### Words can be lost

**14. What he wrote on a phone that had moved his version to a Space he then deletes on the other** (new; the same on `3fbd4b5` and `3028631`). Only for an idea that was in two places before the update. The steps are under "One more way to lose
words", in "The decided changes". (Seed 9600729, `q9`.)

**1. Two copies that are both a person's own** (left as today, by your decision). Same on `b0599eb`.
1. An idea in Mine on phones A and B. Both lose their signal.
2. On A, move it to Attic and change a line to "words from A". On B, move it to Den and change it to "words from B".
3. Both sync. Both phones show B's words. A's are only on the server, in Attic's copy, unseen.
4. On A, move the idea to Attic. "words from A" is overwritten for good.

It's so for deleted lines and times, too (N4; the same on `a68c18f`, and in some orders not on `b0599eb`): 1. On B he moves Trip from Mine to no Space, and B syncs. 2. On A, which hasn't heard, he moves it to Attic, and A syncs. 3. On A he deletes a line, or a time.
4. All sync. C still shows it, and keeps it. (Seed 9710095.)

**2. An edit in the moment a split takes** (Finding 8; left). A split is one read and then two calls for every ten ideas. What
another of his phones, or Olive's, writes between the read and the calls can be lost. That's true of the old idea, and also
of the new one if another phone made it and has written in it already.

**4. B pulls between A's two calls, then loses its connection, and Trip goes back into Mine or Mine is deleted** (accepted).
B's unsent edit to its private version then goes to the old id.

**16. Written with sync off, when an idea had become two meanwhile.** A new title, a changed line or a deleted line is lost only if the server gives no sign yet of a new idea when that phone turns sync on. That's known issue 10. If he shares the Space Mine itself before that phone turns
sync on, anything he wrote there can be lost, if the server is slow just then. Steps under "When they differ, keep both" and "The last fix (N1)".

**17. A line added to hers, when he leaves Yard while a split is half done** (N5; new in `541f982` in this form). 1. B's sync makes the two ideas, but is cut off before the old copy goes. 2. On A, which hasn't heard and shows hers, he adds a line. 3. On A he leaves Yard before that has synced.
The line is gone. `a68c18f` keeps it in a third idea, `b0599eb` in his own version. If the split was complete, `a68c18f` loses it too, and any shared idea loses an unsynced line when he leaves its Space.

**18. An edit goes back when two of his ideas say exactly the same** (N3; new in `541f982`). 1. As in N1, and A has made the two. 2. On A he moves hers to Attic, and changes it until it says just what his own version says. 3. He turns sync off and on before the others have heard. That idea's older
words are back. What he typed is still in the other idea.

**15. Hers, halfway** (the same on `a68c18f`). 1. Trip is in Yard, and his own version in no Space. A phone makes the two, and loses its connection before the old copy is deleted. 2. On A he takes hers out of Yard into Mine or Attic, before all
have heard. 3. C, with something unsent for his version, syncs after A. C's version is written over hers. His words are all there. What was new in hers is gone, if Olive hasn't got it. In 4 of 842 pairs (`ex`, `HALF=self`), 10 before.

**5. He deletes the whole Space his version is in, on a phone that hasn't heard of the split.** `b25ae95` does the same, and
`b0599eb` loses more.
1. Trip is in Yard, and his own version in Mine. Phone B shows his.
2. A makes the two, and takes Trip out of Yard into Mine (or into Attic, or no Space). A syncs.
3. B, which hasn't heard, deletes the Space Mine. Both sync.
4. B's version is written over Trip. His own words are all there; hers are gone, though by then only he had them. If Trip is
   still in Yard, nothing is lost.

A phone leaves a Space that it's deleting out of what it pulls, so B doesn't see the new idea. Fixing that means changing how
such Spaces are read, which I didn't want to do at the end of this round.

**6. Removed from a Space in the middle of putting an idea there** (out of scope). Ed moves his own idea into Yard, and is
removed from Yard between that sync's pull and its push. The move deletes his copy in Mine, and the write to Yard is refused:
every word is gone.

**7. Putting his own version over a copy that came back** (out of scope). Ed takes the idea out of Yard into Mine and changes
it. Olive has hers back by Undo. Ed's phone is offline, hasn't heard, and he puts his in Yard again. When it syncs, his is
written over hers.

**8. Two copies in two shared Spaces** (out of scope). They stay so, and two phones of one person can show different ones.
Taking the idea out of one puts the version that phone shows over the other. It's also why an idea of his own that he has put
in Club, then changed with sync off, can end up in Yard, if hers has come back there (seed 68121).

**9. A phone's older version over newer work.** Same on `b0599eb`.
- *An idea brought back for an unsent line.* A and B show Yard's idea. B adds a line and doesn't sync. Olive deletes the idea
  and syncs. B syncs, but its push fails, so it has heard of the delete. A renames the idea and syncs, which brings it back.
  B syncs: the title is B's old one everywhere. An offline move, or a delete that's undone, does it too.
- *An answer lost on the way back.* The phone sends the same rows again, over anything newer.
- *A change that got to the server just before his other phone's move.* 1. Trip is in Mine on A and B. 2. On A he changes a line, a title or a tick, and A syncs. 3. B, which hasn't heard, had moved Trip to Club, and syncs. B's older version of
  that line is in Club and on all phones. A new line isn't lost. If A syncs in the middle of B's sync it's the same, but on `b0599eb` A itself still shows the change in 10 of 16. (`ways`.) The same on `a68c18f`.
- *An idea put in a second Space.* Trip is in Yard. B puts it in Mine too, and changes a line. Olive stops sharing Yard. A, which
  hasn't heard, sends its older version to Mine. (Seed 2887.)
- *An idea moved to where it already is.* B moves Trip to Yard, where it is. A deletes it, and Olive undoes that with a new title.
  B's sync puts its old title over hers. (Seed 1001312.)

(Round 1 named seeds 53882 and 46447 as the evidence for this and for the Undo further down. Those seeds don't show it, as
the reviewer found. The steps here and there do; I ran them on both versions.)

**12. A refused write drops the edit.** Same on `b0599eb`. A deletes the Space Mine and syncs. B has an unsent edit in it. B's pull
fails, but its push gets through. The server refuses it, as the Space is gone, and the edit is dropped. (Seeds 2584, 3186.)
- *Just before A's delete of the Space gets there,* in a call of its own, B's edit is taken, and goes with the Space a moment
  later. That can be a while, if A's syncs keep failing before that call. (Seeds 803056, 1102586; `t35`.) If the idea is in Yard too, **a new line is worse here:** on `b0599eb` it stays on that one phone, and here
  it's gone there as well. I left that. This phone can't tell such a line from one he deleted on A, and keeping it would bring
  those back whenever B has been offline.
- *A line that stays on the others.* With sync off, he takes Trip from Yard into Attic, his own, then into Club, and deletes a line,
  all before a sync. Olive and his other phone move Trip to Club but keep that line. Every time, on both versions. (Seed 1000270.)
- *A check-in never brings an idea back.* A takes Trip out of Yard, or anyone deletes it. B, whose pull fails, checks it in. The
  check-in goes with the idea. One difference: with sync off, when A took Trip to a new Space of his own, `b0599eb` shows B's
  check-in on A. That's because it takes A's private idea and the shared one for the same. (Seed 800580.)
- *A line or time B adds just as A deletes the Space* goes along since round 4, unless it falls in the moment of issue 11. (Seed
  801133.)
- *A line A deletes just before it deletes the Space* stays on B only, if B hears of both at once. (Seed 900594; `t27`, `vs`.) If he
  then changes that line on B, it's back everywhere, also with Olive if he had moved the idea to Club. The same on `b0599eb` (`t36`).
- *A line B changes as it moves the idea to no Space, when A, not having heard, deletes the Space it was in.* A's version of that line wins.
  (`t24`.)
- *A line B has changed, and A deletes it and then the Space, not having heard of the change.* B keeps it. (Seed 8090806, `t21`.)
- *A line or time he takes out of an idea he has just moved, if it came in after the move.* 1. Trip is in Yard. 2. A moves it to Club. 3. B, not
  having heard, adds a line. 4. A syncs and gets that line, but its own write fails. 5. A deletes the line. 6. All sync. B still shows it; the
  server and A don't. No words are lost. The delete is sent only to where the idea is going. If A moves it to a Space of his own, it's only so
  when B writes in it again after step 4. In 32 scripted cases that's 12, the same 12 as on `0140ad9`; on `b0599eb` 29. (Seed 8331303, `t37`.)
- *A change taken back just as he moves the idea.* 1. Olive sets a time in Club to 11:40 and syncs, then takes it back to 10:00 with Undo. 2. A moves
  the idea to another Space with 11:40, and syncs. 3. She syncs: her read fails, and her write gets through, to where the idea no longer is. All
  phones say 11:40. The same on `0140ad9`. On `b0599eb` too if she isn't in that Space. **Worse than `b0599eb`** if she is: there her own phone keeps
  10:00, though nobody else sees it, and the phones then disagree: A shows 11:40, and B no time at all. (`t41`; seed 8391438. It depends on the millisecond: if her Undo also touches the idea itself, that brings it back.)
- *With sync off, he adds a line and takes the idea out of Yard in one sync, and Olive has it in Club too.* Only her phone shows that line.
  (Seed 8140246, `t23`.)

**10. Turning sync on on a second phone** takes the server's version of a person's own ideas. Edits made there while it was off
are only in the backup it makes. Same on `b0599eb`.
- *Also an idea he took out of a shared Space while it was off, into a Space he made then.* B's first sync after turning sync on
  lists it in the new Space, and sends the words in its next. If A syncs in between, A sends its version there, and that counts. A
  title or a changed line from B is gone, and a new line stays on B only. In 96 scripted cases it's 24 here and 64 on
  `b0599eb`, those 24 among them. (Seed 1100336.)

- *A line, on C, if another phone turned sync on first:* it stays on C alone, and the others never get it. A line he deleted there is gone on C alone. An idea that another phone made one of its own isn't in this any more, but for the two cases under
  "What's left of the 162".

**11. A line written just as another of his phones moves the idea, or deletes its Space.** Fixed in round 4 (O1) but for one moment: B
sends the line after A has read and before A writes. Then only B shows it, as on `b0599eb`; if the idea then becomes two, it's gone from
there as well. In 66 scripted cases (`t27`, lines and times) that's all 20 where A or the server lacks it. On `b0599eb` it's 36, those 20
among them.
- *Moved to a Space he shares:* the line goes along when the moving phone had heard of it. If not, it stays in a private idea, on both his phones.
- *Olive's line, **worse than `b0599eb`:*** she adds a line to an idea just as he takes it out of their Space on B, and only A had heard
  of that line. A shows it and B doesn't. On `b0599eb` both do. (Ordinary run 2329.)
- *A has just put the idea in that Space, with the line.* On A he adds a line, moves Trip to Yard, and syncs. On B, which hasn't heard, he moves it to Yard and on to Den, or deletes the Space that A chose. Only A shows
  the line. Until now it took A one more sync before B's to end so; since Q3 it reads back at once. **Worse than `b0599eb`** in ordinary run 1125: there B shows it too, though the server has it on neither. (Ordinary runs 733, 1125, 1917.)

**13. A delete can take newer words with it.** 1. Trip is in Mine on A and B. 2. B, offline, deletes it. 3. On A he writes a line in it, then moves it to another Space or puts it in Club too, and syncs. 4. B syncs. Trip is
gone everywhere, and the line with it. He did delete it, and an idea he hadn't moved goes the same way on every version, if A's line got there first. On `b0599eb` A keeps this one and B doesn't. In 135 scripted cases (`w6`) that's 36 (42 in round 5).

### Shared by his own hand

**The founder changed this on Dec 24.** What hasn't synced no longer goes along: it stays in a private idea. So most of this list is gone.

| Entry | Now |
|---|---|
| The founder's own example: a line on A, the idea put in Club on B | **Gone.** Two ideas |
| He takes it out of a shared Space, and it's back there (P4, `w3`) | **Gone** for what hadn't synced. In 12 of 180 the line is with Olive: A had sent it before B's move got there (14 before) |
| One phone has made two of his version, and the other shows only one yet | **Gone.** What he writes on the second stays private |
| An Undo is a move, too (seed 8500957) | **Left.** Trip was in Yard, which he shares, all along (R118) |
| He shares the Space itself; or words had synced | **Left.** See the list above |

### Something extra, or in the wrong place; no words lost

- **An idea he shares while his other phone has something that hasn't synced. An idea more than on `b0599eb`,** and decided (the founder, Dec 24).
  1. Trip is in Mine on A and B. 2. On B he moves it to Club. 3. On A, which hasn't heard, he has written a line in it, or changed or deleted something, or has a note half written. 4. All sync. Trip
  is in Club, and he also has it as it was on A, as a private idea in Mine (in no Space if he deleted Mine), with that line. On `b0599eb` it's one idea. (`y3`: 24 of 64. `vs`, where Mine is deleted: 13 of 72.)
  - *With nothing waiting on A,* it's still two if B deleted a line and the Space Mine (N2), in one sync or with syncs in between: A's idea has that line. Same on `a68c18f`. On `b0599eb` it's one, but the line stays on his other phones. (Ordinary run 2069.)
  - *He deletes the private one of two on A,* and Mine, and B had a line that hers never had: his version is back on both phones, private.
  - *He deletes on A what B has shared,* before A hears of it, and one of them deletes Mine: it stays in Club. The same on `b0599eb`. (Ordinary runs 2209, 2801.)
- **One phone moves an idea, the other deletes the Space it was in.** 1. Trip is in Mine on A and B. 2. B moves it to Yard and writes in
  it. 3. A, which hasn't heard, deletes Mine. 4. Both sync. Trip is in Yard with what B wrote, and he also has it as it was, as a
  private idea in no Space. As on `0140ad9`: 48 of 50 scripted cases
  (`t24`). On `b0599eb` the server keeps both copies too, and his phones show different ones, in all 50. I tried a rule for it: 25 lines, and with the delete first it undid B's move, so it's not in.
- **Olive stops sharing Yard, or he leaves it, just as he takes the idea out.** 1. Trip is in Yard, on A and B. 2. B adds a line and has no
  signal. 3. A moves Trip into Mine and changes the title. 4. Olive stops sharing Yard. 5. All sync. He has two: Mine's, and one with B's
  line. No words are lost. **Worse than `b0599eb`,** which ends with one. As on `0140ad9`. (`t22`)
- **Two private ideas that say the same.** All need an idea that has just become two, and a phone that hasn't heard. *He deletes there the Space
  his version was in:* that phone makes its own of it, too (seed 8080827). *He turns sync off just as a phone makes the two, and on
  again:* the others send theirs as well (seeds 8120406, 8120573). `b0599eb` makes no second idea; it mixes the two.
- **A sync whose read fails, or comes just before another phone's move, but whose write gets through,** puts the idea back where it was. Same on
  `b0599eb` (`t12`, `t20`). If it only had a line to send, that's refused, and gone (`t13`; issue 12).
- **One failed request can make a second private idea** (Finding 7; left): in 28 of the reviewer's 432 cases. In 7 of those a line
  he had deleted is back in the second one. The same 7 fail now.
- He moves his version to Attic on one phone. On the other he puts it in a new Space and deletes the one it was in. Both send that
  before either has heard: he can end up with two private ideas that say the same.
- His unsent edit can become a second private idea in two more cases. One: another phone moved the new idea Mine → Attic,
  sent that, then moved it back and to Attic again before syncing. Two: this phone knows the new idea already, and Trip then
  went Yard → Attic.
- If he deletes his version on one phone while another makes two of it, that delete is dropped, and the idea is back as the
  private one.
- If the new idea is deleted, its Space Mine is too, and hers is in Attic by now, an unsent edit to his goes to hers. By then
  hers is in a private Space of his.
- After a split a person sees two ideas with similar names, and nothing explains why. A pin stays with the shared one. An
  idea with a half-written note becomes two even if both say the same.
- Two phones each showing leftover work from a Space he was removed from: one of them can end with that Space twice, and
  tries to send the second at every sync. An idea he puts in that second one shows there on that phone only. Same on `b0599eb`,
  where the plain steps do it every time: both phones add a line to an idea in Yard, Olive stops sharing Yard, both sync. Here
  those steps end right, and it takes more to get there. (Seeds 84, 703372.)
- *His version and its Space, deleted in one sync.* Trip was in Yard and in his own Mine before the update. A makes two of it,
  deletes Mine and the private one in one sync, and moves the shared one into Den, his own. B still shows the old version from
  Mine, and nothing on the server says it was made two. So B takes the Trip in Den for it: an unsent edit on B goes into that
  one, on his phones only, and a line that only the old version had can stay on B. No words were lost in 16 scripted cases.
  `b0599eb` mixes the two as well, and leaves an extra line on B in 5 of its 16. (Seed 1203864.)
- A phone that deleted an idea doesn't hear that another phone put it in a Space, and the two can show it in different ones.
  Steps: A moves the idea to Mine and puts it in Attic too. B, which hasn't heard, deletes it. Olive moves hers from Yard to
  Club. All sync. On `b0599eb`, A has it in Attic and Mine, and B has nothing. Now A has it in Attic and Club, and B in Club.
- When someone else moves an idea between shared Spaces, a person's own note of having put it in the first stays on the
  server. This version ignores it; older builds can show the idea in both.

### A phone lacks something, or keeps something, until it changes

All the same on `b0599eb`, but where it says otherwise. (In round 3 this said so of O1 as well, a line that never shows on B. That was wrong: `b0599eb` showed it. It's
fixed now.)

- A line written on one phone while another moves the idea can stay only on the phones that heard it first (issue 11). Also a line Olive writes
  while he takes the idea out of Yard and puts it back, if sync was turned off on one of his phones meanwhile: she lacks her own
  line until it changes. In 168 scripted cases it's 36 here and 150 on `b0599eb`, those 36 among them. (Seed 402172.)
- A deleted line can stay on a phone that hadn't heard, if its Space is then deleted (also by Undo of "Made a space", seed
  68079), or it was deleted with sync off, or someone who hadn't heard edits it and the idea is then moved (seed 85573).
- Someone deletes an idea before hearing of a line another phone put in it, and a move on a third phone brings it back. That
  line doesn't show on the phone that deleted it until it changes (seed 91411).
- He deletes an idea on one phone and is removed from its Space before that's sent, and his other phone had moved the idea out.
  It comes back on the first phone once somebody changes it, but without its lines until they change too (seed 85114).
- A time that's made, checked in, and taken away before the phone syncs: the server refuses the check-in, and it stays on that
  phone only. The same if somebody else made the time: Olive gives Trip a time and moves it from Yard to Club, B hears of that, and on B he checks it in, moves it back to Yard and takes the time away, all in one
  sync. (Seed 8503474, which still fails; `p3`.)
- **Hers can lack a line he deleted from his.** 1. Trip is in Yard, on A, B and Olive's. 2. On B he moves it to Attic, and the answer is lost. 3. On B he deletes the line "pack", not sent. 4. Olive, not having heard, adds a line and
  moves hers to Club. 5. A syncs, and makes the two. 6. B syncs. Olive and A show hers with "pack"; B shows hers without it until that line changes. As on `3028631`. On `b0599eb` B doesn't show hers at all, and A's copy lacks both lines.
  (`x5`; seed 8900981, new this round, which still fails.)
- Undo of a deleted line does nothing you can see if the idea has left that phone since. Steps: B deletes a line and syncs.
  Olive takes the idea out of Yard. On B, Undo says "Deleted a line"; the line has no idea to be in, and isn't sent.

### Slower, or cautious

- A row the server always refuses makes every sync of that phone a full read (Finding 9; for the final review). If it's a row
  of an idea that's to become two, stopping sharing, turning sync off and deleting a Space also wait until it's taken; the
  app shows its "offline" message then, which doesn't say why. A move that
  crosses another phone's and keeps failing to send does the same until it's sent.
- On a server without `live_since` this app takes every swap for "not a move": more second ideas, nothing lost. So the server
  goes first. A move so large that it's split over two calls reads the same way.

An AI that only knows the old id (Finding 6) goes to Task 5.
