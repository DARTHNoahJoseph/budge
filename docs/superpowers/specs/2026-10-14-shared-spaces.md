# Shared Spaces — spec (founder's idea, 2026-10-14)

**The idea.** A Space (Work, Home, "The Smiths", "Trip to Rome") can be shared with other people who have Budge 2.
Everyone in it sees the same folders, lines, checklists and times, and can add, edit, tick and check in — the whole
nine. Your own Spaces stay yours; only a Space you choose to share is shared.

**Where it comes from (the catalogue):** Things 3 Groups, Spotify collaborative playlists, Notion sharing and
comments, Facebook groups — all "Later · backend (shared Spaces)". It answers Q9 (personal *and* together) and must
keep every other quality: Q1 (still instant — your phone answers first, the server catches up), Q4 (never lose
anything — undo and offline still work), Q8 (calm — no pings for every change).

## What it feels like

- **Share.** Spaces → a Space → Share → a link or a code (Messages, AirDrop). Whoever opens it signs in (Sign in with
  Apple, one tap) and the Space appears in their bar, marked with a small people symbol.
- **Inside.** Everything works as it does now. Each folder shows who added it (a small initial), and Updates say
  "Sam added Groceries" — gathered, never one ping per edit.
- **Today.** Shared points show on Today for everyone in the Space, unless a point is assigned to someone
  ("Sam — pick up the kids"); then it shows only on theirs.
- **Check-ins.** A shared point's "Done" is shared (anyone can tick the groceries). Budge never compares people —
  no "who did more" (nothing scores the user).
- **Leave / remove.** Leave a Space any time (your copy goes). The owner can remove people or stop sharing; nothing is
  deleted from the owner's phone.
- **Offline.** You can work with no signal; it syncs when it can. If two people changed the same line, the latest
  edit wins and the other is kept in the line's history (Undo still works on your own changes).

## How it's built (Phase 8, after the development build)

- **Backend:** Budge 2's **own** Supabase project (never Budge's — CLAUDE.md). Postgres with row-level security:
  a person can only read and write Spaces they're a member of. Tables mirror the phone's: spaces, members (role:
  owner / editor), folders, blocks, schedules, occurrences, plus `updated_at`/`updated_by` for sync.
- **Accounts:** Sign in with Apple (the catalogue's choice; private relay email). No account is needed for anything
  that isn't shared — Budge 2 keeps working with no account at all (Q7 value before asking).
- **Sync:** the phone stays the source of truth for the screen (SQLite, instant). Changes in a shared Space are queued
  and sent; the server's changes arrive by Supabase Realtime and are merged into the store (last-write-wins per field,
  with history). Only shared Spaces sync; private ones never leave the phone.
- **Invites:** a link `budge2://join/<code>` (and a universal link once there's a website), single-use or expiring.
- **Security review** (CLAUDE.md: backend and security get a full independent review): RLS policies, invite codes,
  what leaves the phone, deleting an account deletes its data.

## Decisions for the founder — answered 2026-10-19

1. **Supabase cost:** yes, Budge 2's own project on the free tier. (Blocked: the founder's account already has 2
   active free projects — Budge's `budge-prod`/`budge-dev` — the free limit. See HANDOFF.)
2. **Roles:** owner + editors only (everyone can edit). No view-only members for now.
3. **Assigning points to a person:** **in the first version.** A point may carry `assigned_to` (a member); assigned
   points show on Today only for that person, unassigned on everyone's.
4. **Size:** small groups, **up to 10 members** per Space (enforced on the server).

## Order of work

Phase 7 (development build, needs the Apple Developer account) → Phase 8: accounts + Budge 2's Supabase project →
sync for shared Spaces → sharing UI → security review → phone check with two phones.
