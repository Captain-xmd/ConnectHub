-- Run once in Supabase -> SQL Editor (after schema_v5.sql).
-- Adds: @mention notifications, admin tools (reports review, delete content, ban/unban).

-- ============ @MENTIONS ============
create table if not exists public.mentions (
  id bigint generated always as identity primary key,
  mentioned_id uuid not null references public.profiles(id) on delete cascade,
  by_id uuid not null references public.profiles(id) on delete cascade,
  post_id bigint not null references public.posts(id) on delete cascade,
  comment_id bigint references public.comments(id) on delete cascade,
  created_at timestamptz not null default now()
);
create unique index if not exists mentions_once on public.mentions (mentioned_id, post_id, coalesce(comment_id, 0));
create index if not exists mentions_user_idx on public.mentions (mentioned_id, created_at desc);
alter table public.mentions enable row level security;
drop policy if exists "read own mentions" on public.mentions;
create policy "read own mentions" on public.mentions for select to authenticated using (mentioned_id = auth.uid());
-- No insert policy on purpose: only the trigger below can create mentions, so nobody can fake one.

create or replace function public.notify_mentions() returns trigger
language plpgsql security definer set search_path = public as $$
declare txt text; m text[]; target uuid; pid bigint; cid bigint;
begin
  txt := regexp_replace(new.content, '```[\s\S]*?```', ' ', 'g');   -- ignore code blocks
  if TG_TABLE_NAME = 'posts' then pid := new.id; cid := null; else pid := new.post_id; cid := new.id; end if;
  for m in select regexp_matches(txt, '(^|[^A-Za-z0-9_])@([A-Za-z0-9_]{3,20})', 'g') loop
    select id into target from public.profiles where username = lower(m[2]);
    if target is not null and target <> new.user_id and not public.is_blocked_between(new.user_id, target) then
      insert into public.mentions (mentioned_id, by_id, post_id, comment_id) values (target, new.user_id, pid, cid)
      on conflict do nothing;
    end if;
    target := null;
  end loop;
  return new;
end $$;
drop trigger if exists posts_mentions on public.posts;
create trigger posts_mentions after insert on public.posts for each row execute function public.notify_mentions();
drop trigger if exists comments_mentions on public.comments;
create trigger comments_mentions after insert on public.comments for each row execute function public.notify_mentions();

-- ============ ADMINS & BANS ============
-- Admins live in their own table (NOT a profile column) because users can edit their own profile row.
create table if not exists public.admins (user_id uuid primary key references public.profiles(id) on delete cascade);
alter table public.admins enable row level security;
drop policy if exists "admins see self" on public.admins;
create policy "admins see self" on public.admins for select to authenticated using (user_id = auth.uid());

create table if not exists public.bans (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  reason text not null default '',
  banned_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.bans enable row level security;   -- no policies: only the admin functions below touch it

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;
create or replace function public.is_banned(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bans where user_id = u);
$$;
create or replace function public.am_i_banned() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bans where user_id = auth.uid());
$$;

-- Banned accounts can still read, but cannot post, comment, message or add statuses.
drop policy if exists "banned cannot post" on public.posts;
create policy "banned cannot post" on public.posts as restrictive for insert to authenticated with check (not public.is_banned(auth.uid()));
drop policy if exists "banned cannot comment" on public.comments;
create policy "banned cannot comment" on public.comments as restrictive for insert to authenticated with check (not public.is_banned(auth.uid()));
drop policy if exists "banned cannot message" on public.messages;
create policy "banned cannot message" on public.messages as restrictive for insert to authenticated with check (not public.is_banned(auth.uid()));
drop policy if exists "banned cannot status" on public.statuses;
create policy "banned cannot status" on public.statuses as restrictive for insert to authenticated with check (not public.is_banned(auth.uid()));

-- ============ ADMIN FUNCTIONS (each one re-checks is_admin) ============
create or replace function public.admin_stats() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  return json_build_object(
    'users', (select count(*) from public.profiles),
    'posts', (select count(*) from public.posts),
    'comments', (select count(*) from public.comments),
    'open_reports', (select count(*) from public.reports where status = 'open'),
    'banned', (select count(*) from public.bans));
end $$;

create or replace function public.admin_reports(p_status text default 'open', p_limit int default 100)
returns table (id bigint, created_at timestamptz, reason text, details text, status text, reporter text,
               reported_id uuid, reported text, post_id bigint, post_content text, comment_id bigint,
               comment_content text, reported_banned boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  return query
    select r.id, r.created_at, r.reason, r.details, r.status, rp.username::text,
           r.reported_user_id, ru.username::text, r.post_id, p.content, r.comment_id, c.content,
           exists (select 1 from public.bans b where b.user_id = r.reported_user_id)
    from public.reports r
    join public.profiles rp on rp.id = r.reporter_id
    join public.profiles ru on ru.id = r.reported_user_id
    left join public.posts p on p.id = r.post_id
    left join public.comments c on c.id = r.comment_id
    where p_status = 'all' or r.status = p_status
    order by r.created_at desc
    limit least(greatest(p_limit, 1), 200);
end $$;

create or replace function public.admin_set_report(p_id bigint, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if p_status not in ('open','reviewed','actioned','dismissed') then raise exception 'bad status'; end if;
  update public.reports set status = p_status where id = p_id;
end $$;

-- Marks the matching reports "actioned" first, then removes the content.
create or replace function public.admin_delete_post(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  update public.reports set status = 'actioned' where post_id = p_id;
  delete from public.posts where id = p_id;
end $$;
create or replace function public.admin_delete_comment(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  update public.reports set status = 'actioned' where comment_id = p_id;
  delete from public.comments where id = p_id;
end $$;

create or replace function public.admin_ban(p_user uuid, p_reason text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if exists (select 1 from public.admins where user_id = p_user) then raise exception 'cannot ban an admin'; end if;
  insert into public.bans (user_id, reason, banned_by) values (p_user, left(coalesce(p_reason, ''), 300), auth.uid())
  on conflict (user_id) do update set reason = excluded.reason, banned_by = excluded.banned_by;
  update public.reports set status = 'actioned' where reported_user_id = p_user and status = 'open';
end $$;
create or replace function public.admin_unban(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  delete from public.bans where user_id = p_user;
end $$;

create or replace function public.admin_bans()
returns table (user_id uuid, username text, reason text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  return query
    select b.user_id, p.username::text, b.reason, b.created_at
    from public.bans b join public.profiles p on p.id = b.user_id
    order by b.created_at desc;
end $$;

-- Only signed-in users may call these (the admin ones still refuse non-admins).
revoke all on function public.is_admin(), public.is_banned(uuid), public.am_i_banned(), public.admin_stats(),
  public.admin_reports(text, int), public.admin_set_report(bigint, text), public.admin_delete_post(bigint),
  public.admin_delete_comment(bigint), public.admin_ban(uuid, text), public.admin_unban(uuid), public.admin_bans()
  from public, anon;
grant execute on function public.is_admin(), public.is_banned(uuid), public.am_i_banned(), public.admin_stats(),
  public.admin_reports(text, int), public.admin_set_report(bigint, text), public.admin_delete_post(bigint),
  public.admin_delete_comment(bigint), public.admin_ban(uuid, text), public.admin_unban(uuid), public.admin_bans()
  to authenticated;

-- ============ MAKE YOURSELF AN ADMIN (edit the username, then run this one line) ============
-- insert into public.admins (user_id) select id from public.profiles where username = 'YOUR_USERNAME';
