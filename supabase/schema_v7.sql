-- Run once in Supabase -> SQL Editor (after schema_v6.sql).
-- Adds: edit and delete your own direct messages.

alter table public.messages add column if not exists edited_at timestamptz;

-- Senders may change the text (and edited_at) of their own messages. Recipients keep read_at only.
grant update (content, edited_at) on public.messages to authenticated;
drop policy if exists "edit own sent" on public.messages;
create policy "edit own sent" on public.messages for update to authenticated
  using (sender_id = auth.uid()) with check (sender_id = auth.uid());

-- Senders may delete their own messages (removes it for both people).
drop policy if exists "delete own sent" on public.messages;
create policy "delete own sent" on public.messages for delete to authenticated
  using (sender_id = auth.uid());

-- Guard: both policies above allow row access, so this trigger enforces WHICH columns each person may change.
create or replace function public.guard_message_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;   -- dashboard / service role
  if new.sender_id <> old.sender_id or new.recipient_id <> old.recipient_id or new.created_at <> old.created_at
     or new.media_path is distinct from old.media_path or new.media_type is distinct from old.media_type then
    raise exception 'not allowed';
  end if;
  if auth.uid() = old.sender_id then
    if new.read_at is distinct from old.read_at then raise exception 'not allowed'; end if;
    if new.content is distinct from old.content and old.media_path is not null then raise exception 'media messages cannot be edited'; end if;
  else
    if new.content is distinct from old.content or new.edited_at is distinct from old.edited_at then raise exception 'not allowed'; end if;
  end if;
  return new;
end $$;
drop trigger if exists messages_guard on public.messages;
create trigger messages_guard before update on public.messages for each row execute function public.guard_message_update();
