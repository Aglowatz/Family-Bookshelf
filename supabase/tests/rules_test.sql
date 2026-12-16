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

-- ═════════ phase 3: sending books, limits, invite screen ═════════
-- fresh people: Dana (uploader), Eli (recipient), Fay (bystander); Alex is still the admin
insert into public.allowed_emails (email) values ('dana@example.com'), ('eli@example.com'), ('fay@example.com');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000d', 'dana@example.com'),
  ('00000000-0000-0000-0000-00000000000e', 'eli@example.com'),
  ('00000000-0000-0000-0000-00000000000f', 'fay@example.com');
\set D '''00000000-0000-0000-0000-00000000000d'''
\set E '''00000000-0000-0000-0000-00000000000e'''
\set F '''00000000-0000-0000-0000-00000000000f'''
select pg_temp.expect('member can add her own private book',
  pg_temp.try(:D, 'authenticated', $$insert into public.books (id, owner, title, folder, page_count, ext) values ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'Dana book', 'dana-book', 12, 'jpg')$$) = 1);
insert into storage.objects (bucket_id, name) values ('books', 'dana-book/p01.jpg');
select pg_temp.expect('before sending: Eli cannot see the book', pg_temp.try(:E, 'authenticated', $$select * from public.books where folder = 'dana-book'$$) = 0);
select pg_temp.expect('before sending: Eli cannot see its pictures', pg_temp.try(:E, 'authenticated', $$select * from storage.objects where name like 'dana-book/%'$$) = 0);
select pg_temp.expect('a bystander cannot send someone else''s book',
  pg_temp.try(:F, 'authenticated', $$insert into public.book_recipients (book_id, user_id, sent_by) values ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000f', '00000000-0000-0000-0000-00000000000f')$$) = -1);
select pg_temp.expect('a bystander cannot send someone else''s book to a friend either',
  pg_temp.try(:F, 'authenticated', $$insert into public.book_recipients (book_id, user_id, sent_by) values ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-00000000000f')$$) = -1);
select pg_temp.expect('the owner cannot send in someone else''s name',
  pg_temp.try(:D, 'authenticated', $$insert into public.book_recipients (book_id, user_id, sent_by) values ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-00000000000f')$$) = -1);
select pg_temp.expect('the owner can send her book to Eli',
  pg_temp.try(:D, 'authenticated', $$insert into public.book_recipients (book_id, user_id, sent_by) values ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-00000000000d')$$) = 1);
select pg_temp.expect('after sending: Eli can see the book', pg_temp.try(:E, 'authenticated', $$select * from public.books where folder = 'dana-book'$$) = 1);
select pg_temp.expect('after sending: Eli can see its pictures', pg_temp.try(:E, 'authenticated', $$select * from storage.objects where name like 'dana-book/%'$$) = 1);
select pg_temp.expect('after sending: the book is on Eli''s shelf, at the front',
  (select count(*) = 1 from public.shelf_items where user_id = :E::uuid and book_id = '20000000-0000-0000-0000-000000000001'
     and position <= (select min(position) from public.shelf_items where user_id = :E::uuid)));
select pg_temp.expect('after sending: the bystander still cannot see the book', pg_temp.try(:F, 'authenticated', $$select * from public.books where folder = 'dana-book'$$) = 0);
select pg_temp.expect('the bystander cannot see who a book was sent to', pg_temp.try(:F, 'authenticated', 'select * from public.book_recipients') = 0);
select pg_temp.expect('the recipient cannot pass the book on',
  pg_temp.try(:E, 'authenticated', $$insert into public.book_recipients (book_id, user_id, sent_by) values ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000f', '00000000-0000-0000-0000-00000000000e')$$) = -1);
select pg_temp.expect('the recipient cannot delete or rename the book',
  pg_temp.try(:E, 'authenticated', $$delete from public.books where folder = 'dana-book'$$) = 0
  and pg_temp.try(:E, 'authenticated', $$update public.books set title = 'x' where folder = 'dana-book'$$) = 0);
select pg_temp.expect('the recipient cannot delete its pictures', pg_temp.try(:E, 'authenticated', $$delete from storage.objects where name like 'dana-book/%'$$) = 0);
select pg_temp.expect('the recipient can mark it as seen', pg_temp.try(:E, 'authenticated', 'update public.book_recipients set seen = true') = 1);
select pg_temp.expect('the recipient cannot re-point the send record', pg_temp.try(:E, 'authenticated', $$update public.book_recipients set user_id = '00000000-0000-0000-0000-00000000000f'$$) = -1);
select pg_temp.expect('the admin cannot see a private book that was not sent to him', pg_temp.try(:A, 'authenticated', $$select * from public.books where folder = 'dana-book'$$) = 0);
select pg_temp.expect('the owner can un-send', pg_temp.try(:D, 'authenticated', 'delete from public.book_recipients') = 1);
select pg_temp.expect('after un-sending: Eli cannot see the book or its pictures',
  pg_temp.try(:E, 'authenticated', $$select * from public.books where folder = 'dana-book'$$) = 0
  and pg_temp.try(:E, 'authenticated', $$select * from storage.objects where name like 'dana-book/%'$$) = 0);
select pg_temp.expect('after un-sending: it is off Eli''s shelf',
  (select count(*) = 0 from public.shelf_items where user_id = :E::uuid and book_id = '20000000-0000-0000-0000-000000000001'));
select pg_temp.expect('the owner can put her book in the library', pg_temp.try(:D, 'authenticated', $$update public.books set in_library = true where folder = 'dana-book'$$) = 1);
select pg_temp.expect('the admin can delete a library book he did not upload', pg_temp.try(:A, 'authenticated', $$delete from public.books where folder = 'dana-book'$$) = 1);

-- limits
select pg_temp.expect('a book with more than 60 pages is refused',
  pg_temp.try(:D, 'authenticated', $$insert into public.books (owner, title, folder, page_count) values ('00000000-0000-0000-0000-00000000000d', 'big', 'too-big', 61)$$) = -1);
insert into public.books (owner, title, folder, page_count)
  select :D::uuid, 'b' || g, 'bulk-' || g, 5 from generate_series(1, 99) g;
select pg_temp.expect('the 100th book is allowed',
  pg_temp.try(:D, 'authenticated', $$insert into public.books (owner, title, folder, page_count) values ('00000000-0000-0000-0000-00000000000d', 'b100', 'bulk-100', 5)$$) = 1);
select pg_temp.expect('the 101st book is refused',
  pg_temp.try(:D, 'authenticated', $$insert into public.books (owner, title, folder, page_count) values ('00000000-0000-0000-0000-00000000000d', 'b101', 'bulk-101', 5)$$) = -1);

-- invite screen
select pg_temp.expect('a member cannot read the invite screen data', pg_temp.try(:D, 'authenticated', 'select * from public.invite_list()') = -1);
select pg_temp.expect('not signed in: cannot read the invite screen data', pg_temp.try(null, 'anon', 'select * from public.invite_list()') = -1);
select pg_temp.expect('the admin can read the invite screen data', pg_temp.try(:A, 'authenticated', 'select * from public.invite_list()') >= 5);
select pg_temp.expect('not signed in: cannot read send records', pg_temp.try(null, 'anon', 'select * from public.book_recipients') = -1);

-- ═════════ share links ═════════
insert into public.books (id, owner, title, folder, page_count) values
  ('30000000-0000-0000-0000-000000000001', :E::uuid, 'Eli book', 'eli-book', 5);
select pg_temp.expect('the uploader can make a share link',
  pg_temp.try(:E, 'authenticated', $$insert into public.share_links (book_id, created_by) values ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000e')$$) = 1);
select pg_temp.expect('the token is long and random', (select bool_and(token ~ '^[0-9a-f]{64}$') from public.share_links));
select pg_temp.expect('nobody can choose their own token',
  pg_temp.try(:E, 'authenticated', $$insert into public.share_links (book_id, created_by, token) values ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000e', 'guessable')$$) = -1);
select pg_temp.expect('another member cannot make a link for someone else''s book',
  pg_temp.try(:F, 'authenticated', $$insert into public.share_links (book_id, created_by) values ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000f')$$) = -1);
update public.books set in_library = true where id = '30000000-0000-0000-0000-000000000001';
select pg_temp.expect('...not even when the book is in the shared library',
  pg_temp.try(:F, 'authenticated', $$insert into public.share_links (book_id, created_by) values ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000f')$$) = -1);
select pg_temp.expect('another member cannot read share links', pg_temp.try(:F, 'authenticated', 'select * from public.share_links') = 0);
select pg_temp.expect('the admin cannot read other people''s share links', pg_temp.try(:A, 'authenticated', 'select * from public.share_links') = 0);
select pg_temp.expect('not signed in: cannot read share links', pg_temp.try(null, 'anon', 'select * from public.share_links') = -1);
select pg_temp.expect('another member cannot switch off someone else''s link', pg_temp.try(:F, 'authenticated', 'delete from public.share_links') = 0);
select pg_temp.expect('the uploader sees her own link', pg_temp.try(:E, 'authenticated', 'select * from public.share_links') = 1);
select pg_temp.expect('the uploader can switch her link off', pg_temp.try(:E, 'authenticated', 'delete from public.share_links') = 1);
insert into public.share_links (book_id, created_by) values ('30000000-0000-0000-0000-000000000001', :E::uuid);
delete from public.books where id = '30000000-0000-0000-0000-000000000001';
select pg_temp.expect('deleting a book switches off its links', (select count(*) = 0 from public.share_links));
select pg_temp.expect('the admin''s invite screen now includes member ids',
  pg_temp.try(:A, 'authenticated', 'select user_id from public.invite_list() where user_id is not null') >= 3);

-- ═════════ phase 4: narration ═════════
-- Eli uploads a private book and asks Fay to narrate it. Alex (admin) and Dana are bystanders.
insert into public.books (id, owner, title, folder, page_count) values
  ('40000000-0000-0000-0000-000000000001', :E::uuid, 'Eli story', 'eli-story', 5);
insert into storage.objects (bucket_id, name) values ('books', 'eli-story/p01.webp');
select pg_temp.expect('before being asked: Fay cannot see the private book', pg_temp.try(:F, 'authenticated', $$select * from public.books where folder = 'eli-story'$$) = 0);
select pg_temp.expect('before being asked: Fay cannot add a narration',
  pg_temp.try(:F, 'authenticated', $$insert into public.narrations (book_id, recorded_by) values ('40000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000f')$$) = -1);
select pg_temp.expect('before being asked: Fay cannot upload a sound file',
  pg_temp.try(:F, 'authenticated', $$insert into storage.objects (bucket_id, name) values ('books', 'eli-story/a01-abc123.m4a')$$) = -1);
select pg_temp.expect('a bystander cannot make herself the narrator',
  pg_temp.try(:F, 'authenticated', $$update public.books set narrator = '00000000-0000-0000-0000-00000000000f' where folder = 'eli-story'$$) = 0);
select pg_temp.expect('the uploader can ask Fay to narrate',
  pg_temp.try(:E, 'authenticated', $$update public.books set narrator = '00000000-0000-0000-0000-00000000000f' where folder = 'eli-story'$$) = 1);
select pg_temp.expect('once asked: Fay can see the book and its pictures',
  pg_temp.try(:F, 'authenticated', $$select * from public.books where folder = 'eli-story'$$) = 1
  and pg_temp.try(:F, 'authenticated', $$select * from storage.objects where name like 'eli-story/%'$$) = 1);
select pg_temp.expect('once asked: the book is on Fay''s shelf',
  (select count(*) = 1 from public.shelf_items where user_id = :F::uuid and book_id = '40000000-0000-0000-0000-000000000001'));
select pg_temp.expect('the narrator can upload a sound file',
  pg_temp.try(:F, 'authenticated', $$insert into storage.objects (bucket_id, name) values ('books', 'eli-story/a01-abc123.m4a')$$) = 1);
select pg_temp.expect('the narrator can upload an MP3 sound file',
  pg_temp.try(:F, 'authenticated', $$insert into storage.objects (bucket_id, name) values ('books', 'eli-story/a02-mp3mp3.mp3')$$) = 1);
select pg_temp.expect('the narrator cannot upload or replace a page picture',
  pg_temp.try(:F, 'authenticated', $$insert into storage.objects (bucket_id, name) values ('books', 'eli-story/p02.webp')$$) = -1
  and pg_temp.try(:F, 'authenticated', $$insert into storage.objects (bucket_id, name) values ('books', 'eli-story/a01-abc123.m4a.webp')$$) = -1);
select pg_temp.expect('the narrator cannot delete a page picture', pg_temp.try(:F, 'authenticated', $$delete from storage.objects where name = 'eli-story/p01.webp'$$) = 0);
select pg_temp.expect('the narrator can save the narration record',
  pg_temp.try(:F, 'authenticated', $$insert into public.narrations (book_id, recorded_by, pages) values ('40000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000f', '{"0":"a01-abc123.m4a"}')$$) = 1);
select pg_temp.expect('the narrator cannot save it under someone else''s name',
  pg_temp.try(:F, 'authenticated', $$update public.narrations set recorded_by = '00000000-0000-0000-0000-00000000000e'$$) = -1);
select pg_temp.expect('the narrator cannot rename, share or re-assign the book',
  pg_temp.try(:F, 'authenticated', $$update public.books set title = 'x' where folder = 'eli-story'$$) = 0
  and pg_temp.try(:F, 'authenticated', $$update public.books set in_library = true where folder = 'eli-story'$$) = 0
  and pg_temp.try(:F, 'authenticated', $$update public.books set narrator = '00000000-0000-0000-0000-00000000000d' where folder = 'eli-story'$$) = 0);
select pg_temp.expect('the narrator cannot make a share link or send the book on',
  pg_temp.try(:F, 'authenticated', $$insert into public.share_links (book_id, created_by) values ('40000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000f')$$) = -1
  and pg_temp.try(:F, 'authenticated', $$insert into public.book_recipients (book_id, user_id, sent_by) values ('40000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-00000000000f')$$) = -1);
select pg_temp.expect('a bystander cannot see, change or delete the narration',
  pg_temp.try(:D, 'authenticated', 'select * from public.narrations') = 0
  and pg_temp.try(:D, 'authenticated', $$update public.narrations set pages = '{}'$$) = 0
  and pg_temp.try(:D, 'authenticated', 'delete from public.narrations') = 0);
select pg_temp.expect('a bystander cannot upload or delete sound files',
  pg_temp.try(:D, 'authenticated', $$insert into storage.objects (bucket_id, name) values ('books', 'eli-story/a02-zzzzzz.m4a')$$) = -1
  and pg_temp.try(:D, 'authenticated', $$delete from storage.objects where name like 'eli-story/a%'$$) = 0);
select pg_temp.expect('not signed in: cannot read narrations', pg_temp.try(null, 'anon', 'select * from public.narrations') = -1);
select pg_temp.expect('the uploader can see the narration', pg_temp.try(:E, 'authenticated', 'select * from public.narrations') = 1);
select pg_temp.expect('the uploader can take the job back',
  pg_temp.try(:E, 'authenticated', $$update public.books set narrator = null where folder = 'eli-story'$$) = 1);
select pg_temp.expect('after that: Fay cannot see the book, change the narration or upload sound',
  pg_temp.try(:F, 'authenticated', $$select * from public.books where folder = 'eli-story'$$) = 0
  and pg_temp.try(:F, 'authenticated', $$update public.narrations set pages = '{}'$$) = 0
  and pg_temp.try(:F, 'authenticated', $$insert into storage.objects (bucket_id, name) values ('books', 'eli-story/a03-qqqqqq.m4a')$$) = -1);
select pg_temp.expect('the uploader can delete the sound files and the narration',
  pg_temp.try(:E, 'authenticated', $$delete from storage.objects where name like 'eli-story/a%'$$) = 2
  and pg_temp.try(:E, 'authenticated', 'delete from public.narrations') = 1);
insert into public.narrations (book_id, recorded_by) values ('40000000-0000-0000-0000-000000000001', :E::uuid);
delete from public.books where id = '40000000-0000-0000-0000-000000000001';
select pg_temp.expect('deleting a book deletes its narration record', (select count(*) = 0 from public.narrations));

-- ═════════ "Anyone" may record ═════════
-- Eli has a library book and a private book. Fay and Dana are ordinary members.
insert into public.books (id, owner, title, folder, page_count, in_library) values
  ('50000000-0000-0000-0000-000000000001', :E::uuid, 'Open story', 'open-story', 5, true),
  ('50000000-0000-0000-0000-000000000002', :E::uuid, 'Eli secret', 'eli-secret', 5, false);
insert into storage.objects (bucket_id, name) values ('books', 'open-story/p01.webp');
select pg_temp.expect('library book, not opened up: Fay cannot record',
  pg_temp.try(:F, 'authenticated', $$insert into storage.objects (bucket_id, name) values ('books', 'open-story/a01-aaaaaa.mp3')$$) = -1
  and pg_temp.try(:F, 'authenticated', $$insert into public.narrations (book_id, recorded_by) values ('50000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000f')$$) = -1);
select pg_temp.expect('a member cannot open someone else''s book for recording',
  pg_temp.try(:F, 'authenticated', $$update public.books set narrate_open = true where folder = 'open-story'$$) = 0);
select pg_temp.expect('the uploader can set Anyone',
  pg_temp.try(:E, 'authenticated', $$update public.books set narrate_open = true where folder in ('open-story', 'eli-secret')$$) = 2);
select pg_temp.expect('Anyone: Fay can upload a clip and save the narration',
  pg_temp.try(:F, 'authenticated', $$insert into storage.objects (bucket_id, name) values ('books', 'open-story/a01-aaaaaa.mp3')$$) = 1
  and pg_temp.try(:F, 'authenticated', $$insert into public.narrations (book_id, recorded_by, pages, voices) values ('50000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000f', '{"0":"a01-aaaaaa.mp3"}', '{"0":"00000000-0000-0000-0000-00000000000f"}')$$) = 1);
select pg_temp.expect('Anyone: Dana can add a page to the same narration and replace a clip',
  pg_temp.try(:D, 'authenticated', $$insert into storage.objects (bucket_id, name) values ('books', 'open-story/a02-bbbbbb.mp3')$$) = 1
  and pg_temp.try(:D, 'authenticated', $$update public.narrations set pages = pages || '{"1":"a02-bbbbbb.mp3"}', voices = voices || '{"1":"00000000-0000-0000-0000-00000000000d"}', recorded_by = '00000000-0000-0000-0000-00000000000d' where book_id = '50000000-0000-0000-0000-000000000001'$$) = 1
  and pg_temp.try(:D, 'authenticated', $$delete from storage.objects where name = 'open-story/a01-aaaaaa.mp3'$$) = 1);
select pg_temp.expect('Anyone: still cannot save it under someone else''s name',
  pg_temp.try(:D, 'authenticated', $$update public.narrations set recorded_by = '00000000-0000-0000-0000-00000000000e' where book_id = '50000000-0000-0000-0000-000000000001'$$) = -1);
select pg_temp.expect('Anyone: still cannot add, replace or delete a page picture',
  pg_temp.try(:F, 'authenticated', $$insert into storage.objects (bucket_id, name) values ('books', 'open-story/p02.webp')$$) = -1
  and pg_temp.try(:F, 'authenticated', $$delete from storage.objects where name = 'open-story/p01.webp'$$) = 0);
select pg_temp.expect('Anyone: still cannot rename, share, or delete the book',
  pg_temp.try(:F, 'authenticated', $$update public.books set title = 'x' where folder = 'open-story'$$) = 0
  and pg_temp.try(:F, 'authenticated', $$delete from public.books where folder = 'open-story'$$) = 0);
select pg_temp.expect('Anyone: a member cannot delete the whole narration',
  pg_temp.try(:F, 'authenticated', $$delete from public.narrations where book_id = '50000000-0000-0000-0000-000000000001'$$) = 0);
select pg_temp.expect('Anyone does not reveal a private book: Fay cannot see it or record for it',
  pg_temp.try(:F, 'authenticated', $$select * from public.books where folder = 'eli-secret'$$) = 0
  and pg_temp.try(:F, 'authenticated', $$insert into storage.objects (bucket_id, name) values ('books', 'eli-secret/a01-cccccc.mp3')$$) = -1
  and pg_temp.try(:F, 'authenticated', $$insert into public.narrations (book_id, recorded_by) values ('50000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000f')$$) = -1);
insert into public.book_recipients (book_id, user_id, sent_by) values ('50000000-0000-0000-0000-000000000002', :F::uuid, :E::uuid);
select pg_temp.expect('Anyone + sent to Fay: Fay can record for the private book, Dana cannot',
  pg_temp.try(:F, 'authenticated', $$insert into storage.objects (bucket_id, name) values ('books', 'eli-secret/a01-cccccc.mp3')$$) = 1
  and pg_temp.try(:D, 'authenticated', $$insert into storage.objects (bucket_id, name) values ('books', 'eli-secret/a01-dddddd.mp3')$$) = -1);
select pg_temp.expect('not signed in: cannot record even when Anyone is set',
  pg_temp.try(null, 'anon', $$insert into storage.objects (bucket_id, name) values ('books', 'open-story/a03-eeeeee.mp3')$$) = -1);
select pg_temp.expect('the uploader can switch Anyone off',
  pg_temp.try(:E, 'authenticated', $$update public.books set narrate_open = false where folder = 'open-story'$$) = 1);
select pg_temp.expect('after that: Fay and Dana cannot record or change the narration',
  pg_temp.try(:F, 'authenticated', $$insert into storage.objects (bucket_id, name) values ('books', 'open-story/a03-ffffff.mp3')$$) = -1
  and pg_temp.try(:D, 'authenticated', $$update public.narrations set pages = '{}' where book_id = '50000000-0000-0000-0000-000000000001'$$) = 0);
select pg_temp.expect('the uploader can still delete the whole narration',
  pg_temp.try(:E, 'authenticated', $$delete from public.narrations where book_id = '50000000-0000-0000-0000-000000000001'$$) = 1);
