-- Family Bookshelf — phase 4: recorded narration.
-- Paste this whole file into the Supabase SQL Editor and click Run. It is safe to run more than once.

-- The uploader may name one other member who is allowed to record the narration for a book.
alter table public.books add column if not exists narrator uuid references public.profiles (id) on delete set null;
grant update (narrator) on public.books to authenticated;

-- One narration per book. "pages" maps a page number (0 = cover) to the name of its sound file.
create table if not exists public.narrations (
  book_id      uuid primary key references public.books (id) on delete cascade,
  recorded_by  uuid not null references public.profiles (id) on delete cascade,
  pages        jsonb not null default '{}'::jsonb,
  updated_at   timestamptz not null default now()
);

create or replace function public.can_narrate(bid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.books b
                 where b.id = bid and (b.owner = (select auth.uid()) or b.narrator = (select auth.uid())));
$$;
revoke execute on function public.can_narrate(uuid) from public, anon;
grant  execute on function public.can_narrate(uuid) to authenticated;

-- The chosen narrator can see the book (and so its pictures), even if it is private.
drop policy if exists books_read on public.books;
create policy books_read on public.books for select to authenticated
  using (public.is_member() and (in_library or owner = (select auth.uid()) or narrator = (select auth.uid())
                                 or public.is_recipient(id)));

-- Only the uploader (or an admin, for books they may edit) chooses the narrator, and it must not be
-- possible for the narrator to rename the book, move it, or hand the job on. The existing books_edit
-- rule already limits changes to the uploader or an admin.

alter table public.narrations enable row level security;
revoke all on public.narrations from anon, authenticated;
grant select, insert, delete on public.narrations to authenticated;
grant update (pages, recorded_by, updated_at) on public.narrations to authenticated;
grant select, insert, update, delete on public.narrations to service_role;

drop policy if exists narrations_read on public.narrations;
create policy narrations_read on public.narrations for select to authenticated
  using (public.is_member() and exists (select 1 from public.books b where b.id = book_id));
drop policy if exists narrations_add on public.narrations;
create policy narrations_add on public.narrations for insert to authenticated
  with check (public.is_member() and public.can_narrate(book_id) and recorded_by = (select auth.uid()));
drop policy if exists narrations_change on public.narrations;
create policy narrations_change on public.narrations for update to authenticated
  using (public.is_member() and public.can_narrate(book_id))
  with check (public.is_member() and public.can_narrate(book_id) and recorded_by = (select auth.uid()));
drop policy if exists narrations_delete on public.narrations;
create policy narrations_delete on public.narrations for delete to authenticated
  using (public.is_member() and public.can_narrate(book_id));

-- When someone is asked to narrate, the book goes on their shelf so they can find it.
create or replace function public.shelve_for_narrator() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.narrator is not null and new.narrator is distinct from old.narrator and new.narrator <> new.owner then
    insert into public.shelf_items (user_id, book_id, position)
    values (new.narrator, new.id,
            coalesce((select min(s.position) from public.shelf_items s where s.user_id = new.narrator), 1) - 1)
    on conflict (user_id, book_id) do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists family_bookshelf_shelve_for_narrator on public.books;
create trigger family_bookshelf_shelve_for_narrator after update of narrator on public.books
  for each row execute function public.shelve_for_narrator();
revoke execute on function public.shelve_for_narrator() from public, anon, authenticated;

-- ───────── Sound files in private storage ─────────
update storage.buckets
set allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png', 'audio/mp4', 'audio/webm']
where id = 'books';

-- Sound files are named like a03-k2j9xq.m4a and live in the book's folder.
-- The uploader can add any of the book's files; the chosen narrator can add sound files only.
drop policy if exists book_files_add on storage.objects;
create policy book_files_add on storage.objects for insert to authenticated
  with check (bucket_id = 'books' and public.is_member()
              and exists (select 1 from public.books b
                          where b.folder = (storage.foldername(name))[1]
                            and (b.owner = (select auth.uid())
                                 or (b.narrator = (select auth.uid())
                                     and storage.filename(name) ~ '^a[0-9]{2}-[a-z0-9]{6}\.(m4a|webm)$'))));
drop policy if exists book_files_delete on storage.objects;
create policy book_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'books' and public.is_member()
         and exists (select 1 from public.books b
                     where b.folder = (storage.foldername(name))[1]
                       and (b.owner = (select auth.uid()) or public.is_admin()
                            or (b.narrator = (select auth.uid())
                                and storage.filename(name) ~ '^a[0-9]{2}-[a-z0-9]{6}\.(m4a|webm)$'))));
