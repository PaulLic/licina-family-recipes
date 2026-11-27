-- Licina Family Recipes: Supabase schema.  (Written, not yet run anywhere.)
-- Run once in the Supabase SQL editor of a new project.
--
-- Security model chosen by the owner:
--   * Reading needs no sign-in, but does need the secret book link (…/#/b/<token>).
--     The app calls get_book(token); there is NO anonymous SELECT on any table,
--     so without the token nothing can be read. Rotating the token (bottom of file)
--     cuts off every old link at once.
--   * Only editors (Tanya), signed in by emailed magic link and listed in public.editors,
--     can add, change or delete recipes, library entries and photos.
--   * Photos live in the public 'photos' bucket under unguessable names
--     (<slug>-<uuid>.jpg); the bucket cannot be listed, only fetched by exact name.

create extension if not exists pgcrypto;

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

-- Keep updated_at / updated_by honest.
create or replace function public.touch_recipe() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.email(), new.updated_by);
  return new;
end $$;
drop trigger if exists recipes_touch on public.recipes;
create trigger recipes_touch before insert or update on public.recipes
  for each row execute function public.touch_recipe();

-- ---------------------------------------------------------------- functions

-- True when the signed-in user's email is in the editors table.
create or replace function public.is_editor() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.editors where email = lower(coalesce(auth.email(), '')));
$$;

-- The whole readable book, but only for the right token. Drafts are never included.
create or replace function public.get_book(token text) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if token is null or not exists (select 1 from public.book_settings where read_token = token) then
    return null;
  end if;
  return json_build_object(
    'recipes', coalesce((
      select json_agg(json_build_object(
        'slug', r.slug, 'number', r.number, 'title', r.title, 'alt_title', r.alt_title, 'tag', r.tag,
        'credit', r.credit, 'cuisine', r.cuisine, 'course', r.course, 'ingredients', r.ingredients,
        'method', r.method, 'tips', r.tips, 'notes', r.notes, 'reference_link', r.reference_link,
        'status', r.status, 'photo_path', r.photo_path, 'date_added', r.date_added
      ) order by r.number)
      from public.recipes r where r.status = 'final'), '[]'::json),
    'library', coalesce((
      select json_agg(json_build_object(
        'id', b.id, 'title', b.title, 'author', b.author, 'cuisine', b.cuisine, 'notes', b.notes,
        'indexed', b.indexed,
        'entries', coalesce((select json_agg(json_build_object('title', e.title, 'page', e.page, 'tags', e.tags) order by e.id)
                             from public.library_entries e where e.book_id = b.id), '[]'::json)
      ) order by b.sort, b.title)
      from public.library_books b), '[]'::json)
  );
end $$;

revoke all on function public.get_book(text) from public;
revoke all on function public.is_editor() from public;
grant execute on function public.get_book(text) to anon, authenticated;
grant execute on function public.is_editor() to authenticated;

-- ---------------------------------------------------------------- row level security

alter table public.editors         enable row level security;
alter table public.book_settings   enable row level security;
alter table public.recipes         enable row level security;
alter table public.library_books   enable row level security;
alter table public.library_entries enable row level security;

-- No policies at all on editors and book_settings: only the service role
-- (dashboard / migrate script) and the SECURITY DEFINER functions can see them.
revoke all on public.editors, public.book_settings from anon, authenticated;

-- Anonymous visitors get nothing directly; they read through get_book(token).
revoke all on public.recipes, public.library_books, public.library_entries from anon;

-- Editors: full access. Other signed-in users: nothing.
drop policy if exists recipes_editor_all on public.recipes;
create policy recipes_editor_all on public.recipes
  for all to authenticated using (public.is_editor()) with check (public.is_editor());

drop policy if exists library_books_editor_all on public.library_books;
create policy library_books_editor_all on public.library_books
  for all to authenticated using (public.is_editor()) with check (public.is_editor());

drop policy if exists library_entries_editor_all on public.library_entries;
create policy library_entries_editor_all on public.library_entries
  for all to authenticated using (public.is_editor()) with check (public.is_editor());

-- ---------------------------------------------------------------- photo storage

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Public bucket: files are fetched by exact URL without any policy. There is deliberately
-- no SELECT policy, so nobody (except editors, below) can list the bucket's contents.
drop policy if exists photos_editor_select on storage.objects;
create policy photos_editor_select on storage.objects
  for select to authenticated using (bucket_id = 'photos' and public.is_editor());
drop policy if exists photos_editor_insert on storage.objects;
create policy photos_editor_insert on storage.objects
  for insert to authenticated with check (bucket_id = 'photos' and public.is_editor());
drop policy if exists photos_editor_update on storage.objects;
create policy photos_editor_update on storage.objects
  for update to authenticated using (bucket_id = 'photos' and public.is_editor())
  with check (bucket_id = 'photos' and public.is_editor());
drop policy if exists photos_editor_delete on storage.objects;
create policy photos_editor_delete on storage.objects
  for delete to authenticated using (bucket_id = 'photos' and public.is_editor());

-- ---------------------------------------------------------------- first-time data

-- A random 48-character token for the book link. Read it in the dashboard
-- (Table editor → book_settings) and build the link: https://<site>/#/b/<token>
insert into public.book_settings (id, read_token)
values (1, encode(gen_random_bytes(24), 'hex'))
on conflict (id) do nothing;

-- Add Tanya as the editor (replace with her real address, in lower case, in the SQL editor;
-- do not commit it to the repository):
--   insert into public.editors (email) values ('<tanya''s email>');
-- Then create her login once: Authentication → Users → Add user → (same email), "auto confirm".
-- The app asks for magic links with shouldCreateUser = false, so nobody else can sign up.

-- ---------------------------------------------------------------- rotating the link
-- If the link ends up somewhere it should not, run this, then send the family the new link:
--   update public.book_settings set read_token = encode(gen_random_bytes(24), 'hex'), rotated_at = now() where id = 1;
