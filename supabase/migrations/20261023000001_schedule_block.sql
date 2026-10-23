-- A subtask's time: a one-time schedule of its folder that points at the subtask (Storage 8 on the phone). pull()
-- sends to_jsonb(r), so it needs no change. A row from an older phone without it applies with null (the folder's own).
alter table public.schedules add column block_id text;
