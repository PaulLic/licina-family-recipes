# Licina Family Recipes: the app

A new version of Tanya's recipe book, built as a web app for her iPad (landscape, in the kitchen),
in the same style as Luxus: Vite + React, to be hosted on Netlify with Supabase behind it.

This folder is self-contained. The existing site (`index.html`, `scripts/`, the GitHub Action and the
printable book) is untouched and keeps working as before until the switch-over below.

## What it does

- **Home**: photo cards (4 across on an iPad in landscape, 3 in portrait, 2 on a phone), filter chips
  for course, the main cuisine(s) and Tanya's three tags, and one search box that looks through recipe
  names, other names, ingredients and cuisine (accents optional: "visnjama" finds "Višnjama"). While
  searching, a second list shows matches from Tanya's indexed cookbooks: "Title — Book, p. N".
- **Recipe** (`#/recipe/<slug>`, so it can be shared and the back button works; Escape also goes back
  and the list stays where it was): ingredients and photo on the left, method on the right, Tanya's
  tips at the end. Tap an ingredient or step to tick it off (remembered on that device). Text size
  button (three sizes). **Cooking mode** keeps the screen awake (Screen Wake Lock; if the device can't,
  it says to turn off Auto-Lock). **Share** uses the iPad share sheet, or copies the link.
- **Add / edit** (Tanya only): name, other name, "This is" (Family Favourite / From my cookbooks /
  My own creation), course, cuisine, credit, ingredients and method one per line, tips, a photo from the
  camera or the photo library (shrunk on the iPad to 1600 px before upload), *Save as draft* (only
  Tanya sees drafts) or *Add to the book*. Edit and delete from the recipe page.
  The "Let Claude type it" panel is there but says **Coming soon**.
- **Tanya's cookbooks** (`#/cookbooks`): the indexed books with search, and the shelf of books not yet indexed.

## How the data works

Everything goes through one module, `src/data/`, with two adapters that look the same to the screens:

| Adapter | Used when | Reads | Writes |
|---|---|---|---|
| `local` | `VITE_SUPABASE_URL` is empty (development, demo) | `public/seed/` built from the repo | this browser's storage only |
| `supabase` | `VITE_SUPABASE_URL` is set | the Supabase project | the Supabase project |

`scripts/import-from-repo.mjs` builds `public/seed/` from `../recipes/*.md`, `../library/*.json`
and the real photos in `../images/` (only `image_status: photo` `.jpg` files, never the generated
placeholders). It follows the same rules as `scripts/build_site.py`. It runs automatically before
`npm run dev` and `npm run build`; the output is not committed.

In local mode, add `?editor=1` to the address to try editing (`?editor=0` turns it off). Changes stay
in that browser.

### Who can see and change what (Supabase)

- **Reading** needs no account but does need the book's secret link, `https://<site>/#/b/<token>`.
  The app remembers the token on that device, so the family open it once from the link and then
  from the home-screen icon. The database has no public read access at all; the app calls
  `get_book(token)`, which returns the book only when the token matches `book_settings`. Changing the
  token (one line, at the bottom of `supabase/schema.sql`) cuts off every old link.
- **Changing** needs Tanya to be signed in (magic link by email, no password) **and** her email to be
  in the `editors` table. The database rules (row-level security) enforce this, not the app.
- **Photos** are in a public storage bucket under unguessable names; the bucket can't be listed.
- The browser only ever holds the public "anon" key. The service-role key is used only by
  `supabase/migrate.mjs`, from the environment, on a trusted computer.
- `noindex,nofollow` and `robots.txt` keep search engines out.

## Running it

```
cd app
npm install
npm run dev        # http://localhost:5173  (local adapter, seed from the repo)
npm test           # parser tests (node --test)
npm run build      # production build in dist/
npm run preview    # serve dist/ on http://localhost:4173
```

## Still to do before it replaces the old site

1. **Supabase project**: create it (Sydney region), run `supabase/schema.sql` in the SQL editor,
   add Tanya to `editors` and create her login (instructions in the file), set the Site URL and
   redirect URL under Authentication → URL configuration to the site address, and turn the magic-link
   email into plain words for Tanya.
2. **Load the book**: `npm run seed`, then `node supabase/migrate.mjs` with `SUPABASE_URL` and
   `SUPABASE_SERVICE_ROLE_KEY` in the environment (try `--dry-run` first).
3. **Netlify site** (as for Luxus): base directory `app`, build command `npm run build`, publish
   directory `app/dist`; environment variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
   Hash routing means no redirect rules are needed. Build hooks: the build reads `../recipes` only for
   the local seed; in Supabase mode the database is the source of truth.
4. **Domain switch**: point the recipe domain (currently GitHub Pages, see `CNAME`) at Netlify,
   then send the family the new `#/b/<token>` link. Keep the old site live until that is done.
5. **Claude write path**: the "Let Claude type it" button (photo of a page → filled-in form) needs a
   small server function (Netlify function calling Claude, key kept server-side) and an editor check;
   the recipe-book skill also needs updating to write to Supabase instead of `recipes/*.md`.
6. **Nightly printable book**: a scheduled job that reads the book from Supabase (service role),
   rebuilds the Word/PDF book (reuse `scripts/build_book.js`) and stores the PDF in storage, with a
   link from the app. Until then the existing GitHub Action keeps making the PDF from the repo.
7. Optional: make it installable offline (PWA, as in Luxus) once the data layer is settled.
