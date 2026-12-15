-- Family Bookshelf — share links, and what the invite screen needs to remove a member.
-- Paste this whole file into the Supabase SQL Editor and click Run. It is safe to run more than once.

-- A share link lets anyone who has it read ONE book without signing in.
-- The long random token is the key; deleting the row switches the link off.
create table if not exists public.share_links (
  id          uuid primary key default gen_random_uuid(),
  token       text not null unique
              default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  book_id     uuid not null references public.books (id) on delete cascade,
  created_by  uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now()
);

alter table public.share_links enable row level security;
revoke all on public.share_links from anon, authenticated;
grant select, delete on public.share_links to authenticated;
grant insert (book_id, created_by) on public.share_links to authenticated;   -- the token is always generated, never chosen

-- Only the person who uploaded a book can make, see or switch off its links.
drop policy if exists links_read on public.share_links;
create policy links_read on public.share_links for select to authenticated
  using (public.is_member() and public.owns_book(book_id));
drop policy if exists links_create on public.share_links;
create policy links_create on public.share_links for insert to authenticated
  with check (public.is_member() and created_by = (select auth.uid()) and public.owns_book(book_id));
drop policy if exists links_revoke on public.share_links;
create policy links_revoke on public.share_links for delete to authenticated
  using (public.is_member() and public.owns_book(book_id));

-- The invite screen now also needs each member's id, so the admin can remove them.
drop function if exists public.invite_list();
create function public.invite_list()
returns table (email text, is_admin boolean, note text, added_at timestamptz, joined boolean, display_name text, user_id uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Only an admin can see the invite list.';
  end if;
  return query
    select a.email, a.is_admin, a.note, a.added_at, (p.id is not null), p.display_name, p.id
    from public.allowed_emails a left join public.profiles p on p.email = a.email
    order by a.added_at;
end;
$$;
revoke execute on function public.invite_list() from public, anon;
grant  execute on function public.invite_list() to authenticated;
