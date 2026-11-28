-- Licina Family Recipes: Supabase schema.
-- Run by the GitHub workflow "Recipes: database setup" (action: schema), or pasted into the
-- Supabase SQL editor. Safe to run again: every statement is "if not exists", "or replace",
-- "drop ... if exists" first, or "on conflict".
--
-- Security model chosen by the owner:
--   * Since 28 Nov 2026 (Paul Licina) reading is open: get_book returns the final recipes to
--     anyone, with or without a token. Before that it needed the secret book link (…/#/b/<token>).
--     The app calls get_book(token); there is NO anonymous access to any table,
--     so without the token nothing can be read. Rotating the token (bottom of file,
--     or the workflow's rotate-link action) cuts off every old link at once.
--   * Only editors (Tanya), signed in by emailed magic link and listed in public.editors,
--     can add, change or delete recipes, library entries and photos. Editors also see drafts.
--   * Photos live in the public 'photos' bucket under unguessable names
--     (<slug>-<uuid>.jpg); the bucket cannot be listed, only fetched by exact name.
--   * The nightly printable book (PDF) lives in the public 'book' bucket under a new random
--     name each night; only get_book(token) reveals the name.
--   * The service role (GitHub workflows, the claude-recipe Edge Function) bypasses all of this.

-- ---------------------------------------------------------------- tables

create table if not exists public.editors (
  email      text primary key check (email = lower(email)),
  added_at   timestamptz not null default now()
);

create table if not exists public.book_settings (
  id          int primary key default 1 check (id = 1),          -- exactly one row
  read_token  text not null check (length(read_token) >= 32),
  rotated_at  timestamptz not null default now()
);
alter table public.book_settings add column if not exists book_pdf_path text;   -- object in the 'book' bucket
alter table public.book_settings add column if not exists book_built_at timestamptz;

create table if not exists public.recipes (
  slug            text primary key check (slug ~ '^[a-z0-9][a-z0-9-]*$'),
  number          int,
  title           text not null check (length(title) between 1 and 200),
  alt_title       text not null default '',
  tag             text not null default ''
                  check (tag in ('', 'Family Favourite', 'Tanya''s Collection', 'Tanya''s Original')),
  credit          text not null default '',
  cuisine         text not null default '',
  course          text not null default '',
  ingredients     text[] not null default '{}',
  method          text[] not null default '{}',
  tips            text[] not null default '{}',
  notes           text not null default '',                      -- "Makes 12." and similar
  reference_link  text not null default '',
  status          text not null default 'draft' check (status in ('draft', 'final')),
  photo_path      text,                                          -- object name in the 'photos' bucket
  date_added      date not null default current_date,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  updated_by      text
);
create index if not exists recipes_status_idx on public.recipes (status);

create table if not exists public.library_books (
  id        text primary key,                                    -- slug, e.g. ottolenghi-flavour
  title     text not null,
  author    text not null default '',
  cuisine   text not null default '',
  notes     text not null default '',
  indexed   boolean not null default false,
  sort      int not null default 0
);

create table if not exists public.library_entries (
  id       bigint generated always as identity primary key,
  book_id  text not null references public.library_books (id) on delete cascade,
  title    text not null,
  page     text not null default '',
  tags     text[] not null default '{}'
);
create index if not exists library_entries_book_idx on public.library_entries (book_id);

-- ---------------------------------------------------------------- functions
-- All functions pin search_path to '' and name every object in full, so nobody can
-- slip a look-alike table or function in front of them.

-- The signed-in user's email (lower case), or '' when not signed in.
create or replace function public.current_email() returns text
language sql stable set search_path = '' as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''));
$$;

-- Keep updated_at / updated_by honest. The service role has no email, so the
-- value it sends ('migrate', 'claude') is kept.
create or replace function public.touch_recipe() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(lower(nullif(auth.jwt() ->> 'email', '')), new.updated_by);
  return new;
end $$;
drop trigger if exists recipes_touch on public.recipes;
create trigger recipes_touch before insert or update on public.recipes
  for each row execute function public.touch_recipe();

-- True when the signed-in user's email is in the editors table.
create or replace function public.is_editor() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.editors e where e.email = public.current_email() and e.email <> '');
$$;

-- The whole readable book, for the right token or for a signed-in editor.
-- Readers get final recipes only; editors also get drafts, and the token itself
-- (so Tanya can copy the family link from the app).
create or replace function public.get_book(token text) returns json
language plpgsql stable security definer set search_path = '' as $$
declare
  ed boolean := public.is_editor();
  s  public.book_settings;
begin
  select * into s from public.book_settings where id = 1;
  -- Paul Licina, 28 Nov 2026: the book is open to anyone with the address; the token is
  -- no longer checked (kept as a parameter so older copies of the app still work).
  return json_build_object(
    'recipes', coalesce((
      select json_agg(json_build_object(
        'slug', r.slug, 'number', r.number, 'title', r.title, 'alt_title', r.alt_title, 'tag', r.tag,
        'credit', r.credit, 'cuisine', r.cuisine, 'course', r.course, 'ingredients', r.ingredients,
        'method', r.method, 'tips', r.tips, 'notes', r.notes, 'reference_link', r.reference_link,
        'status', r.status, 'photo_path', r.photo_path, 'date_added', r.date_added
      ) order by r.number)
      from public.recipes r where r.status = 'final' or ed), '[]'::json),
    'library', coalesce((
      select json_agg(json_build_object(
        'id', b.id, 'title', b.title, 'author', b.author, 'cuisine', b.cuisine, 'notes', b.notes,
        'indexed', b.indexed,
        'entries', coalesce((select json_agg(json_build_object('title', e.title, 'page', e.page, 'tags', e.tags) order by e.id)
                             from public.library_entries e where e.book_id = b.id), '[]'::json)
      ) order by b.sort, b.title)
      from public.library_books b), '[]'::json),
    'book_pdf_path', s.book_pdf_path,
    'book_built_at', s.book_built_at,
    'family_token', case when ed then s.read_token end
  );
