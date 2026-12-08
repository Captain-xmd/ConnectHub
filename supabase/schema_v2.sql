-- Run once in Supabase -> SQL Editor (after schema.sql): bio, private messages, welcome post.
alter table public.profiles add column if not exists bio text not null default '' check (char_length(bio) <= 160);

create table if not exists public.messages (
  id bigint generated always as identity primary key,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 1000),
  created_at timestamptz not null default now(),
  check (sender_id <> recipient_id)
);
create index if not exists messages_pair_idx on public.messages (sender_id, recipient_id, created_at);
alter table public.messages enable row level security;
create policy "read own messages" on public.messages for select to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid());
create policy "send as self" on public.messages for insert to authenticated
  with check (sender_id = auth.uid());
alter publication supabase_realtime add table public.messages;

-- Welcome post for every new member (replaces the earlier trigger function).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare u text := lower(coalesce(nullif(new.raw_user_meta_data->>'username',''), split_part(new.email,'@',1)));
begin
  u := regexp_replace(u, '[^a-z0-9_]', '', 'g');
  if char_length(u) < 3 or exists (select 1 from profiles where username = u) then
    u := left(u || 'user', 14) || substr(new.id::text, 1, 5);
  end if;
  insert into profiles (id, username, full_name)
  values (new.id, u, coalesce(new.raw_user_meta_data->>'full_name',''));
  insert into posts (user_id, content)
  values (new.id, '🟢 @' || u || ' just joined the network. Welcome to the dark web 😈 (just kidding, it''s a friendly dev hub). Say hi!');
  return new;
end $$;
