-- Run once in Supabase -> SQL Editor (after schema_v7.sql).
-- Adds: edit your own posts/comments, and push notifications (messages, mentions, new followers).

-- ============ EDIT POSTS & COMMENTS ============
alter table public.posts    add column if not exists edited_at timestamptz;
alter table public.comments add column if not exists edited_at timestamptz;

grant update (content, edited_at) on public.posts to authenticated;
grant update (content, edited_at) on public.comments to authenticated;

drop policy if exists "edit own posts" on public.posts;
create policy "edit own posts" on public.posts for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "edit own comments" on public.comments;
create policy "edit own comments" on public.comments for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Banned accounts cannot edit either.
drop policy if exists "banned cannot edit post" on public.posts;
create policy "banned cannot edit post" on public.posts as restrictive for update to authenticated
  using (not public.is_banned(auth.uid()));
drop policy if exists "banned cannot edit comment" on public.comments;
create policy "banned cannot edit comment" on public.comments as restrictive for update to authenticated
  using (not public.is_banned(auth.uid()));

-- Guard: only content and edited_at may ever change (media, author, dates, post link are locked).
create or replace function public.guard_content_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;   -- dashboard / service role
  if (to_jsonb(new) - 'content' - 'edited_at') is distinct from (to_jsonb(old) - 'content' - 'edited_at') then
    raise exception 'only the text can be edited';
  end if;
  return new;
end $$;
drop trigger if exists posts_guard on public.posts;
create trigger posts_guard before update on public.posts for each row execute function public.guard_content_update();
drop trigger if exists comments_guard on public.comments;
create trigger comments_guard before update on public.comments for each row execute function public.guard_content_update();

-- ============ PUSH NOTIFICATIONS ============
create extension if not exists pg_net;

create table if not exists public.push_subscriptions (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;   -- no policies: browsers never read this table directly

-- Private settings used by the sender (URL of /api/push and the shared secret). No policies = unreadable from the app.
create table if not exists public.push_config (key text primary key, value text not null);
alter table public.push_config enable row level security;

create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 or length(p_p256dh) > 200 or length(p_auth) > 100 then raise exception 'bad subscription'; end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth;
end $$;
create or replace function public.remove_push_subscription(p_endpoint text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
end $$;
revoke all on function public.save_push_subscription(text, text, text), public.remove_push_subscription(text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text), public.remove_push_subscription(text) to authenticated;

-- Internal sender. NOT callable from the app (otherwise anyone could push fake alerts to anyone).
create or replace function public.send_push(p_user uuid, p_title text, p_body text, p_url text, p_tag text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare u text; s text;
begin
  if not exists (select 1 from public.push_subscriptions where user_id = p_user) then return; end if;
  select value into u from public.push_config where key = 'url';
  select value into s from public.push_config where key = 'secret';
  if u is null or s is null then return; end if;
  perform net.http_post(
    url := u,
    body := jsonb_build_object('user_id', p_user, 'title', left(p_title, 80), 'body', left(coalesce(p_body, ''), 120), 'url', p_url, 'tag', p_tag),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', s));
exception when others then
  null;   -- a push problem must never block a message, mention or follow
end $$;
revoke all on function public.send_push(uuid, text, text, text, text) from public, anon, authenticated;

create or replace function public.push_on_message() returns trigger
language plpgsql security definer set search_path = public as $$
declare un text;
begin
  select username into un from public.profiles where id = new.sender_id;
  perform public.send_push(new.recipient_id, '@' || coalesce(un, 'someone'),
    case when new.media_path is not null then '📎 Sent an attachment' else new.content end,
    'index.html#messages', 'msg-' || new.sender_id);
  return new;
end $$;
drop trigger if exists messages_push on public.messages;
create trigger messages_push after insert on public.messages for each row execute function public.push_on_message();

create or replace function public.push_on_mention() returns trigger
language plpgsql security definer set search_path = public as $$
declare un text; txt text;
begin
  select username into un from public.profiles where id = new.by_id;
  select content into txt from public.posts where id = new.post_id;
  perform public.send_push(new.mentioned_id, '@' || coalesce(un, 'someone') || ' mentioned you', txt,
    'index.html#notifications', 'mention-' || new.id);
  return new;
end $$;
drop trigger if exists mentions_push on public.mentions;
create trigger mentions_push after insert on public.mentions for each row execute function public.push_on_mention();

create or replace function public.push_on_follow() returns trigger
language plpgsql security definer set search_path = public as $$
declare un text;
begin
  select username into un from public.profiles where id = new.follower_id;
  perform public.send_push(new.following_id, '@' || coalesce(un, 'someone') || ' started following you', null,
    'index.html#@' || coalesce(un, ''), 'follow-' || new.follower_id);
  return new;
end $$;
drop trigger if exists follows_push on public.follows;
create trigger follows_push after insert on public.follows for each row execute function public.push_on_follow();

-- ============ LAST STEP (edit the secret, then run): tell the database where to send pushes ============
-- The secret must equal the PUSH_SECRET environment variable you set on Vercel.
-- insert into public.push_config (key, value) values
--   ('url',    'https://connecthub-ruddy.vercel.app/api/push'),
--   ('secret', 'PASTE-A-LONG-RANDOM-STRING-HERE')
-- on conflict (key) do update set value = excluded.value;
