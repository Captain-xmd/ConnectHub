-- Run once in Supabase -> SQL Editor (after schema.sql and schema_v2.sql).
-- Adds: photo/video posts, private DM media + voice notes, timestamps for notifications.
alter table public.likes   add column if not exists created_at timestamptz not null default now();
alter table public.follows add column if not exists created_at timestamptz not null default now();
alter table public.posts add column if not exists media_url text
  check (media_url is null or media_url like '%/storage/v1/object/public/posts/%');
alter table public.posts add column if not exists media_type text check (media_type in ('image','video'));
alter table public.messages add column if not exists media_path text;
alter table public.messages add column if not exists media_type text check (media_type in ('image','video','audio'));

-- DM media may only point at the sender's own folder.
drop policy if exists "send as self" on public.messages;
create policy "send as self" on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and (media_path is null or media_path like auth.uid()::text || '/%'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
 ('posts','posts',true, 52428800, array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime']),
 ('dm','dm',false, 52428800, array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime','audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/wav'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "upload to own folder" on storage.objects for insert to authenticated
  with check (bucket_id in ('posts','dm') and (storage.foldername(name))[1] = auth.uid()::text);
create policy "read post media" on storage.objects for select using (bucket_id = 'posts');
create policy "read dm media" on storage.objects for select to authenticated
  using (bucket_id = 'dm' and ((storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from public.messages m where m.media_path = storage.objects.name and m.recipient_id = auth.uid())));
create policy "delete own media" on storage.objects for delete to authenticated
  using (bucket_id in ('posts','dm') and (storage.foldername(name))[1] = auth.uid()::text);
