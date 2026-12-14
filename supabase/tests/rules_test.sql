-- Tries to break the permission rules. Every line prints PASS or FAIL.
\set QUIET on
\pset tuples_only on
\pset format unaligned
create or replace function pg_temp.expect(label text, ok boolean) returns text language sql as
  $$ select case when ok then 'PASS  ' else 'FAIL  ' end || label $$;
-- runs a statement as a given person; returns the number of rows it touched/returned, or -1 if it was refused
create or replace function pg_temp.try(who uuid, role text, stmt text) returns int language plpgsql as $$
declare n int;
begin
  perform set_config('request.jwt.claim.sub', coalesce(who::text, ''), true);
  execute format('set local role %I', role);
  begin
    execute stmt; get diagnostics n = row_count;
  exception when others then n := -1;
  end;
  reset role;
  return n;
end $$;

insert into public.allowed_emails (email, is_admin) values ('alex@example.com', true), ('gran@example.com', false), ('pal@example.com', false);

-- sign-ups
select pg_temp.expect('uninvited person cannot create an account',
  pg_temp.try(null, 'postgres', $$insert into auth.users (email) values ('stranger@example.com')$$) = -1);
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'Alex@Example.com', '{"full_name":"Alex G"}'),
  ('00000000-0000-0000-0000-00000000000b', 'gran@example.com', '{"name":"Gran"}');
select pg_temp.expect('invited people get a profile', (select count(*) from public.profiles) = 2);
select pg_temp.expect('admin flag comes from the invite list', (select is_admin from public.profiles where display_name = 'Alex G'));
select pg_temp.expect('non-admin is not admin', not (select is_admin from public.profiles where display_name = 'Gran'));

-- books: one in the library (Alex), one private to Alex, one private to Gran
insert into public.books (id, owner, title, folder, page_count, in_library) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'Library book', 'library-book', 13, true),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'Alex private', 'alex-private', 13, false),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000b', 'Gran private', 'gran-private', 13, false);
insert into public.shelf_items (user_id, book_id, position) values
  ('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', 1),
  ('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000002', 2),
  ('00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', 1);
insert into storage.objects (bucket_id, name) values
  ('books', 'library-book/p01.webp'), ('books', 'alex-private/p01.webp'), ('books', 'gran-private/p01.webp'), ('other', 'library-book/x.webp');
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000c', 'pal@example.com');
select pg_temp.expect('a new member''s shelf is pre-filled with the library only',
  (select count(*) = 1 and bool_and(book_id = '10000000-0000-0000-0000-000000000001') from public.shelf_items where user_id = '00000000-0000-0000-0000-00000000000c'));

\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''

-- not signed in
select pg_temp.expect('not signed in: cannot read books', pg_temp.try(null, 'anon', 'select * from public.books') = -1);
select pg_temp.expect('not signed in: cannot read profiles', pg_temp.try(null, 'anon', 'select id from public.profiles') = -1);
select pg_temp.expect('not signed in: cannot read shelves', pg_temp.try(null, 'anon', 'select * from public.shelf_items') = -1);
select pg_temp.expect('not signed in: cannot read the invite list', pg_temp.try(null, 'anon', 'select * from public.allowed_emails') = -1);
select pg_temp.expect('not signed in: cannot see any book picture', pg_temp.try(null, 'anon', 'select * from storage.objects') <= 0);

-- Gran (ordinary member)
select pg_temp.expect('member sees the library book and her own, not another member''s private book',
  pg_temp.try(:B, 'authenticated', 'select * from public.books') = 2);
select pg_temp.expect('member cannot see another member''s private book by asking for it directly',
  pg_temp.try(:B, 'authenticated', $$select * from public.books where id = '10000000-0000-0000-0000-000000000002'$$) = 0);
select pg_temp.expect('member sees only her own shelf', pg_temp.try(:B, 'authenticated', 'select * from public.shelf_items') = 1);
select pg_temp.expect('member cannot put a book on someone else''s shelf',
  pg_temp.try(:B, 'authenticated', $$insert into public.shelf_items (user_id, book_id) values ('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000003')$$) = -1);
select pg_temp.expect('member cannot add another member''s private book to her shelf',
  pg_temp.try(:B, 'authenticated', $$insert into public.shelf_items (user_id, book_id) values ('00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000002')$$) = -1);
select pg_temp.expect('member can add her own book to her shelf',
  pg_temp.try(:B, 'authenticated', $$insert into public.shelf_items (user_id, book_id) values ('00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000003')$$) = 1);
select pg_temp.expect('member can reorder and hide on her own shelf',
  pg_temp.try(:B, 'authenticated', 'update public.shelf_items set position = 5, hidden = true') = 2);
