# Whole-Budge follow-ups — decisions made during the build

Plan: `docs/superpowers/plans/2026-12-21-whole-budge-followups.md`. Spec: `docs/superpowers/specs/2026-12-19-budge-ai-station-design.md`.
Copied word for word from the build's working ledger (deleted once this file was written, 2026-12-21). Each line is a call
Claude made without asking, with what it costs if it was wrong. R-numbers are this plan's own (part 1's R1–R22 are in
`2026-12-19-whole-budge-sync-rulings.md`). Say which to undo.

## Rulings

- Ruling P1: apply + merge + publish of this plan wait until part 2's plan is built, so the founder approves both migrations in one sitting at the Mac — the app needs push_batch on the server before the update ships — cost if wrong: follow-ups reach the phone later.
- Ruling R1: no import cycle — new src/sync/state.ts holds the sync kv keys, their readers and the shared helpers (SYNC_KEY, readHomes, homesKv, isPermanent, sharedMap, personalOf, fitName, …); engine.ts re-exports them so no importer changes — a cycle would print Metro "Require cycle" warnings every launch — cost if wrong: one more small file.
- Ruling R2: deleteEverything/replaceEverything move to whole.ts (re-exported from engine.ts); engine.ts ≈540 lines accepted — the plan's "about 500" was a target, and reaching it would mean moving shared-Space code, which the plan doesn't ask — cost if wrong: engine.ts a little longer than planned.
- Ruling R3: WholeContext carries only what the moved code reads (drop synced/leaving if unused) — the brief's list was a guess — cost if wrong: none.
- Ruling R4 (plan conflict, plan vs part-1 stamp rule): option B — a Space made fresh by shared_txid sends only its LIVE rows (folders/blocks/schedules/occurrences/placements with deleted_at null); tombstones still go only by their own txid. Old check reworded to "gets no tombstone again" (the live idea is re-sent). Phones that skipped the Space (older build, switch off) never had its ideas, so live rows are all they need; up-to-date phones never see a stale tombstone they could take for a delete — cost if wrong: a switch-off phone that shares Space ids with the owner's (export/import between them) keeps local copies of ideas deleted on another phone.
- Ruling R5 (implementer OOS finding, part-1 bug, load-bearing): with whole on, an idea moved from the person's personal Space into a shared Space disappears from that personal Space on their other phones (B applies the home-row tombstone in Work as the idea leaving Work; the person's placement there is still live) — added as Task 2b (incoming fix, own review) after Task 2 — cost if wrong: a task's worth of rework.
- Ruling R6: fix round 1 adds the reviewer's guard (pull() drops rehome's whole placement pushes for links r.changes sets to null) + the repro as a test; the second window (A pulled before B's sharePersonal, pushes after B's unplace) needs a re-stamp that never revives → carried into Task 3: push_batch gets a `restamp` op (re-stamps a placement only while it's live, never revives) and the re-sent placements use it — cost if wrong: a removed link comes back on all phones in a rare two-phone race.
- Ruling R7 (reviewer OOS, pre-existing, non-healing): B pulling between A's upsert of X in S and A's tombstone of X in Work ends with X only in S, a dead Work placement and two live rows (S + unsorted) — carried into Task 3: one batch per push makes these one transaction; Task 3 adds the reviewer's "REVIEW split" scenario as a test — cost if wrong: duplicate live rows in a rare race.
- Ruling R8: accept that a re-stamp never recreates a missing placement (as R6 ruled) — in the rare edge where your own placement for a link is missing, the idea leaves that Space on your other phones, as before Task 2b and as other members see it — cost if wrong: one idea drops out of one Space on your other phones in a rare edge, recoverable by adding it back.
- Ruling R9: push_batch holds instead of drops for anything a newer phone build might send ahead of the server — an unknown column, an unknown op kind, a table not on its list — by failing the whole call with a code outside 23/22/42 (the phone keeps the whole batch queued, as REST's PGRST204 did); row-level-security refusals (42501 from policies/grants) stay permanent — accuracy over speed; old REST behaviour held these — cost if wrong: one phone's sync stalls until the server is migrated (nothing lost) where it could have sent its other writes.
- Ruling R10: fix final-review Minor 2 now — each action's pushes are stable-sorted by ORDER rank when queued, so a 200-write boundary can't separate an idea's folder tombstone from its placement tombstones in the wrong order; plus a test with the boundary between them — the comment's promise is real, small cost — cost if wrong: a deleted idea comes back on another phone in a rare race.
- Ruling R11: fix Minors 3 and 4 (whole.ts header comment; homes.test skipped-tombstone input); drop T1 leaveOut shadowing, T2 test 165-166, T2 schedules/occurrences live-only test (verified by reading), T3 FakeServer 42501-vs-0-rows — per final reviewer's triage — cost if wrong: none beyond polish.
- Ruling R12: document as known issues in HANDOFF: leave()'s 23505 with a personal twin (Stop sharing keeps failing, nothing lost); makePersonal unresolvable 23505 (full pull each sync); >64 savepoints and 40P01 between two phones; older REST builds keep the split-pull race and the 2b bug for their own writes until updated; nextHomes takes a pulled home even with writes queued (pre-existing race, shared_txid adds a source); an OTA rollback to the part-1 bundle with restamps queued could send a restamp as place — cost if wrong: these stay unfixed until someone hits one.
- Ruling R13: the apply note's duplicate check is widened to every Space with a client_ref (no personal filter): `select owner_id, client_ref, count(*) from public.spaces where client_ref is not null group by 1,2 having count(*) > 1` — a shared/personal twin pair passes the narrow query but breaks Stop sharing — cost if wrong: the founder sees a false alarm on two shared Spaces that share a random ref (effectively impossible).
- Ruling R14: declined-to-judge items accepted as outside this plan (deleted ideas' own rows to later joiners — pre-existing; joiner as updated_by — cosmetic; lock-table use — negligible; FakeServer re-send scope — test choice; 200-row request size — unchanged) — cost if wrong: none now.

## Parked at the end (carried into part 2's Task 6 docs)

- Task 4: parked — split pulls are narrowed, not gone: a change straddling a 200-write boundary can show half of itself on another phone for one pull (heals on the next) — Ruling: carried into part 2's Task 6 docs as a one-line HANDOFF known issue (HANDOFF currently strikes "Split pulls" outright) — cost if wrong: the handoff overstates the fix until part 2 lands.
- Task 4: parked — unknown top-level op fields are ignored, not held — Ruling: known issue, carried into part 2's Task 6 docs with the rule "a new op field that carries meaning ships as a new op kind (which an older server holds)" — cost if wrong: a future build's new field is silently ignored by an older server.

## Smaller review notes, and what became of each

- Task 1: minor (deferred): whole.ts header says "With it off, nothing here runs" — sweep and turnOn run while off.
- Task 1: minor (deferred): homes.test "a tombstone incoming skipped keeps the home" passes for any copy — feed a pulled tombstone row with no change.
- Task 1: minor (deferred): leaveOut(pulled, going) parameter shadows the sibling going().
- Task 2: minor (deferred, final review to triage): stopping sharing a Space whose personal twin exists (pre-fix duplicate, or a narrow race after share-in-place frees the tag) → leave()'s updateSpace({personal:true}) raises 23505 forever; handle or list as known issue.
- Task 2: minor (deferred): makePersonal 23505 the pull can't resolve (twin already linked under another phone id) → full pull every sync; back off or log.
- Task 2: minor (deferred): migration aborts on live duplicates — a guarded pre-check raising a plain message would explain itself (HANDOFF note planned).
- Task 2: minor (deferred): whole_followups.test.sql:165-166 "the Space shared since the cursor is listed" can't fail.
- Task 2: minor (deferred): live-only shared_txid rule untested for schedules/occurrences.
- Task 3: minor (deferred → Task 4 docs): this build needs push_batch on the server; until applied every push stalls (nothing lost) — UPDATES "Waiting on you" + HANDOFF must say apply 20261221000001 before shipping.
- Task 3: minor (deferred → Task 4 docs): unknown columns now refused permanently (42703) instead of held (PGRST204) — HANDOFF rule: migrate a new server column before a phone build sends it.
- Task 3: minor (deferred → Task 4 docs): >64 savepoints per batch slows other sessions briefly; two phones can deadlock (40P01, non-permanent, heals) — note in HANDOFF.
- Task 3: minor (deferred): FakeServer refuses a non-member `space` op with 42501 where the real server updates 0 rows; no test depends on it.

Triage (final review, ruled in R10–R12): fixed — the whole.ts header, the homes test, the batch-boundary order, the
42703 hold, the deploy-order docs; documented in HANDOFF — the leave() 23505, the full-pull-each-sync 23505, the
apply-time duplicate check, savepoints/deadlocks; dropped — the leaveOut name, two tests that could not fail or were
checked by reading, the FakeServer 42501-vs-0-rows difference.
