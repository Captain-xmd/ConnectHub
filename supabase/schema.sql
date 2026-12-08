-- Run once in Supabase -> SQL Editor.
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null check (username ~ '^[a-z0-9_]{3,20}$'),
  full_name text not null default '',
  created_at timestamptz not null default now()
);
create table public.posts (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 2000),
  created_at timestamptz not null default now()
);
create table public.likes (
  post_id bigint references public.posts(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  primary key (post_id, user_id)
);
create table public.comments (
  id bigint generated always as identity primary key,
  post_id bigint not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 500),
  created_at timestamptz not null default now()
);
create table public.follows (
  follower_id uuid references public.profiles(id) on delete cascade,
  following_id uuid references public.profiles(id) on delete cascade,
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare u text := lower(coalesce(nullif(new.raw_user_meta_data->>'username',''), split_part(new.email,'@',1)));
begin
  u := regexp_replace(u, '[^a-z0-9_]', '', 'g');
  if char_length(u) < 3 or exists (select 1 from profiles where username = u) then
    u := left(u || 'user', 14) || substr(new.id::text, 1, 5);
  end if;
  insert into profiles (id, username, full_name)
  values (new.id, u, coalesce(new.raw_user_meta_data->>'full_name',''));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

alter table profiles enable row level security;
alter table posts enable row level security;
alter table likes enable row level security;
alter table comments enable row level security;
alter table follows enable row level security;

create policy "read profiles" on profiles for select to authenticated using (true);
create policy "edit own profile" on profiles for update to authenticated using (id = auth.uid());
create policy "read posts" on posts for select to authenticated using (true);
create policy "write own posts" on posts for insert to authenticated with check (user_id = auth.uid());
create policy "delete own posts" on posts for delete to authenticated using (user_id = auth.uid());
create policy "read likes" on likes for select to authenticated using (true);
create policy "add own like" on likes for insert to authenticated with check (user_id = auth.uid());
create policy "remove own like" on likes for delete to authenticated using (user_id = auth.uid());
create policy "read comments" on comments for select to authenticated using (true);
create policy "write own comments" on comments for insert to authenticated with check (user_id = auth.uid());
create policy "delete own comments" on comments for delete to authenticated using (user_id = auth.uid());
create policy "read follows" on follows for select to authenticated using (true);
create policy "follow as self" on follows for insert to authenticated with check (follower_id = auth.uid());
create policy "unfollow as self" on follows for delete to authenticated using (follower_id = auth.uid());
