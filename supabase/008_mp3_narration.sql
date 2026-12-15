-- Narration is now saved as MP3, the one sound format every device can play.
-- Paste into the Supabase SQL Editor and click Run. Safe to run more than once.
update storage.buckets
set allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png', 'audio/mpeg', 'audio/mp4', 'audio/webm']
where id = 'books';

drop policy if exists book_files_add on storage.objects;
create policy book_files_add on storage.objects for insert to authenticated
  with check (bucket_id = 'books' and public.is_member()
              and exists (select 1 from public.books b
                          where b.folder = (storage.foldername(name))[1]
                            and (b.owner = (select auth.uid())
                                 or (b.narrator = (select auth.uid())
                                     and storage.filename(name) ~ '^a[0-9]{2}-[a-z0-9]{6}\.(mp3|m4a|webm)$'))));
drop policy if exists book_files_delete on storage.objects;
create policy book_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'books' and public.is_member()
         and exists (select 1 from public.books b
                     where b.folder = (storage.foldername(name))[1]
                       and (b.owner = (select auth.uid()) or public.is_admin()
                            or (b.narrator = (select auth.uid())
                                and storage.filename(name) ~ '^a[0-9]{2}-[a-z0-9]{6}\.(mp3|m4a|webm)$'))));
