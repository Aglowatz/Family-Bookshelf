-- Family Bookshelf — phase 3 database changes: uploads by members, sending books, the invite screen.
-- Paste this whole file into the Supabase SQL Editor and click Run. It is safe to run more than once.

-- Uploaded pages are saved as WebP where the browser can make it, otherwise JPEG (Safari).
alter table public.books add column if not exists ext text not null default 'webp'
  check (ext in ('webp', 'jpg'));

-- ───────── Sending a book to chosen members ─────────
create table if not exists public.book_recipients (
  book_id  uuid not null references public.books (id) on delete cascade,
  user_id  uuid not null references public.profiles (id) on delete cascade,
  sent_by  uuid not null references public.profiles (id) on delete cascade,
  sent_at  timestamptz not null default now(),
  seen     boolean not null default false,
  primary key (book_id, user_id)
);

create or replace function public.owns_book(bid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.books b where b.id = bid and b.owner = (select auth.uid()));
$$;

create or replace function public.is_recipient(bid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.book_recipients r where r.book_id = bid and r.user_id = (select auth.uid()));
$$;

-- A member now sees: library books, their own books, and books sent to them.
drop policy if exists books_read on public.books;
create policy books_read on public.books for select to authenticated
  using (public.is_member() and (in_library or owner = (select auth.uid()) or public.is_recipient(id)));

alter table public.book_recipients enable row level security;
revoke all on public.book_recipients from anon, authenticated;
grant select, insert, delete on public.book_recipients to authenticated;
grant update (seen) on public.book_recipients to authenticated;

drop policy if exists recipients_read on public.book_recipients;
create policy recipients_read on public.book_recipients for select to authenticated
  using (public.is_member() and (user_id = (select auth.uid()) or public.owns_book(book_id)));
drop policy if exists recipients_send on public.book_recipients;
create policy recipients_send on public.book_recipients for insert to authenticated
  with check (public.is_member() and sent_by = (select auth.uid()) and user_id <> (select auth.uid())
              and public.owns_book(book_id));
drop policy if exists recipients_mark_seen on public.book_recipients;
create policy recipients_mark_seen on public.book_recipients for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists recipients_remove on public.book_recipients;
create policy recipients_remove on public.book_recipients for delete to authenticated
  using (public.is_member() and (public.owns_book(book_id) or user_id = (select auth.uid())));

-- A sent book appears at the front of the recipient's shelf; un-sending takes it away again.
create or replace function public.shelve_sent_book() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.shelf_items (user_id, book_id, position)
  values (new.user_id, new.book_id,
          coalesce((select min(s.position) from public.shelf_items s where s.user_id = new.user_id), 1) - 1)
  on conflict (user_id, book_id) do nothing;
  return new;
end;
$$;
drop trigger if exists family_bookshelf_shelve_sent on public.book_recipients;
create trigger family_bookshelf_shelve_sent after insert on public.book_recipients
  for each row execute function public.shelve_sent_book();

create or replace function public.unshelve_unsent_book() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.shelf_items s
  where s.user_id = old.user_id and s.book_id = old.book_id
    and not exists (select 1 from public.books b where b.id = old.book_id and (b.in_library or b.owner = old.user_id));
  return old;
end;
$$;
drop trigger if exists family_bookshelf_unshelve_unsent on public.book_recipients;
create trigger family_bookshelf_unshelve_unsent after delete on public.book_recipients
  for each row execute function public.unshelve_unsent_book();

-- ───────── Limits ─────────
-- At most 100 books per member, and at most 60 pages per uploaded book.
create or replace function public.check_book_limits() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.books b where b.owner = new.owner) >= 100 then
    raise exception 'You have reached the limit of 100 books. Delete one to add another.';
  end if;
  if new.page_count > 60 then
    raise exception 'A book can have at most 60 pages.';
  end if;
  return new;
end;
$$;
drop trigger if exists family_bookshelf_book_limits on public.books;
create trigger family_bookshelf_book_limits before insert on public.books
  for each row execute function public.check_book_limits();

-- ───────── The invite screen (admin only) ─────────
create or replace function public.invite_list()
returns table (email text, is_admin boolean, note text, added_at timestamptz, joined boolean, display_name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Only an admin can see the invite list.';
  end if;
  return query
    select a.email, a.is_admin, a.note, a.added_at, (p.id is not null), p.display_name
    from public.allowed_emails a left join public.profiles p on p.email = a.email
    order by a.added_at;
end;
$$;

revoke execute on function public.owns_book(uuid), public.is_recipient(uuid), public.invite_list() from public, anon;
grant  execute on function public.owns_book(uuid), public.is_recipient(uuid), public.invite_list() to authenticated;
revoke execute on function public.shelve_sent_book(), public.unshelve_unsent_book(), public.check_book_limits()
  from public, anon, authenticated;
