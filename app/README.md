# Licina Family Recipes: the app

A new version of Tanya's recipe book, built as a web app for her iPad (landscape, in the kitchen),
in the same style as Luxus: Vite + React, hosted on Netlify with Supabase behind it.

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
  The "Let Claude type it" panel is there but says **Coming soon**; meanwhile Tanya's Claude project
  can write recipes directly (`supabase/CLAUDE-WRITE.md`).
- **Printable book (PDF)**: a link beside Tanya's cookbooks, once the nightly job has made one.
- **Tanya's cookbooks** (`#/cookbooks`): the indexed books with search, and the shelf of books not yet indexed.

## How the data works

Everything goes through one module, `src/data/`, with two adapters that look the same to the screens:

| Adapter | Used when | Reads | Writes |
|---|---|---|---|
| `local` | `VITE_SUPABASE_URL` is empty (development, demo) | `public/seed/` built from the repo | this browser's storage only |
| `supabase` | `VITE_SUPABASE_URL` is set (Netlify) | the Supabase project | the Supabase project |

`scripts/import-from-repo.mjs` builds `public/seed/` from `../recipes/*.md`, `../library/*.json`
and the real photos in `../images/` (only `image_status: photo` `.jpg` files, never the generated
placeholders). It follows the same rules as `scripts/build_site.py`. It runs before `npm run dev`,
and before `npm run build` in local mode only: when `VITE_SUPABASE_URL` is set the build skips it, so
the Netlify build does not depend on the repository's recipe files. The output is not committed.

In local mode, add `?editor=1` to the address to try editing (`?editor=0` turns it off). Changes stay
in that browser.

### Who can see and change what (Supabase)

- **Reading** needs no account but does need the book's secret link, `https://<site>/#/b/<token>`.
  The app remembers the token on that device, so the family open it once from the link and then
  from the home-screen icon. The database has no public read access at all; the app calls
  `get_book(token)`, which returns the final recipes only when the token matches `book_settings`.
- **Changing** needs Tanya to be signed in (magic link by email, no password) **and** her email to be
  in the `editors` table. The database rules (row-level security) enforce this, not the app.
  Signed in, `get_book` also gives her the drafts and the family link: **Copy the family link** at the
  bottom of the home page.
- **New family link**: the setup workflow's `rotate-link` action makes a new token and cuts off every
  old link. The repository is public, and so are its workflow logs and summaries, so the link is never
  printed there: Tanya copies the new one from the app.
- **Photos** are in the public `photos` bucket under unguessable names; the bucket can't be listed.
- **Printable book**: each night a new PDF goes into the public `book` bucket under a new random
  name, which only `get_book` reveals; the previous one is deleted.
- **Tanya's Claude** writes through the `claude-recipe` Edge Function with its own long key
  (`supabase/CLAUDE-WRITE.md`).
- The browser only ever holds the public "anon" key. The service-role key lives only in GitHub
  repository secrets (and inside Supabase, for the Edge Function).
- `noindex, nofollow` (header and `robots.txt`) keeps search engines out; `Referrer-Policy: no-referrer`.

### Files

| File | What |
|---|---|
| `netlify.toml` | Netlify build (base directory `app`), Node 22, security headers |
| `supabase/schema.sql` | tables, rules, storage buckets, `get_book`; safe to run again |
| `supabase/migrate.mjs` | first load of the book from the repository (keeps anything changed since) |
| `supabase/create-editor.mjs` | Tanya's sign-in and editor entry, from the `TANYA_EMAIL` secret |
| `supabase/functions/claude-recipe/` | the Edge Function Tanya's Claude writes through |
| `scripts/build-book-from-db.mjs` | the nightly printable book (`--from-seed` to try it locally) |
| `../.github/workflows/recipes-*.yml` | database setup, Claude function deploy, nightly book |

## Running it

```
cd app
npm install
npm run dev        # http://localhost:5173  (local adapter, seed from the repo)
npm test           # parser tests (node --test)
npm run build      # production build in dist/
npm run preview    # serve dist/ on http://localhost:4173
npm run book -- --from-seed   # printable book .docx from the seed, in book-out/
```

