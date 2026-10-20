-- A phone tags the Space it shares with a random reference of its own. If the answer to "share this" is lost, the
-- phone finds that exact Space on its next pull (never another Space the same person shared from another device).
alter table public.spaces add column client_ref text check (length(client_ref) <= 64);
grant insert (client_ref) on public.spaces to authenticated;