select pg_temp.expect('...and Alex''s shelf was not touched',
  (select count(*) = 0 from public.shelf_items where user_id = :A::uuid and (hidden or position = 5)));
select pg_temp.expect('member cannot move a shelf row to another person',
  pg_temp.try(:B, 'authenticated', $$update public.shelf_items set user_id = '00000000-0000-0000-0000-00000000000a'$$) = -1);
select pg_temp.expect('member cannot empty someone else''s shelf',
  pg_temp.try(:B, 'authenticated', $$delete from public.shelf_items where user_id = '00000000-0000-0000-0000-00000000000a'$$) = 0);
select pg_temp.expect('member cannot make herself an admin',
  pg_temp.try(:B, 'authenticated', 'update public.profiles set is_admin = true') = -1);
select pg_temp.expect('member cannot read email addresses', pg_temp.try(:B, 'authenticated', 'select email from public.profiles') = -1);
select pg_temp.expect('member can see display names', pg_temp.try(:B, 'authenticated', 'select id, display_name from public.profiles') = 3);
select pg_temp.expect('member can rename only herself', pg_temp.try(:B, 'authenticated', $$update public.profiles set display_name = 'Grandma'$$) = 1);
select pg_temp.expect('member cannot read the invite list', pg_temp.try(:B, 'authenticated', 'select * from public.allowed_emails') = 0);
select pg_temp.expect('member cannot invite people',
  pg_temp.try(:B, 'authenticated', $$insert into public.allowed_emails (email) values ('x@example.com')$$) = -1);
select pg_temp.expect('member cannot delete a library book she did not upload',
  pg_temp.try(:B, 'authenticated', $$delete from public.books where id = '10000000-0000-0000-0000-000000000001'$$) = 0);
select pg_temp.expect('member cannot rename or un-share someone else''s book',
  pg_temp.try(:B, 'authenticated', $$update public.books set title = 'hacked', in_library = false where id = '10000000-0000-0000-0000-000000000001'$$) = 0);
select pg_temp.expect('member cannot add a book in someone else''s name',
  pg_temp.try(:B, 'authenticated', $$insert into public.books (owner, title, folder, page_count) values ('00000000-0000-0000-0000-00000000000a', 't', 'fake', 3)$$) = -1);
select pg_temp.expect('member cannot hand her book to another owner',
  pg_temp.try(:B, 'authenticated', $$update public.books set owner = '00000000-0000-0000-0000-00000000000a'$$) = -1);
select pg_temp.expect('member sees pictures of the library book and her own book only',
  pg_temp.try(:B, 'authenticated', 'select * from storage.objects') = 2);
select pg_temp.expect('member cannot upload a picture into someone else''s book',
  pg_temp.try(:B, 'authenticated', $$insert into storage.objects (bucket_id, name) values ('books', 'library-book/evil.webp')$$) = -1);
select pg_temp.expect('member can upload a picture into her own book',
  pg_temp.try(:B, 'authenticated', $$insert into storage.objects (bucket_id, name) values ('books', 'gran-private/p02.webp')$$) = 1);
select pg_temp.expect('member cannot delete pictures of someone else''s book',
  pg_temp.try(:B, 'authenticated', $$delete from storage.objects where name like 'library-book/%'$$) = 0);

-- Alex (admin)
select pg_temp.expect('admin does not see other members'' private books', pg_temp.try(:A, 'authenticated', 'select * from public.books') = 2);
select pg_temp.expect('admin can manage the invite list',
  pg_temp.try(:A, 'authenticated', $$insert into public.allowed_emails (email) values ('new@example.com')$$) = 1);
select pg_temp.expect('admin can delete his own library book',
  pg_temp.try(:A, 'authenticated', $$delete from public.books where id = '10000000-0000-0000-0000-000000000001'$$) = 1);
select pg_temp.expect('deleting a book removes it from every shelf',
  (select count(*) = 0 from public.shelf_items where book_id = '10000000-0000-0000-0000-000000000001'));

-- someone signed in whose membership was removed
delete from public.profiles where id = :B::uuid;
select pg_temp.expect('removed member sees no books', pg_temp.try(:B, 'authenticated', 'select * from public.books') = 0);
select pg_temp.expect('removed member sees no pictures', pg_temp.try(:B, 'authenticated', 'select * from storage.objects') = 0);
select pg_temp.expect('removed member sees no names', pg_temp.try(:B, 'authenticated', 'select id, display_name from public.profiles') = 0);
select pg_temp.expect('removed member cannot add a book',
  pg_temp.try(:B, 'authenticated', $$insert into public.books (owner, title, folder, page_count) values ('00000000-0000-0000-0000-00000000000b', 't', 'ghost', 3)$$) = -1);