## Go-live checklist

For the owner, in this order; each step is a few taps on the iPad. Keys go straight from Supabase
into GitHub or Netlify, never into a chat or a file.

1. **Bring the app into `main`.** GitHub offers "Run workflow" (and runs the nightly book) only for
   workflows on the default branch. Ask Home Control to merge `new-app` into `main`. The old site's
   rebuild workflow does not react to `app/**`, so the old site is not touched.
2. **Create the Supabase project**: supabase.com → New project, name *licina-family-recipes*,
   region **Sydney**, a strong database password (keep it in your password manager).
3. **Copy four values into GitHub**: github.com/PaulLic/licina-family-recipes → Settings → Secrets and
   variables → Actions → New repository secret.
   - `SUPABASE_URL`: Supabase → Project Settings → Data API → Project URL.
   - `SUPABASE_SERVICE_ROLE_KEY`: Project Settings → API Keys → `service_role` (or the *secret* key).
   - `SUPABASE_DB_URL`: the green **Connect** button → **Session pooler** connection string, with the
     database password in place of `[YOUR-PASSWORD]`. (Not "Direct connection": GitHub's machines
     cannot reach it.)
   - `TANYA_EMAIL`: Tanya's email address.
4. **Run the setup workflow** three times, in order: Actions → *Recipes: database setup* → Run
   workflow → action **schema**, then **migrate**, then **create-editor**. Each should end green.
5. **Create the Netlify site**: app.netlify.com → Add new project → Import from GitHub →
   `licina-family-recipes`. **Branch** `new-app` (or `main` after step 1), **Base directory** `app`
   (the build command and publish directory come from `app/netlify.toml`). Before deploying, add two
   environment variables:
   - `VITE_SUPABASE_URL`: the same Project URL as above.
   - `VITE_SUPABASE_ANON_KEY`: Project Settings → API Keys → `anon` (or the *publishable* key).
     Never the service-role key.
6. **Supabase sign-in settings** (Authentication):
   - *Sign In / Providers*: turn **off** "Allow new users to sign up" (Tanya's account already exists).
   - *URL Configuration*: Site URL = the Netlify address (later `https://recipes.licina.au`);
     Redirect URLs: add `https://<netlify-name>.netlify.app/**` and `https://recipes.licina.au/**`.
   - *Emails → Magic Link*: optional, put the email into plain words for Tanya.
7. **Try it**: Tanya opens the Netlify address → *Tanya's sign-in* → her email → taps the link in the
   email. She should see every recipe, drafts too, and **Copy the family link** at the bottom.
8. **Printable book**: Actions → *Recipes: printable book* → Run workflow once; after that it runs
   every night at 01:30. The **Printable book (PDF)** link then appears in the app.
9. **Tanya's Claude** (when wanted): three more repository secrets: `SUPABASE_ACCESS_TOKEN`
   (supabase.com → Account → Access Tokens), `SUPABASE_PROJECT_REF` (the part before `.supabase.co`
   in the Project URL) and `CLAUDE_RECIPE_KEY` (a random string of at least 32 characters; Home
   Control can make one and set it). Then Actions → *Recipes: deploy Claude function* → Run workflow,
   and give Tanya's Claude project the address and key as `supabase/CLAUDE-WRITE.md` describes.
10. **Send the family the link** Tanya copied in step 7.
11. **Later, the domain switch** (only when the owner approves): in Netlify add the domain
    `recipes.licina.au` and point its DNS at Netlify, make it the Supabase Site URL, then retire the
    old GitHub Pages site (`CNAME`). Until then the old site stays live and its workflow keeps working.

If the family link ever ends up where it should not: Actions → *Recipes: database setup* →
**rotate-link**, then Tanya copies the new link from the app and sends it again.

## Still to come

- The "Let Claude type it" button in the app (photo of a page → filled-in form).
- The recipe-book skill to write through `claude-recipe` instead of `recipes/*.md`.
- Optional: installable offline (PWA, as in Luxus).