end $$;

-- Supabase grants EXECUTE on new functions to anon and authenticated by default,
-- so take everything away first and grant back only what the app needs.
revoke all on function public.current_email() from public, anon, authenticated;
revoke all on function public.touch_recipe() from public, anon, authenticated;
revoke all on function public.is_editor() from public, anon, authenticated;
revoke all on function public.get_book(text) from public, anon, authenticated;
grant execute on function public.current_email() to authenticated, service_role;
grant execute on function public.is_editor() to authenticated, service_role;
grant execute on function public.get_book(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------- row level security

alter table public.editors         enable row level security;
alter table public.book_settings   enable row level security;
alter table public.recipes         enable row level security;
alter table public.library_books   enable row level security;
alter table public.library_entries enable row level security;

-- No policies at all on editors and book_settings: only the service role
-- and the SECURITY DEFINER functions above can see them.
revoke all on public.editors, public.book_settings from anon, authenticated;

-- Anonymous visitors get nothing directly; they read through get_book(token).
revoke all on public.recipes, public.library_books, public.library_entries from anon;

-- New Supabase projects may not grant tables to the service role automatically;
-- the setup, migration, Claude function and nightly book all use it.
grant all on public.editors, public.book_settings, public.recipes, public.library_books, public.library_entries to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Signed-in users still pass through the editor-only policies below.
grant select, insert, update, delete on public.recipes, public.library_books, public.library_entries to authenticated;

-- Editors: full access. Other signed-in users: nothing.
-- "(select ...)" lets Postgres check is_editor() once per query instead of once per row.
drop policy if exists recipes_editor_all on public.recipes;
create policy recipes_editor_all on public.recipes
  for all to authenticated using ((select public.is_editor())) with check ((select public.is_editor()));

drop policy if exists library_books_editor_all on public.library_books;
create policy library_books_editor_all on public.library_books
  for all to authenticated using ((select public.is_editor())) with check ((select public.is_editor()));

drop policy if exists library_entries_editor_all on public.library_entries;
create policy library_entries_editor_all on public.library_entries
  for all to authenticated using ((select public.is_editor())) with check ((select public.is_editor()));

-- ---------------------------------------------------------------- storage

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- The printable book. Written only by the nightly workflow (service role); no policies.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('book', 'book', true, 52428800, array['application/pdf'])
on conflict (id) do update set public = true,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Public buckets: files are fetched by exact URL without any policy. There is deliberately
-- no SELECT policy for anon, so nobody (except editors, for 'photos' only) can list contents.
drop policy if exists photos_editor_select on storage.objects;
create policy photos_editor_select on storage.objects
  for select to authenticated using (bucket_id = 'photos' and (select public.is_editor()));
drop policy if exists photos_editor_insert on storage.objects;
create policy photos_editor_insert on storage.objects
  for insert to authenticated with check (bucket_id = 'photos' and (select public.is_editor()));
drop policy if exists photos_editor_update on storage.objects;
create policy photos_editor_update on storage.objects
  for update to authenticated using (bucket_id = 'photos' and (select public.is_editor()))
  with check (bucket_id = 'photos' and (select public.is_editor()));
drop policy if exists photos_editor_delete on storage.objects;
create policy photos_editor_delete on storage.objects
  for delete to authenticated using (bucket_id = 'photos' and (select public.is_editor()));

-- ---------------------------------------------------------------- first-time data

-- A random 64-character token for the book link (two random UUIDs, 244 random bits).
-- Kept if it is already there, so running this file again does not change the link.
insert into public.book_settings (id, read_token)
values (1, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (id) do nothing;

-- Tanya is added as the editor by the workflow (action: create-editor), from the
-- TANYA_EMAIL repository secret. Her address is never written in this repository.

-- ---------------------------------------------------------------- rotating the link
-- Done by the workflow (action: rotate-link). By hand, in the SQL editor:
--   update public.book_settings set read_token = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), rotated_at = now() where id = 1;
-- Then Tanya copies the new family link from the app (signed in: "Copy the family link").

-- ---------------------------------------------------------------- two-way sync with the repository
-- What each recipe looked like on both sides after the last sync (see app/supabase/sync.mjs).
-- Only the sync workflow (service role) uses it; nobody else can read or write it.
create table if not exists public.sync_state (
  slug           text primary key,
  repo_hash      text not null,
  photo_hash     text not null default '',
  db_updated_at  timestamptz not null,
  synced_at      timestamptz not null default now()
);
alter table public.sync_state enable row level security;
revoke all on public.sync_state from public, anon, authenticated;
grant all on public.sync_state to service_role;
