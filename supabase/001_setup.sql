-- Family Bookshelf — phase 2 database setup.
-- Paste this whole file into the Supabase SQL Editor and click Run. It is safe to run more than once.
--
-- What it creates
--   allowed_emails  the invite list (only an admin can see or change it)
--   profiles        one row per signed-in member (display name only is visible to other members)
--   books           every book: who uploaded it, and whether it is in the shared library
--   shelf_items     each member's own shelf: which books, in what order, shown or hidden
--   storage bucket  "books": private; pictures are only served to members who may see the book

-- ───────── Tables ─────────
create table if not exists public.allowed_emails (
  email     text primary key check (email = lower(email)),
  is_admin  boolean not null default false,
  note      text,
  added_at  timestamptz not null default now()
);

create table if not exists public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  email         text not null,
  display_name  text not null check (char_length(display_name) between 1 and 60),
  is_admin      boolean not null default false,
  created_at    timestamptz not null default now()
);

create table if not exists public.books (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null references public.profiles (id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 200),
  folder      text not null unique check (folder ~ '^[a-z0-9-]{1,80}$'),
  page_count  int  not null check (page_count between 1 and 200),
  ratio       numeric not null default 0.75 check (ratio > 0.2 and ratio < 5),
  in_library  boolean not null default false,
  created_at  timestamptz not null default now()
);

create table if not exists public.shelf_items (
  user_id   uuid not null references public.profiles (id) on delete cascade,
  book_id   uuid not null references public.books (id) on delete cascade,
  position  int  not null default 0,
  hidden    boolean not null default false,
  added_at  timestamptz not null default now(),
  primary key (user_id, book_id)
);

-- ───────── Helper functions ─────────
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()));
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_admin);
$$;

-- ───────── Invite-only sign-up ─────────
-- Runs before a new account is created: anyone not on the invite list is refused.
create or replace function public.check_invited() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email is null or not exists
     (select 1 from public.allowed_emails a where a.email = lower(new.email)) then
    raise exception 'This email address has not been invited to Family Bookshelf.';
  end if;
  return new;
end;
$$;

-- Runs after a new account is created: makes the profile and fills the new shelf
-- with everything currently in the shared library.
create or replace function public.handle_new_member() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  nm text;
begin
  nm := coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
                 nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
                 split_part(new.email, '@', 1));
  insert into public.profiles (id, email, display_name, is_admin)
  select new.id, lower(new.email), left(nm, 60), a.is_admin
  from public.allowed_emails a where a.email = lower(new.email);

  insert into public.shelf_items (user_id, book_id, position)
  select new.id, b.id, (row_number() over (order by b.created_at))::int
  from public.books b where b.in_library;
  return new;
end;
$$;

drop trigger if exists family_bookshelf_check_invited on auth.users;
create trigger family_bookshelf_check_invited
  before insert on auth.users for each row execute function public.check_invited();

drop trigger if exists family_bookshelf_new_member on auth.users;
create trigger family_bookshelf_new_member
  after insert on auth.users for each row execute function public.handle_new_member();

revoke execute on function public.check_invited() from public, anon, authenticated;
revoke execute on function public.handle_new_member() from public, anon, authenticated;

-- ───────── Who may do what ─────────
alter table public.allowed_emails enable row level security;
alter table public.profiles       enable row level security;
alter table public.books          enable row level security;
alter table public.shelf_items    enable row level security;

-- People who are not signed in get nothing at all.
revoke all on public.allowed_emails, public.profiles, public.books, public.shelf_items from anon;
revoke all on public.allowed_emails, public.profiles, public.books, public.shelf_items from authenticated;

grant select, insert, update, delete on public.allowed_emails to authenticated;
grant select (id, display_name, created_at) on public.profiles to authenticated;   -- never the email column
grant update (display_name) on public.profiles to authenticated;                   -- never is_admin
grant select, insert, delete on public.books to authenticated;
grant update (title, in_library) on public.books to authenticated;
grant select, insert, delete on public.shelf_items to authenticated;
grant update (position, hidden) on public.shelf_items to authenticated;

-- invite list: admin only
drop policy if exists invites_admin on public.allowed_emails;
create policy invites_admin on public.allowed_emails for all to authenticated
  using (public.is_admin()) with check (public.is_admin() and email = lower(email));

-- profiles: members can see each other's display names; you can rename only yourself
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
  using (public.is_member());
drop policy if exists profiles_rename_self on public.profiles;
create policy profiles_rename_self on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- books: a member sees library books and their own; only the uploader or an admin can change or delete
drop policy if exists books_read on public.books;
create policy books_read on public.books for select to authenticated
  using (public.is_member() and (in_library or owner = (select auth.uid())));
drop policy if exists books_add on public.books;
create policy books_add on public.books for insert to authenticated
  with check (public.is_member() and owner = (select auth.uid()));
drop policy if exists books_edit on public.books;
create policy books_edit on public.books for update to authenticated
  using (public.is_member() and (owner = (select auth.uid()) or public.is_admin()))
  with check (public.is_member() and (owner = (select auth.uid()) or public.is_admin()));
drop policy if exists books_delete on public.books;
create policy books_delete on public.books for delete to authenticated
  using (public.is_member() and (owner = (select auth.uid()) or public.is_admin()));

-- shelves: strictly your own, and only books you are allowed to see
drop policy if exists shelf_read on public.shelf_items;
create policy shelf_read on public.shelf_items for select to authenticated
  using (public.is_member() and user_id = (select auth.uid()));
drop policy if exists shelf_add on public.shelf_items;
create policy shelf_add on public.shelf_items for insert to authenticated
  with check (public.is_member() and user_id = (select auth.uid())
              and exists (select 1 from public.books b where b.id = book_id));
drop policy if exists shelf_edit on public.shelf_items;
create policy shelf_edit on public.shelf_items for update to authenticated
  using (public.is_member() and user_id = (select auth.uid()))
  with check (public.is_member() and user_id = (select auth.uid()));
drop policy if exists shelf_remove on public.shelf_items;
create policy shelf_remove on public.shelf_items for delete to authenticated
  using (public.is_member() and user_id = (select auth.uid()));

grant execute on function public.is_member() to authenticated;
grant execute on function public.is_admin()  to authenticated;
revoke execute on function public.is_member() from anon, public;
revoke execute on function public.is_admin()  from anon, public;

-- ───────── Private storage for the book pictures ─────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('books', 'books', false, 3145728, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = false;

-- A picture lives at  books/<book folder>/<file>.  You can read it only if you can see that book.
drop policy if exists book_files_read on storage.objects;
create policy book_files_read on storage.objects for select to authenticated
  using (bucket_id = 'books' and public.is_member()
         and exists (select 1 from public.books b where b.folder = (storage.foldername(name))[1]));
drop policy if exists book_files_add on storage.objects;
create policy book_files_add on storage.objects for insert to authenticated
  with check (bucket_id = 'books' and public.is_member()
              and exists (select 1 from public.books b
                          where b.folder = (storage.foldername(name))[1] and b.owner = (select auth.uid())));
drop policy if exists book_files_delete on storage.objects;
create policy book_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'books' and public.is_member()
         and exists (select 1 from public.books b
                     where b.folder = (storage.foldername(name))[1]
                       and (b.owner = (select auth.uid()) or public.is_admin())));
