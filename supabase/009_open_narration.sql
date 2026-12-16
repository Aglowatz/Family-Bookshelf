-- Family Bookshelf: "Anyone" may record the narration.
-- Run once in Supabase > SQL Editor (after 008). Safe to run again.
--
-- The uploader can now set "Who may record" to Anyone. Then every member who can already open
-- the book (it is in the shared library, or it was sent to them) may record or redo pages.
-- Deleting the whole narration stays with the uploader and a narrator they chose by name.

alter table public.books add column if not exists narrate_open boolean not null default false;
grant update (narrate_open) on public.books to authenticated;   -- only the uploader or an admin can change a book (books_edit)

-- who recorded each page ({"page number": member id}), so one person's voice can be removed later
alter table public.narrations add column if not exists voices jsonb not null default '{}'::jsonb;
grant update (voices) on public.narrations to authenticated;

create or replace function public.can_narrate(bid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.books b
                 where b.id = bid
                   and (b.owner = (select auth.uid()) or b.narrator = (select auth.uid())
                        or (b.narrate_open and (b.in_library or public.is_recipient(b.id)))));
$$;
revoke execute on function public.can_narrate(uuid) from public, anon;
grant  execute on function public.can_narrate(uuid) to authenticated;

-- the whole narration can be deleted only by the uploader or the narrator chosen by name
drop policy if exists narrations_delete on public.narrations;
create policy narrations_delete on public.narrations for delete to authenticated
  using (public.is_member()
         and exists (select 1 from public.books b
                     where b.id = book_id
                       and (b.owner = (select auth.uid()) or b.narrator = (select auth.uid()))));

-- sound files: anyone who may record may add a clip and remove the clip it replaces; never a picture
drop policy if exists book_files_add on storage.objects;
create policy book_files_add on storage.objects for insert to authenticated
  with check (bucket_id = 'books' and public.is_member()
              and exists (select 1 from public.books b
                          where b.folder = (storage.foldername(name))[1]
                            and (b.owner = (select auth.uid())
                                 or (public.can_narrate(b.id)
                                     and storage.filename(name) ~ '^a[0-9]{2}-[a-z0-9]{6}\.(mp3|m4a|webm)$'))));
drop policy if exists book_files_delete on storage.objects;
create policy book_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'books' and public.is_member()
         and exists (select 1 from public.books b
                     where b.folder = (storage.foldername(name))[1]
                       and (b.owner = (select auth.uid()) or public.is_admin()
                            or (public.can_narrate(b.id)
                                and storage.filename(name) ~ '^a[0-9]{2}-[a-z0-9]{6}\.(mp3|m4a|webm)$'))));
