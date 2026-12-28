# Budge 2 — whole-Budge sync (Keep a copy on Budge's server) phone check

Two devices signed in with the **same** Apple ID: your iPhone (**A**) and a second one (**B**) — the iOS Simulator on the
Mac mini, or another iPhone. Both on a build with this update (Settings → What's new says 0.14.0). Update **both before
turning anything on**: a device on an older build may not show your copy, but never loses anything.

The server tables must be on `budge-2` first (see "Waiting on you" in `docs/UPDATES.md`).

| # | Do | Expect |
|---|---|---|
| 1 | A: Settings → Your data → **Keep a copy on Budge's server** | Sign in with Apple first (once), then a sheet that says what's kept and that Pins and drafts stay on the phone → **Keep a copy**. The row says On |
| 2 | B (fresh: nothing on it yet): sign in with the same Apple ID → turn the same switch on | Every Space, idea, line, time and note from A arrives. Ideas in no Space show in no Space (no "Unsorted" Space ever appears) |
| 3 | A: add an idea in a Space, add lines, give it a time; edit another idea's title; delete a third | Within a minute (or when B reopens Budge), B shows all three changes |
| 4 | B: move an idea from one Space to another; add an idea in no Space | A shows the same |
| 5 | A: an idea in a shared Space with a time assigned to someone → move it to one of your own Spaces | The time and its check-ins stay on A and B (assigned to everyone now, since that person isn't in the new Space) |
| 6 | A: airplane mode on → add and edit a few ideas → airplane mode off | Everything reaches B; nothing lost or doubled |
| 7 | A: turn the switch **off** → **Delete the copy** | A keeps everything. B, at its next sync, says the copy is off and keeps everything too |
| 8 | A: turn it on again; then B: turn it on again | No Space appears twice on A, B or a third sign-in |
| 9 | A: a Space of yours → Share… → invite someone; they join | They see that Space's ideas, and nothing you deleted from it before |
| 10 | A: Settings → Your data → **Restore from before the copy on Budge's server** | Asks first; restores the board as it was just before step 1 |
| 11 | On a device you don't mind wiping, with the switch on: Settings → **Delete everything** | Everything goes on that device, the copy on the server goes too, and nothing comes back down |
| 12 | B: airplane mode on → add a line to an idea in one of your own Spaces. A: move that idea into a shared Space. B: airplane mode off | The shared idea doesn't have B's line. You have a private idea of your own with it, on A and B |

If anything looks wrong, note the row number and what you saw; screenshots help.
