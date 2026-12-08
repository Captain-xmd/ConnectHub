-- Run once in Supabase -> SQL Editor (after schema_v3.sql): profile pictures + 24-hour statuses.
alter table public.profiles add column if not exists avatar_url text
  check (avatar_url is null or avatar_url like '%/storage/v1/object/public/avatars/%');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
 ('avatars','avatars',true, 5242880, array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create policy "upload own avatar" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "read avatars" on storage.objects for select using (bucket_id = 'avatars');
create policy "delete own avatar" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

create table if not exists public.statuses (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text not null default '' check (char_length(content) <= 200),
  media_url text check (media_url is null or media_url like '%/storage/v1/object/public/posts/%'),
  media_type text check (media_type in ('image','video')),
  created_at timestamptz not null default now(),
  check (char_length(content) > 0 or media_url is not null)
);
alter table public.statuses enable row level security;
create policy "read live statuses" on public.statuses for select to authenticated
  using (created_at > now() - interval '24 hours');
create policy "post own status" on public.statuses for insert to authenticated with check (user_id = auth.uid());
create policy "delete own status" on public.statuses for delete to authenticated using (user_id = auth.uid());
