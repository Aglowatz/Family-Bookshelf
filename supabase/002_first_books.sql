-- Adds the first three books to the shared library and puts them on every member's shelf.
-- Run this AFTER (1) you have signed in to the site once, and (2) the three book folders
-- have been uploaded to the "books" storage bucket. Safe to run more than once.

insert into public.books (owner, title, folder, page_count, ratio, in_library)
select admin.id, v.title, v.folder, v.pages, 0.75, true
from (values
  ('Ally and Aiden’s North Pole Night Race', 'ally-and-aiden-s-north-pole-night-race', 16),
  ('Flo and the Big Red O',                  'flo-and-the-big-red-o',                  13),
  ('The Egg That Rolled Home',               'the-egg-that-rolled-home',               13)
) as v(title, folder, pages)
cross join (select id from public.profiles where is_admin order by created_at limit 1) as admin
on conflict (folder) do nothing;

insert into public.shelf_items (user_id, book_id, position)
select p.id, b.id, (row_number() over (partition by p.id order by b.created_at, b.title))::int
from public.profiles p cross join public.books b
where b.in_library
on conflict (user_id, book_id) do nothing;

select title, folder, page_count from public.books order by created_at, title;
