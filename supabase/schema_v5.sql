-- Run once in Supabase -> SQL Editor (after schema_v4.sql).
-- Adds: report + block, unread-message tracking, real trending hashtags.

-- ============ BLOCKS ============
create table if not exists public.blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table public.blocks enable row level security;
-- You can only see and manage your own block list (the blocked person cannot see it).
drop policy if exists "read own blocks" on public.blocks;
drop policy if exists "block as self" on public.blocks;
drop policy if exists "unblock as self" on public.blocks;
create policy "read own blocks" on public.blocks for select to authenticated using (blocker_id = auth.uid());
create policy "block as self" on public.blocks for insert to authenticated with check (blocker_id = auth.uid());
create policy "unblock as self" on public.blocks for delete to authenticated using (blocker_id = auth.uid());

-- True if either person has blocked the other. SECURITY DEFINER so a blocked sender
-- cannot get around the check (they are not allowed to read the blocks table).
create or replace function public.is_blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.blocks
    where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a)
  );
$$;
revoke all on function public.is_blocked_between(uuid, uuid) from public, anon;
grant execute on function public.is_blocked_between(uuid, uuid) to authenticated;

-- ============ REPORTS ============
create table if not exists public.reports (
  id bigint generated always as identity primary key,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reported_user_id uuid not null references public.profiles(id) on delete cascade,
  post_id bigint references public.posts(id) on delete cascade,
  comment_id bigint references public.comments(id) on delete cascade,
  reason text not null check (reason in ('spam','harassment','hate','sexual','violence','scam','other')),
  details text not null default '' check (char_length(details) <= 500),
  status text not null default 'open' check (status in ('open','reviewed','actioned','dismissed')),
  created_at timestamptz not null default now(),
  check (reporter_id <> reported_user_id)
);
create unique index if not exists reports_once_post on public.reports (reporter_id, post_id) where post_id is not null;
create unique index if not exists reports_once_comment on public.reports (reporter_id, comment_id) where comment_id is not null;
alter table public.reports enable row level security;
drop policy if exists "file own report" on public.reports;
drop policy if exists "read own reports" on public.reports;
create policy "file own report" on public.reports for insert to authenticated with check (reporter_id = auth.uid());
create policy "read own reports" on public.reports for select to authenticated using (reporter_id = auth.uid());
-- Moderators review reports in Supabase -> Table Editor -> reports (the dashboard bypasses RLS).

-- ============ DIRECT MESSAGES: read receipts + block enforcement ============
alter table public.messages add column if not exists read_at timestamptz;
-- Existing messages count as already read so nobody opens the app to a giant badge.
update public.messages set read_at = created_at where read_at is null;
create index if not exists messages_unread_idx on public.messages (recipient_id) where read_at is null;

-- Recipients may only change read_at, nothing else.
revoke update on public.messages from authenticated, anon;
grant update (read_at) on public.messages to authenticated;
drop policy if exists "mark own received read" on public.messages;
create policy "mark own received read" on public.messages for update to authenticated
  using (recipient_id = auth.uid()) with check (recipient_id = auth.uid());

-- Nobody can message someone who blocked them (or someone they blocked).
drop policy if exists "send as self" on public.messages;
create policy "send as self" on public.messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and (media_path is null or media_path like auth.uid()::text || '/%')
    and not public.is_blocked_between(sender_id, recipient_id)
  );

-- ============ TRENDING HASHTAGS ============
-- Counts distinct posts per hashtag over the last N days. Code inside ``` fences is ignored
-- so things like "#include" or "#!/bin/bash" never trend.
create or replace function public.trending_hashtags(days int default 7, lim int default 6)
returns table (tag text, uses bigint)
language sql stable security invoker set search_path = public as $$
  select lower(m[2]) as tag, count(distinct p.id) as uses
  from public.posts p,
       lateral regexp_matches(regexp_replace(p.content, '```[\s\S]*?```', ' ', 'g'),
                              '(^|[^A-Za-z0-9_&])#([0-9_]*[A-Za-z][A-Za-z0-9_]{0,29})', 'g') as m
  where p.created_at > now() - make_interval(days => greatest(days, 1))
  group by 1
  order by uses desc, tag asc
  limit least(greatest(lim, 1), 20);
$$;
grant execute on function public.trending_hashtags(int, int) to authenticated;
