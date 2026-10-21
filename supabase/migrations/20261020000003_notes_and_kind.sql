-- Notes and folder kind sync like the other columns. pull() sends to_jsonb(r), so it needs no change.
-- A row from an older phone without them still applies (defaults).
alter table public.blocks
  add column created_at bigint,
  add column edited_at bigint,
  add column pinned integer not null default 0 check (pinned in (0,1));
alter table public.folders
  add column kind text check (kind in ('habit','task')),
  add column notes_custom integer not null default 0 check (notes_custom in (0,1));
