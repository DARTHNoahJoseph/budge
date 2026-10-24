# Budge 2 — Phase 8 (shared Spaces) phone check

Two iPhones, each with the Budge 2 development build installed (`phase-8`), each signed in with its own Apple ID.
Call them **A** (you) and **B** (the other person). Wi-Fi or mobile data on both, except where a row says otherwise.

| # | Do | Expect |
|---|---|---|
| 1 | A: Spaces → make "Home" → put two folders in it, one with a few lines and a time | As always; nothing asks to sign in |
| 2 | A: Spaces → Home → … → **Share…** | Sign in with Apple, once (Face ID); then the share sheet with an invite message and code. Home now says "Shared — just you so far" |
| 3 | Send the message to B (Messages / AirDrop). B: Spaces → **Join a shared space** → paste the code → Join | B signs in with Apple once; "You're in Home"; Home appears with both folders, their lines and the time. A's Home now says "Shared with 1 other" |
| 4 | B: open a folder, tick a line, add a line, rename the folder | Within a minute (or at once after A reopens Budge), A sees all three |
| 5 | A: delete a line B added | It goes from B's phone too |
| 6 | Both: edit the **same** line at the same time, different words | After both sync, both phones show the same words (whichever reached the server last); nothing else in the folder changes |
| 7 | A: pin one of Home's folders; reorder the Space bar | Nothing changes on B's phone (pins and order are personal) |
| 8 | A: a folder in Home → its time → **For everyone** → pick B | On A's Today the point is gone; on B's Today (after sync) it's there, with its nudge. Back to "everyone": on both again |
| 9 | B: airplane mode on → edit a line and add a folder in Home → airplane mode off | B's changes reach A within a minute; nothing lost |
| 10 | A: tick a line → B types into that line → A taps Undo on the old toast (or shakes) | "Someone else has changed it since — it can't be undone now" if it was A's new line; otherwise A's tick undoes and B's words stay |
| 11 | A: a private Space (not shared) → add folders | Never appears on B's phone |
| 12 | B: Spaces → Home → … → **Leave** | Home goes from B's phone; A keeps everything; A's Home says "Shared — just you so far" |
| 13 | A: invite B again (… → Invite someone…); B joins again | Home comes back on B's phone, with everything in it as it is now |
| 14 | A: Spaces → Home → … → **Stop sharing** | A keeps Home and everything in it (private again); Home goes from B's phone |
| 15 | Settings → Delete everything (on a phone you don't mind wiping) | Everything goes, and shared Spaces don't come back down after (signed out) |

If anything looks wrong, note the row number and what you saw; screenshots help.
