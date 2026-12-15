-- Lets the server function (which uses the project's secret key) read and change the tables.
-- Newer Supabase projects no longer hand this out automatically. Safe to run more than once.
grant select, insert, update, delete on
  public.allowed_emails, public.profiles, public.books, public.shelf_items,
  public.book_recipients, public.share_links
to service_role;
