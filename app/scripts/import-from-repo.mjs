#!/usr/bin/env node
// Builds the app's seed data from the repository's own files:
//   ../recipes/*.md   -> public/seed/recipes.json
//   ../library/*.json -> public/seed/library.json
//   ../images/*.jpg   -> public/seed/photos/<slug>.jpg  (real photos only, never the generated placeholders)
// Run from app/:  node scripts/import-from-repo.mjs
// With --unless-supabase (used by `npm run build`) it does nothing when VITE_SUPABASE_URL is set:
// the live app reads the database, so the Netlify build never depends on these files.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, copyFileSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseRecipe, parseLibrary } from "./parse.mjs";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = join(APP, "..");

export function importRepo(repo = REPO) {
  const dir = join(repo, "recipes");
  const recipes = readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => parseRecipe(readFileSync(join(dir, f), "utf8"), f));
  const libDir = join(repo, "library");
  const library = parseLibrary(
    readdirSync(libDir)
      .filter((f) => f.endsWith(".json"))
      .map((name) => ({ name, data: JSON.parse(readFileSync(join(libDir, name), "utf8")) })),
  );
  return { recipes, library };
}

function main() {
  if (process.argv.includes("--unless-supabase") && process.env.VITE_SUPABASE_URL) {
    console.log("seed: skipped (VITE_SUPABASE_URL is set; the app reads the database)");
    return;
  }
  const { recipes, library } = importRepo();
  const out = join(APP, "public", "seed");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, "photos"), { recursive: true });

  let photos = 0;
  for (const r of recipes) {
    r.photo = null;
    if (r.source_image && existsSync(join(REPO, r.source_image))) {
      copyFileSync(join(REPO, r.source_image), join(out, "photos", `${r.slug}.jpg`));
      r.photo = `seed/photos/${r.slug}.jpg`;
      photos++;
    }
    delete r.source_image;
  }
  writeFileSync(join(out, "recipes.json"), JSON.stringify(recipes, null, 1));
  writeFileSync(join(out, "library.json"), JSON.stringify(library, null, 1));
  const indexed = library.filter((b) => b.indexed).length;
  console.log(`seed: ${recipes.length} recipes, ${photos} photos, ${library.length} books (${indexed} indexed)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
