-- Sharing a Space and reading back its id is one request (insert … returning). Postgres checks the read rule on the
-- new row before add_owner has made the owner a member, so the owner reads their own Space by owner_id too (the same
-- person a membership would let in — owner_id is always the sharer and never changes).
alter policy spaces_read on public.spaces using (owner_id = (select auth.uid()) or public.is_member(id));
